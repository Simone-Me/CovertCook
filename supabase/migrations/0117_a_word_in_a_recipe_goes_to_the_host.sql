-- A word in a recipe goes to the Executive Chef instead of stopping the recipe.
--
-- The vulgarity check runs in the browser and used to refuse outright. In a
-- recipe that meant "sale" (salt) or "râpes" (graters) kept a dish from ever
-- reaching its cook. Now the writer is told the recipe will be checked, it is
-- delivered at once, and the Executive Chef receives the sentence the word
-- sits in, from full stop to full stop, as a REPORTED_RECIPE alert. They answer
-- it like a reported phrase on the fridge: warn the seat, or let it be.
--
-- Stored as host_alerts kind OTHER with a typed payload, like a reported photo
-- (0080), so the enum does not grow.

create or replace function report_my_recipe_word(p_round_id uuid, p_word text, p_sentence text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round rounds;
  v_member_id uuid;
  v_pairing_id uuid;
  v_dish text;
begin
  select * into v_round from rounds where id = p_round_id;
  if not found then raise exception 'round not found'; end if;

  select id into v_member_id from round_members
  where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE' and approved;
  if not found then raise exception 'not an active member of this round'; end if;

  -- Only about a recipe that was actually sent, by the one who sent it.
  select p.id, b.dish_name into v_pairing_id, v_dish
  from pairings p
  join briefs b on b.pairing_id = p.id and b.status in ('SUBMITTED', 'OFFERED')
  where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version
    and p.sender_id = v_member_id
  order by (b.status = 'SUBMITTED') desc, b.position
  limit 1;
  if v_pairing_id is null then raise exception 'NOTHING_WRITTEN'; end if;

  -- One open alert per recipe is enough to read it.
  if exists (
    select 1 from host_alerts
    where round_id = p_round_id and pairing_id = v_pairing_id and resolved_at is null
      and payload->>'type' = 'REPORTED_RECIPE'
  ) then
    return;
  end if;

  insert into host_alerts (round_id, kind, pairing_id, payload)
  values (p_round_id, 'OTHER', v_pairing_id, jsonb_build_object(
    'type', 'REPORTED_RECIPE',
    'member_id', v_member_id,
    'word', left(btrim(coalesce(p_word, '')), 80),
    'sentence', left(btrim(coalesce(p_sentence, '')), 500),
    'dish', v_dish
  ));
end;
$$;

revoke all on function report_my_recipe_word(uuid, text, text) from public, anon;
grant execute on function report_my_recipe_word(uuid, text, text) to authenticated;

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

    -- A phrase in a private thread: the two who can't cook, and the reported one.
    if alert_type in ('CANNOT_COOK', 'NO_BRIEF', 'REPORTED_PRIVATE') then
      v_message_id := (v_alert.payload->>'message_id')::uuid;

      select m.pairing_id, p.sender_id, p.cook_id,
             case
               when m.slot_value is null then phrase_in(m.template_id, v_locale)
               else regexp_replace(phrase_in(m.template_id, v_locale), '\{[^}]+\}',
                                   replace(m.slot_value, '\', '\\'))
             end
        into v_pairing_id, v_sender_id, v_cook_id, phrase
      from messages m
      join pairings p on p.id = m.pairing_id
      where m.id = v_message_id;

      -- Both of these alerts are raised by the cook, and a reported phrase can
      -- come from either side, so the direction decides rather than the kind.
      select case when m.direction = 'COOK_TO_SENDER' then v_cook_id else v_sender_id end,
             case when m.direction = 'COOK_TO_SENDER' then v_sender_id else v_cook_id end
        into v_author_id, v_other_id
      from messages m where m.id = v_message_id;

      seat_pairing_id := coalesce(seat_pairing_id, v_pairing_id);
      seat_id := v_author_id;
      -- Carried out so a warning can be tied to the phrase it was about, and
      -- so the one action that hands over a name has something to name.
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

      -- The dish the cook is refusing, so the Executive Chef can judge whether
      -- the refusal is fair before doing anything about it. The one being
      -- cooked first, and the first idea otherwise.
      if alert_type = 'CANNOT_COOK' then
        select b.dish_name, b.procedure into dish, recipe
        from briefs b
        where b.pairing_id = v_pairing_id
        order by (b.status = 'SUBMITTED') desc, b.position
        limit 1;
      end if;

    -- A phrase in the fridge, where everybody could read it.
    elsif alert_type = 'REPORTED_FRIDGE' then
      if v_alert.payload ? 'message_id' then
        select phrase_in(rm.template_id, v_locale), am.secret_name, am.id
          into phrase, who, seat_id
        from round_messages rm
        left join round_members am on am.id = rm.author_member_id
        where rm.id = (v_alert.payload->>'message_id')::uuid;
      end if;
      -- Alerts written before the id was recorded, and any row since deleted.
      phrase := coalesce(phrase, v_alert.payload->>'body');

    -- A word in a recipe, flagged by the browser and sent on by its writer
    -- (0117): the sentence it sits in, and the seat, never the name.
    elsif alert_type = 'REPORTED_RECIPE' then
      seat_id := (v_alert.payload->>'member_id')::uuid;
      select secret_name into who from round_members where id = seat_id;
      phrase := v_alert.payload->>'sentence';
      dish := v_alert.payload->>'dish';

    elsif alert_type = 'REPORTED_PHOTO' then
      select dp.id, dp.storage_path, dp.member_id, am.secret_name, dp.hidden_at is not null
        into seat_photo_id, photo_path, seat_id, who, answered
      from dinner_photos dp
      join round_members am on am.id = dp.member_id
      where dp.id = (v_alert.payload->>'photo_id')::uuid;

    -- At the door, and entitled to a real name: nobody has taken a seat yet.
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

-- ---------------------------------------------------------------------------
-- The pass counts recipes against chefs, not against everybody at the table.
--
-- "1 of 8 recipes written" at a table of 7 chefs and a guest: the total was
-- every active member since 0007, and a guest writes for nobody (0116). A
-- guest's dish counts once it is sent, on both sides of the fraction, so the
-- count still reaches the whole.
--
-- It also says how many are being written: a recipe with a draft and nothing
-- sent yet. The pass draws those in yellow beside the sent ones in red. A
-- count, never who: the seats stay behind the reveal.
-- ---------------------------------------------------------------------------

-- Dropped rather than replaced: it gains an OUT column.
drop function if exists get_round_progress(uuid);

create function get_round_progress(p_round_id uuid)
returns table (
  total_players int,
  briefs_submitted int,
  briefs_drafting int,
  briefs_due_at timestamptz,
  missing_sender_display_names text[]
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round rounds;
begin
  select * into v_round from rounds where id = p_round_id;
  if not found then raise exception 'round not found'; end if;

  if not (is_round_host(p_round_id, v_uid) or is_round_member(p_round_id, v_uid)) then
    raise exception 'not a member of this round';
  end if;

  return query
    select
      (select count(*)::int from round_members
        where round_id = p_round_id and status = 'ACTIVE' and approved and not is_guest)
      + (select count(*)::int from pairings p
          where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version and p.is_self
            and exists (select 1 from briefs b where b.pairing_id = p.id and b.status = 'SUBMITTED')),
      (select count(*)::int from briefs b join pairings p on p.id = b.pairing_id
        where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version and b.status = 'SUBMITTED'),
      (select count(*)::int from pairings p
        where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version
          -- A guest's draft is not counted: their dish joins the total once sent.
          and not p.is_self
          and exists (select 1 from briefs b where b.pairing_id = p.id and b.status = 'DRAFT')
          and not exists (select 1 from briefs b where b.pairing_id = p.id and b.status <> 'DRAFT')),
      v_round.briefs_due_at,
      case when v_round.anonymity = 'OPEN' then (
        select array_agg(pr.display_name) from pairings p
        join round_members sm on sm.id = p.sender_id
        join profiles pr on pr.id = sm.profile_id
        left join briefs b on b.pairing_id = p.id and b.status = 'SUBMITTED'
        where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version
          and b.id is null and not p.is_self
      ) else null end;
end;
$$;

grant execute on function get_round_progress(uuid) to authenticated;
