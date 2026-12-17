-- ---------------------------------------------------------------------------
-- THE HAT CHANGES HEADS, IF THE OTHER HEAD AGREES.
--
-- transfer_host (0004) handed the dinner to somebody at once, without asking
-- them, and took a seat id — so using it meant knowing which seat is whom. No
-- screen ever called it. It is replaced by an offer:
--
--   * the Executive Chef picks a person by their real name (list_table_chefs,
--     0068: people, never seats);
--   * that person is notified and answers on the page;
--   * only a yes moves anything, and it moves everything at once.
--
-- Accepting makes the role public, as it is for every Executive Chef: their
-- name is printed beside it. The client says so before they answer.
-- ---------------------------------------------------------------------------

drop function if exists transfer_host(uuid, uuid);

-- One offer at a time per dinner. The primary key is the dinner alone, so
-- PostgREST cannot read this as a junction (see 0115).
create table if not exists host_offers (
  round_id uuid primary key references rounds (id) on delete cascade,
  to_profile_id uuid not null references profiles (id) on delete cascade,
  declined boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists host_offers_to_idx on host_offers (to_profile_id);

alter table host_offers enable row level security;
revoke all on host_offers from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The Executive Chef's side: offer, look, take back.
-- ---------------------------------------------------------------------------

create or replace function offer_host(p_round_id uuid, p_profile_id uuid)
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
    raise exception 'only the Executive Chef can hand over the role';
  end if;

  select status into v_status from rounds where id = p_round_id for update;
  if v_status in ('ARCHIVED', 'CANCELLED') then raise exception 'ROUND_IS_OVER'; end if;

  if p_profile_id = v_uid or not is_round_member(p_round_id, p_profile_id) then
    raise exception 'NOT_AT_THIS_TABLE';
  end if;

  insert into host_offers (round_id, to_profile_id)
  values (p_round_id, p_profile_id)
  on conflict (round_id) do update
    set to_profile_id = excluded.to_profile_id, declined = false, created_at = now();

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'HOST_OFFERED', '{}'::jsonb);
end;
$$;

create or replace function withdraw_host_offer(p_round_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not is_round_host(p_round_id, auth.uid()) then
    raise exception 'only the Executive Chef can hand over the role';
  end if;
  delete from host_offers where round_id = p_round_id;
end;
$$;

-- What the Executive Chef is waiting for. No row once the person has left.
create or replace function get_host_offer(p_round_id uuid)
returns table (to_name text, declined boolean)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not is_round_host(p_round_id, auth.uid()) then
    raise exception 'only the Executive Chef can hand over the role';
  end if;

  return query
  select p.display_name, o.declined
  from host_offers o
  join profiles p on p.id = o.to_profile_id
  where o.round_id = p_round_id and is_round_member(p_round_id, o.to_profile_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- The other side: what I have been asked, and my answer.
-- ---------------------------------------------------------------------------

create or replace function my_host_offers()
returns table (round_id uuid, round_name text, accent_emoji text, from_name text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.id, r.name, r.accent_emoji, p.display_name
  from host_offers o
  join rounds r on r.id = o.round_id
  join profiles p on p.id = r.host_id
  where o.to_profile_id = auth.uid()
    and not o.declined
    and r.status not in ('ARCHIVED', 'CANCELLED')
    and is_round_member(r.id, auth.uid())
  order by o.created_at;
$$;

create or replace function answer_host_offer(p_round_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round rounds;
begin
  -- The round first, as everywhere else: two answers, or an answer and a
  -- withdrawal, cannot cross.
  select * into v_round from rounds where id = p_round_id for update;

  if not exists (
    select 1 from host_offers
    where round_id = p_round_id and to_profile_id = v_uid and not declined
  ) then
    raise exception 'NO_SUCH_OFFER';
  end if;

  if not p_accept then
    update host_offers set declined = true where round_id = p_round_id;
    insert into audit_log (round_id, actor_id, action, payload)
    values (p_round_id, v_uid, 'HOST_OFFER_DECLINED', '{}'::jsonb);
    return;
  end if;

  if v_round.status in ('ARCHIVED', 'CANCELLED') then raise exception 'ROUND_IS_OVER'; end if;
  if not is_round_member(p_round_id, v_uid) then raise exception 'NOT_AT_THIS_TABLE'; end if;

  update round_members set role = 'PLAYER' where round_id = p_round_id and role = 'HOST';
  -- An Executive Chef cannot be asking to leave.
  update round_members set role = 'HOST', removal_requested_at = null
  where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE';
  update rounds set host_id = v_uid where id = p_round_id;
  delete from host_offers where round_id = p_round_id;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'HOST_TRANSFERRED', jsonb_build_object('from_profile_id', v_round.host_id));
end;
$$;

revoke all on function offer_host(uuid, uuid) from public, anon;
revoke all on function withdraw_host_offer(uuid) from public, anon;
revoke all on function get_host_offer(uuid) from public, anon;
revoke all on function my_host_offers() from public, anon;
revoke all on function answer_host_offer(uuid, boolean) from public, anon;
grant execute on function offer_host(uuid, uuid) to authenticated;
grant execute on function withdraw_host_offer(uuid) to authenticated;
grant execute on function get_host_offer(uuid) to authenticated;
grant execute on function my_host_offers() to authenticated;
grant execute on function answer_host_offer(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Whose phone rings: the person asked, and only when the Executive Chef is the
-- one ringing. Read by the send-push function with the service key alone.
-- ---------------------------------------------------------------------------

create or replace function push_audience_for_host_offer(p_round_id uuid, p_actor uuid)
returns table (endpoint text, p256dh text, auth text, locale text, round_name text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.endpoint, s.p256dh, s.auth, p.locale, r.name
  from host_offers o
  join rounds r on r.id = o.round_id and r.host_id = p_actor
  join profiles p on p.id = o.to_profile_id and p.notifications_enabled
  join push_subscriptions s on s.profile_id = o.to_profile_id
  where o.round_id = p_round_id and not o.declined
    and is_round_member(p_round_id, o.to_profile_id);
$$;

revoke all on function push_audience_for_host_offer(uuid, uuid) from public, anon, authenticated;
grant execute on function push_audience_for_host_offer(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- A guest may now become Executive Chef, and stays a guest. The rule of 0100
-- (the host is never a guest) would leave them unable to change their mind:
-- stepping out of the guest role is allowed to everybody.
-- ---------------------------------------------------------------------------

create or replace function set_my_guest(p_round_id uuid, p_guest boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_member round_members;
  v_round rounds;
begin
  select * into v_round from rounds where id = p_round_id;
  if not found then raise exception 'round not found'; end if;

  select * into v_member from round_members
  where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE';
  if not found then raise exception 'not an active member of this round'; end if;

  if v_member.role = 'HOST' and p_guest then
    raise exception 'GUEST_NOT_HOST';
  end if;

  if v_round.status <> 'OPEN' then
    raise exception 'GUEST_LOCKED';
  end if;

  -- The Executive Chef decides whether this dinner has guests at all (0101).
  -- Stepping back out of the role is always allowed.
  if p_guest and not v_round.guests_allowed then
    raise exception 'GUESTS_NOT_ALLOWED';
  end if;

  update round_members set is_guest = p_guest where id = v_member.id;
end;
$$;
