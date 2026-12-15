-- ---------------------------------------------------------------------------
-- ONE INGREDIENT FOR ANOTHER.
--
-- A cook could ask to replace an ingredient and the author could only answer
-- yes or no. "Use X in place of Y" is the first phrase with two blanks, so a
-- message gains a second value. An ingredient from the app's list is stored as
-- a code (ing:BUTTER) and shown in each reader's language by the client.
--
-- The blanks of a private message had no length limit on the server; they now
-- stop at 60 characters.
--
-- The three functions are 0110's, 0073's and 0120's bodies, apart from that.
-- ---------------------------------------------------------------------------

alter table messages add column if not exists slot_value_2 text;

insert into message_templates
  (category, locale, body, slot_type, active, day_of, template_key, host_only)
select 'REPLY'::message_category, v.locale, v.body, 'INGREDIENT'::message_slot_type, true, false,
       'REPLY_SWAP_01', false
from (values
  ('en', 'Use {ingredient} instead of {instead_of}.'),
  ('fr', 'Mets {ingredient} à la place de : {instead_of}.'),
  ('it', 'Metti {ingredient} al posto di: {instead_of}.'),
  ('es', 'Pon {ingredient} en lugar de: {instead_of}.')
) as v(locale, body)
where not exists (
  select 1 from message_templates x where x.template_key = 'REPLY_SWAP_01' and x.locale = v.locale
);

drop function if exists send_message(uuid, uuid, text);

create function send_message(
  p_pairing_id uuid,
  p_template_id uuid,
  p_slot_value text,
  p_slot_value_2 text default null
)
returns table (message_id uuid, created_day date)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_pairing pairings;
  v_my_member_id uuid;
  v_direction message_direction;
  v_template message_templates;
  v_hour_count int;
  v_nudge_thread_count int;
  v_nudge_hour_count int;
  v_new_id uuid;
  v_day date;
  v_slot_value text := trim(p_slot_value);
  v_slot_value_2 text := nullif(trim(p_slot_value_2), '');
begin
  select * into v_pairing from pairings where id = p_pairing_id;
  if not found then raise exception 'pairing not found'; end if;

  select id into v_my_member_id from round_members
  where round_id = v_pairing.round_id and profile_id = v_uid and status = 'ACTIVE' and approved;
  if not found then raise exception 'not an active member of this round'; end if;

  if v_my_member_id = v_pairing.sender_id then
    v_direction := 'SENDER_TO_COOK';
  elsif v_my_member_id = v_pairing.cook_id then
    v_direction := 'COOK_TO_SENDER';
  else
    raise exception 'not a party to this pairing';
  end if;

  select * into v_template from message_templates where id = p_template_id and active;
  if not found then raise exception 'unknown or inactive template'; end if;

  if v_template.slot_type <> 'NONE' and (v_slot_value is null or char_length(trim(v_slot_value)) = 0) then
    raise exception 'this template requires a value';
  end if;
  if v_template.slot_type = 'NONE' then
    v_slot_value := null;
  end if;

  -- The second blank: only the swap has one, and only the recipe's author
  -- decides a swap (0122).
  if position('{instead_of}' in v_template.body) > 0 then
    if v_slot_value_2 is null then raise exception 'this template requires a value'; end if;
    if v_direction <> 'SENDER_TO_COOK' then raise exception 'ONLY_THE_AUTHOR_SWAPS'; end if;
  else
    v_slot_value_2 := null;
  end if;
  if char_length(v_slot_value) > 60 or char_length(v_slot_value_2) > 60 then
    raise exception 'VALUE_TOO_LONG';
  end if;

  -- all messages: <=10 per 30 minutes per user, counted across every thread
  -- they're party to (0110; it was an hour)
  select count(*) into v_hour_count from messages m
  join pairings p2 on p2.id = m.pairing_id
  where p2.round_id = v_pairing.round_id
    and ((v_my_member_id = p2.sender_id and m.direction = 'SENDER_TO_COOK')
      or (v_my_member_id = p2.cook_id and m.direction = 'COOK_TO_SENDER'))
    and m.created_at > now() - interval '30 minutes';
  if v_hour_count >= 10 then
    raise exception 'RATE_LIMIT';
  end if;

  if v_template.category = 'NUDGE' then
    select count(*) into v_nudge_thread_count from messages m
    join message_templates t on t.id = m.template_id
    where m.pairing_id = p_pairing_id and t.category = 'NUDGE';
    if v_nudge_thread_count >= 5 then
      raise exception 'rate limit: at most 5 nudges per thread';
    end if;

    select count(*) into v_nudge_hour_count from messages m
    join message_templates t on t.id = m.template_id
    where m.pairing_id = p_pairing_id and t.category = 'NUDGE'
      and m.created_at > now() - interval '1 hour';
    if v_nudge_hour_count >= 1 then
      raise exception 'rate limit: at most 1 nudge per hour';
    end if;
  end if;

  insert into messages (pairing_id, direction, template_id, slot_value, slot_value_2)
  values (p_pairing_id, v_direction, p_template_id, v_slot_value, v_slot_value_2)
  returning messages.id, messages.created_day into v_new_id, v_day;

  if v_template.category in ('CANNOT_COOK', 'NO_BRIEF') then
    insert into host_alerts (round_id, kind, pairing_id, payload)
    values (
      v_pairing.round_id,
      v_template.category::text::host_alert_kind,
      p_pairing_id,
      jsonb_build_object('message_id', v_new_id)
    );
  end if;

  return query select v_new_id, v_day;
