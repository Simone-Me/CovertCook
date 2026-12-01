-- ---------------------------------------------------------------------------
-- FREE WORDS ON THE FRIDGE, IF THE EXECUTIVE CHEF SAYS SO.
--
-- Until now every line on the fridge came from a list (README "Anonymity is
-- layered"): no free text, so writing style could not out anybody before the
-- reveal. That stays the default. A host whose table knows each other anyway —
-- or simply wants to talk — can now switch free text on for one dinner.
--
-- What keeps it civil, in order:
--   1. The client's vulgarity check runs on every RPC argument (guardedRpc in
--      src/lib/rpc.ts) and warns while the line is still being typed.
--   2. Any seat can still report or block, exactly as for a phrase.
--   3. The Executive Chef can delete any line outright (host_delete_board_message
--      below), with an entry in the audit log.
--
-- The private threads with your chef stay canned: they are where anonymity is
-- actually at stake, and one free sentence there is enough to sign it.
-- ---------------------------------------------------------------------------

alter table rounds add column if not exists free_messages boolean not null default false;
comment on column rounds.free_messages is
  'Fridge accepts free text as well as phrases (0112). Host-only switch, default off.';

-- 0109: a new column on rounds is not readable until granted.
grant select (free_messages) on rounds to authenticated;

alter table round_messages alter column template_id drop not null;
alter table round_messages add column if not exists free_body text;

alter table round_messages drop constraint if exists round_messages_free_body_len;
alter table round_messages add constraint round_messages_free_body_len
  check (free_body is null or char_length(free_body) between 1 and 280);

-- A line is a phrase or free text — never neither.
alter table round_messages drop constraint if exists round_messages_phrase_or_text;
alter table round_messages add constraint round_messages_phrase_or_text
  check (template_id is not null or free_body is not null);

-- ---------------------------------------------------------------------------
-- The switch.
-- ---------------------------------------------------------------------------

create or replace function set_free_messages(p_round_id uuid, p_value boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_status round_status;
begin
  if not is_round_host(p_round_id, v_uid) then
    raise exception 'only the host can change this';
  end if;

  select status into v_status from rounds where id = p_round_id;
  if not found then raise exception 'round not found'; end if;
  if v_status in ('ARCHIVED', 'CANCELLED') then
    raise exception 'ROUND_FROZEN';
  end if;

  update rounds set free_messages = p_value where id = p_round_id;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'FREE_MESSAGES_SET', jsonb_build_object('value', p_value));
end;
$$;

