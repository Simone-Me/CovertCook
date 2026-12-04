-- ---------------------------------------------------------------------------
-- WORDS A DINNER ALLOWS, AND A WORD JUDGED WITHOUT ITS AUTHOR.
--
-- 0117 sent a flagged word in a recipe to the Executive Chef with the sentence,
-- the writer's pseudonym and the dish. Two changes:
--
--   1. The Executive Chef judges the sentence alone, from full stop to full
--      stop. Not who wrote it and not which dish: knowing the author first is
--      how an opinion of somebody decides whether their words were out of line
--      (0080 says the same of reported phrases), and the dish narrows it to a
--      seat. The seat id is still carried, because "It is an insult" has to
--      warn somebody, but it is an id, never a name.
--
--   2. "It is fine" now teaches the dinner the word. It goes into this
--      dinner's list, and the writers' browsers stop flagging it in recipes for
--      this dinner. Only this one: an Executive Chef cannot clear a word for
--      every table in the app.
-- ---------------------------------------------------------------------------

create table if not exists round_allowed_words (
  round_id uuid not null references rounds (id) on delete cascade,
  word text not null check (char_length(word) between 1 and 80),
  created_at timestamptz not null default now(),
  primary key (round_id, word)
);

alter table round_allowed_words enable row level security;
revoke all on round_allowed_words from anon, authenticated;

comment on table round_allowed_words is
  'Words the Executive Chef judged fine in a recipe for this dinner (0120). Read through get_round_allowed_words; written only by allow_recipe_word.';

-- ---------------------------------------------------------------------------
-- "It is fine": the word is allowed for this dinner and the alert is closed.
-- ---------------------------------------------------------------------------

create or replace function allow_recipe_word(p_alert_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_alert host_alerts%rowtype;
  v_word text;
begin
  select * into v_alert from host_alerts where id = p_alert_id;
  if not found then raise exception 'ALERT_NOT_FOUND'; end if;

  if not is_round_host(v_alert.round_id, v_uid) then
    raise exception 'only the host can answer this alert';
  end if;

  if v_alert.payload->>'type' is distinct from 'REPORTED_RECIPE' then
    raise exception 'NOT_A_RECIPE_WORD';
  end if;

  v_word := lower(btrim(coalesce(v_alert.payload->>'word', '')));
  if v_word <> '' then
    insert into round_allowed_words (round_id, word)
    values (v_alert.round_id, left(v_word, 80))
    on conflict do nothing;
  end if;

  update host_alerts set resolved_at = now()
  where id = p_alert_id and resolved_at is null;

  insert into audit_log (round_id, actor_id, action, payload)
  values (v_alert.round_id, v_uid, 'RECIPE_WORD_ALLOWED', jsonb_build_object('word', v_word));
end;
$$;

revoke all on function allow_recipe_word(uuid) from public, anon;
grant execute on function allow_recipe_word(uuid) to authenticated;

create or replace function get_round_allowed_words(p_round_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not (is_round_host(p_round_id, auth.uid()) or is_round_member(p_round_id, auth.uid())) then
    raise exception 'not a member of this round';
  end if;
  return coalesce(
    (select array_agg(word order by word) from round_allowed_words where round_id = p_round_id),
    '{}'::text[]
  );
end;
$$;

revoke all on function get_round_allowed_words(uuid) from public, anon;
grant execute on function get_round_allowed_words(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The report no longer records the dish. Same checks as 0117.
-- ---------------------------------------------------------------------------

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
begin
  select * into v_round from rounds where id = p_round_id;
  if not found then raise exception 'round not found'; end if;

  select id into v_member_id from round_members
  where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE' and approved;
  if not found then raise exception 'not an active member of this round'; end if;

  select p.id into v_pairing_id
  from pairings p
  join briefs b on b.pairing_id = p.id and b.status in ('SUBMITTED', 'OFFERED')
  where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version
    and p.sender_id = v_member_id
  order by (b.status = 'SUBMITTED') desc, b.position
  limit 1;
  if v_pairing_id is null then raise exception 'NOTHING_WRITTEN'; end if;

  -- A word this dinner already judged fine is not asked about again.
  if exists (
    select 1 from round_allowed_words
    where round_id = p_round_id and word = lower(btrim(coalesce(p_word, '')))
  ) then
    return;
  end if;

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
    'sentence', left(btrim(coalesce(p_sentence, '')), 500)
  ));
end;
$$;

revoke all on function report_my_recipe_word(uuid, text, text) from public, anon;
grant execute on function report_my_recipe_word(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- The alert list: 0117's, with REPORTED_RECIPE reduced to the sentence and
-- the seat id. Nothing else changes.
-- ---------------------------------------------------------------------------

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
               else regexp_replace(phrase_in(m.template_id, v_locale), '\{[^}]+\}',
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