end;
$$;

grant execute on function send_message(uuid, uuid, text, text) to authenticated;

drop function if exists get_thread(uuid);

create function get_thread(p_pairing_id uuid)
returns table (
  message_id uuid,
  direction message_direction,
  category message_category,
  body text,
  slot_value text,
  created_day date,
  read_at timestamptz,
  reported boolean,
  is_mine boolean,
  other_party_secret_name text,
  other_party_display_name text,
  slot_value_2 text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_pairing pairings;
  v_round rounds;
  v_my_member_id uuid;
  v_other_secret text;
  v_other_display text;
  v_locale text := my_locale();
begin
  select * into v_pairing from pairings where id = p_pairing_id;
  if not found then raise exception 'pairing not found'; end if;

  select * into v_round from rounds where id = v_pairing.round_id;

  select id into v_my_member_id from round_members
  where round_id = v_pairing.round_id and profile_id = v_uid and status = 'ACTIVE' and approved;
  if not found then raise exception 'not an active member of this round'; end if;

  if v_my_member_id <> v_pairing.sender_id and v_my_member_id <> v_pairing.cook_id then
    raise exception 'not a party to this pairing';
  end if;

  -- The pseudonym at the reveal, as before; the real name whenever this
  -- reader is entitled to it, which includes the whole of an OPEN dinner.
  if v_round.status in ('RESULTS', 'ARCHIVED') then
    select rm.secret_name into v_other_secret
    from round_members rm
    where rm.id = case when v_my_member_id = v_pairing.sender_id then v_pairing.cook_id else v_pairing.sender_id end;
  end if;

  if names_are_open(v_pairing.round_id, v_uid) then
    select pr.display_name into v_other_display
    from round_members rm join profiles pr on pr.id = rm.profile_id
    where rm.id = case when v_my_member_id = v_pairing.sender_id then v_pairing.cook_id else v_pairing.sender_id end;
  end if;

  update messages m set read_at = now()
  where m.pairing_id = p_pairing_id and m.read_at is null
    and ((v_my_member_id = v_pairing.sender_id and m.direction = 'COOK_TO_SENDER')
      or (v_my_member_id = v_pairing.cook_id and m.direction = 'SENDER_TO_COOK'));

  return query
    select
      m.id, m.direction, t.category, phrase_in(m.template_id, v_locale),
      m.slot_value, m.created_day, m.read_at, m.reported,
      (v_my_member_id = v_pairing.sender_id and m.direction = 'SENDER_TO_COOK')
        or (v_my_member_id = v_pairing.cook_id and m.direction = 'COOK_TO_SENDER'),
      v_other_secret, v_other_display, m.slot_value_2
    from messages m
    join message_templates t on t.id = m.template_id
    where m.pairing_id = p_pairing_id
    order by m.created_at;
end;
$$;

grant execute on function get_thread(uuid) to authenticated;

create or replace function get_host_alerts_detailed(p_round_id uuid)
returns table (
  alert_id uuid,
  alert_type text,
  happened_at timestamptz,
  who text,
  counterpart text,
  seat_id uuid,
  seat_message_id uuid,
  seat_pairing_id uuid,
  seat_photo_id uuid,
  photo_path text,
  phrase text,
  dish text,
  recipe text,
  labels text[],
  already_warned boolean,
  answered boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_locale text := my_locale();
  v_alert host_alerts%rowtype;
  v_message_id uuid;
  v_pairing_id uuid;
  v_sender_id uuid;
  v_cook_id uuid;
  v_author_id uuid;
  v_other_id uuid;
begin
  if not is_round_host(p_round_id, auth.uid()) then
    raise exception 'only the host can read these alerts';
  end if;

  for v_alert in
    select * from host_alerts
    where round_id = p_round_id and resolved_at is null
    order by created_at desc
  loop
    alert_id := v_alert.id;
    happened_at := v_alert.created_at;
    seat_pairing_id := v_alert.pairing_id;
    who := null; counterpart := null; seat_id := null; seat_message_id := null;
    seat_photo_id := null; photo_path := null; phrase := null;
    dish := null; recipe := null; labels := null;
    already_warned := false; answered := false;

    alert_type := case
      when v_alert.kind = 'REPORTED_MESSAGE' and v_alert.payload->>'type' = 'BOARD' then 'REPORTED_FRIDGE'
      when v_alert.kind = 'REPORTED_MESSAGE' then 'REPORTED_PRIVATE'
      when v_alert.kind = 'DROPOUT' and v_alert.payload->>'reason' = 'ACCOUNT_DELETED' then 'ACCOUNT_CLOSED'
      when v_alert.kind <> 'OTHER' then v_alert.kind::text
      when v_alert.payload->>'type' = 'JOIN_REQUEST' then 'ENTER_REQUEST'
      when v_alert.payload->>'type' = 'SPLICE_NOTIFY' then 'LATE_ENTRY_CHAIN'
      when v_alert.payload->>'type' = 'CHAIN_CLOSED_BY_REMOVAL' then 'CLOSED_CHAIN'
      when v_alert.payload->>'type' = 'DISH_ORPHANED_BY_REMOVAL' then 'ORFAN_MEAL'
      when v_alert.payload->>'type' = 'ALLERGEN_ON_TABLE' then 'ALLERGY_ALERT'
      when v_alert.payload->>'type' = 'REPORTED_PHOTO' then 'REPORTED_PHOTO'
      when v_alert.payload->>'type' = 'REPORTED_RECIPE' then 'REPORTED_RECIPE'
      else 'UNKNOWN'
    end;

    if alert_type in ('CANNOT_COOK', 'NO_BRIEF', 'REPORTED_PRIVATE') then
      v_message_id := (v_alert.payload->>'message_id')::uuid;

      select m.pairing_id, p.sender_id, p.cook_id,
             case
               when m.slot_value is null then phrase_in(m.template_id, v_locale)
               else regexp_replace(replace(phrase_in(m.template_id, v_locale), '{instead_of}', coalesce(m.slot_value_2, '…')), '\{[^}]+\}',
                                   replace(m.slot_value, '\', '\\'))
             end
        into v_pairing_id, v_sender_id, v_cook_id, phrase
      from messages m
      join pairings p on p.id = m.pairing_id
      where m.id = v_message_id;

      select case when m.direction = 'COOK_TO_SENDER' then v_cook_id else v_sender_id end,
             case when m.direction = 'COOK_TO_SENDER' then v_sender_id else v_cook_id end
        into v_author_id, v_other_id
      from messages m where m.id = v_message_id;

      seat_pairing_id := coalesce(seat_pairing_id, v_pairing_id);
      seat_id := v_author_id;
      seat_message_id := v_message_id;
      select secret_name into who from round_members where id = v_author_id;
      select secret_name into counterpart from round_members where id = v_other_id;

      already_warned := exists (
        select 1 from member_warnings w where w.message_id = v_message_id
      );
      answered := exists (
        select 1 from messages m2
        where m2.pairing_id = v_pairing_id and m2.created_at > v_alert.created_at
      );

      if alert_type = 'CANNOT_COOK' then
        select b.dish_name, b.procedure into dish, recipe
        from briefs b
        where b.pairing_id = v_pairing_id
        order by (b.status = 'SUBMITTED') desc, b.position
        limit 1;
      end if;

    elsif alert_type = 'REPORTED_FRIDGE' then
      if v_alert.payload ? 'message_id' then
        select phrase_in(rm.template_id, v_locale), am.secret_name, am.id
          into phrase, who, seat_id
        from round_messages rm
        left join round_members am on am.id = rm.author_member_id
        where rm.id = (v_alert.payload->>'message_id')::uuid;
      end if;
      phrase := coalesce(phrase, v_alert.payload->>'body');

    -- A word in a recipe: the sentence alone (0120). No name, no dish, and
    -- no pairing either, since a pairing is one join away from both.
    elsif alert_type = 'REPORTED_RECIPE' then
      seat_id := (v_alert.payload->>'member_id')::uuid;
      seat_pairing_id := null;
      phrase := v_alert.payload->>'sentence';

    elsif alert_type = 'REPORTED_PHOTO' then
      select dp.id, dp.storage_path, dp.member_id, am.secret_name, dp.hidden_at is not null
        into seat_photo_id, photo_path, seat_id, who, answered
      from dinner_photos dp
      join round_members am on am.id = dp.member_id
      where dp.id = (v_alert.payload->>'photo_id')::uuid;

    elsif alert_type = 'ENTER_REQUEST' then
      select rm.id, pr.display_name, rm.approved or rm.status <> 'ACTIVE'
        into seat_id, who, answered
      from round_members rm
      join profiles pr on pr.id = rm.profile_id
      where rm.id = (v_alert.payload->>'member_id')::uuid;

    elsif alert_type in ('DROPOUT', 'ACCOUNT_CLOSED') then
      seat_id := (v_alert.payload->>'member_id')::uuid;
      who := coalesce(
        v_alert.payload->>'secret_name',
        (select secret_name from round_members where id = seat_id)
      );

    elsif alert_type = 'LATE_ENTRY_CHAIN' then
      select secret_name into who from round_members
      where id = (v_alert.payload->>'new_member_id')::uuid;
      select secret_name into counterpart from round_members
      where id = (v_alert.payload->>'affected_sender_member_id')::uuid;

    elsif alert_type = 'CLOSED_CHAIN' then
      select secret_name into who from round_members
      where id = (v_alert.payload->>'sender_id')::uuid;
      select secret_name into counterpart from round_members
      where id = (v_alert.payload->>'cook_id')::uuid;

    elsif alert_type = 'ORFAN_MEAL' then
      seat_id := (v_alert.payload->>'departed_cook_id')::uuid;
      select secret_name into who from round_members where id = seat_id;
      select secret_name into counterpart from round_members
      where id = (v_alert.payload->>'sender_id')::uuid;
      select b.dish_name into dish from briefs b
      where b.pairing_id = v_alert.pairing_id
      order by (b.status = 'SUBMITTED') desc, b.position
      limit 1;

    elsif alert_type = 'ALLERGY_ALERT' then
      dish := v_alert.payload->>'dish_name';
      labels := array(select jsonb_array_elements_text(v_alert.payload->'labels'));
      select am.secret_name, sm.secret_name into who, counterpart
      from pairings p
      join round_members am on am.id = p.cook_id
      join round_members sm on sm.id = p.sender_id
      where p.id = v_alert.pairing_id;
    end if;

    return next;
  end loop;
end;
$$;

grant execute on function get_host_alerts_detailed(uuid) to authenticated;