grant execute on function set_free_messages(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Posting a free line. Same seat check, same one-level threads, same ceiling
-- of ten in thirty minutes and same 48-hour sweep as post_to_board (0110).
-- ---------------------------------------------------------------------------

create or replace function post_free_to_board(
  p_round_id uuid,
  p_body text,
  p_parent_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_member_id uuid;
  v_body text := btrim(coalesce(p_body, ''));
  v_recent int;
begin
  select id into v_member_id from round_members
  where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE' and approved;
  if not found then raise exception 'not an active member of this round'; end if;

  if not coalesce((select free_messages from rounds where id = p_round_id), false) then
    raise exception 'FREE_TEXT_OFF';
  end if;

  if v_body = '' then raise exception 'EMPTY_MESSAGE'; end if;
  if char_length(v_body) > 280 then raise exception 'MESSAGE_TOO_LONG'; end if;

  if p_parent_id is not null and not exists (
    select 1 from round_messages rm
    where rm.id = p_parent_id and rm.round_id = p_round_id
      and rm.parent_message_id is null
  ) then
    raise exception 'REPLY_PARENT_NOT_FOUND';
  end if;

  select count(*) into v_recent from round_messages
  where round_id = p_round_id and author_member_id = v_member_id
    and created_at > now() - interval '30 minutes';
  if v_recent >= 10 then
    raise exception 'RATE_LIMIT';
  end if;

  delete from round_messages
  where round_id = p_round_id and not from_host and created_at <= now() - interval '48 hours';

  insert into round_messages (round_id, author_member_id, free_body, parent_message_id)
  values (p_round_id, v_member_id, v_body, p_parent_id);
end;
$$;

grant execute on function post_free_to_board(uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The Executive Chef takes a line down. Phrase or free text, anybody's; its
-- answers go with it (the self-reference cascades, 0088). Logged, with the
-- words, because a deletion nobody can account for is a deletion nobody can
-- contest (see /legal/moderation).
-- ---------------------------------------------------------------------------

create or replace function host_delete_board_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_msg round_messages;
begin
  select * into v_msg from round_messages where id = p_message_id;
  if not found then raise exception 'MESSAGE_NOT_FOUND'; end if;

  if not is_round_host(v_msg.round_id, v_uid) then
    raise exception 'only the host can delete a message';
  end if;

  delete from round_messages where id = p_message_id;

  insert into audit_log (round_id, actor_id, action, payload)
  values (
    v_msg.round_id, v_uid, 'BOARD_MESSAGE_DELETED',
    jsonb_build_object(
      'message_id', v_msg.id,
      'author_member_id', v_msg.author_member_id,
      'free_body', v_msg.free_body,
      'template_id', v_msg.template_id
    )
  );
end;
$$;

grant execute on function host_delete_board_message(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Reading it back: 0088's get_board, with the body taken from free_body when
-- the line was typed. Same row type, so `create or replace` is enough.
-- ---------------------------------------------------------------------------

create or replace function get_board(p_round_id uuid)
returns table (
  message_id uuid,
  parent_id uuid,
  body text,
  author_name text,
  is_mine boolean,
  reported boolean,
  author_member_id uuid,
  from_host boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_member_id uuid;
  v_locale text := my_locale();
  v_open boolean;
begin
  if not (is_round_host(p_round_id, v_uid) or is_round_member(p_round_id, v_uid)) then
    raise exception 'not a member of this round';
  end if;

  select id into v_member_id from round_members
  where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE';

  v_open := names_are_open(p_round_id, v_uid);

  return query
  select rm.id,
         rm.parent_message_id,
         case
           when rm.free_body is not null then rm.free_body
           when rm.slot_value is null then phrase_in(rm.template_id, v_locale)
           else regexp_replace(phrase_in(rm.template_id, v_locale), '\{[^}]+\}', rm.slot_value)
         end,
         case when v_open then ap.display_name else am.secret_name end,
         coalesce(rm.author_member_id = v_member_id, false), rm.reported,
         am.id, rm.from_host
  from round_messages rm
  left join round_members am on am.id = rm.author_member_id
  left join profiles ap on ap.id = am.profile_id
  where rm.round_id = p_round_id
    and (rm.from_host or rm.created_at > now() - interval '48 hours')
    and (not rm.reported or rm.author_member_id = v_member_id)
    and not exists (
      select 1 from blocked_users b
      where b.profile_id = v_uid and b.blocked_profile_id = am.profile_id
    )
  order by
    coalesce((select o.created_at from round_messages o where o.id = rm.parent_message_id), rm.created_at),
    rm.parent_message_id nulls first,
    rm.created_at;
end;
$$;

grant execute on function get_board(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Reporting a typed line. 0080 joined the template with an inner join, so a
-- line without one was "no such message". The words go into the alert's
-- payload, which is where the alert centre reads them from when the line has
-- no phrase (get_host_alerts: coalesce(phrase, payload->>'body')).
-- ---------------------------------------------------------------------------

create or replace function report_board_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round_id uuid;
  v_body text;
begin
  select rm.round_id, coalesce(rm.free_body, t.body) into v_round_id, v_body
  from round_messages rm
  left join message_templates t on t.id = rm.template_id
  where rm.id = p_message_id;

  if v_round_id is null then
    raise exception 'no such message';
  end if;

  if not (is_round_host(v_round_id, v_uid) or is_round_member(v_round_id, v_uid)) then
    raise exception 'not a member of this round';
  end if;

  update round_messages set reported = true where id = p_message_id;

  insert into host_alerts (round_id, kind, payload)
  values (v_round_id, 'REPORTED_MESSAGE', jsonb_build_object(
    'type', 'BOARD', 'message_id', p_message_id, 'body', v_body
  ));
end;
$$;

grant execute on function report_board_message(uuid) to authenticated;
