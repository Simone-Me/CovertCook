-- ---------------------------------------------------------------------------
-- A DATE THE TABLE AGREES ON.
--
-- Until now the date was the host's to type (update_round_details, 0034) and
-- everybody else's to fit around. A dinner can now be created with its date
-- still open: everybody who has a seat colours the days they can make on a
-- small calendar, the app counts, and the Executive Chef confirms one.
--
-- NOT A PHASE. It is a state of the same dinner, the way the menu's visibility
-- is (0087): set when the dinner is made, changeable until the roulette, and
-- the phases carry on around it. The only phase it holds back is ASSIGNED —
-- the chain is built from who is coming, and who is coming depends on the day
-- (advance_phase in 0114).
--
-- PARTS OF A DAY, AS BITS. 1 morning, 2 afternoon, 4 evening; 7 is the whole
-- day. One small integer per person per day: tapping a day once makes it 7,
-- which is the gesture asked for ("adding a whole day is easier than three
-- parts one by one"), and narrowing it is clearing bits.
--
-- WHEN IT CLOSES. Either at a time the host sets, or once everybody seated has
-- answered (date_poll_closes_at null). Closed only means "ready to confirm":
-- answers are still taken until the host confirms, because a late "actually
-- I can do Friday" is worth having right up to the moment it stops mattering.
-- ---------------------------------------------------------------------------

alter table rounds add column if not exists date_poll boolean not null default false;
alter table rounds add column if not exists date_poll_closes_at timestamptz;
alter table rounds add column if not exists date_chosen_day date;
alter table rounds add column if not exists date_chosen_part smallint
  check (date_chosen_part is null or date_chosen_part in (1, 2, 4, 7));

comment on column rounds.date_poll is
  'The date is decided by the table: members mark availability, the host confirms (0113).';
comment on column rounds.date_poll_closes_at is
  'Deadline for answers. Null: ready as soon as every seated member has answered.';
comment on column rounds.date_chosen_day is 'The day the host confirmed from the poll (0113).';
comment on column rounds.date_chosen_part is 'Part of that day: 1 morning, 2 afternoon, 4 evening, 7 whole day.';

grant select (date_poll, date_poll_closes_at, date_chosen_day, date_chosen_part) on rounds to authenticated;

create table if not exists date_availability (
  round_id uuid not null references rounds (id) on delete cascade,
  member_id uuid not null references round_members (id) on delete cascade,
  day date not null,
  parts smallint not null check (parts between 1 and 7),
  updated_at timestamptz not null default now(),
  primary key (round_id, member_id, day)
);

create index if not exists date_availability_round_idx on date_availability (round_id, day);

alter table date_availability enable row level security;
-- Functions only, like every other table a seat writes to.
revoke all on date_availability from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The host's switch: date decided by the table, and how answers close.
-- Before the roulette only, and not once a date has been confirmed (undo that
-- with the confirmation itself: confirm_dinner_date with a null day reopens).
-- ---------------------------------------------------------------------------

create or replace function set_date_poll(
  p_round_id uuid,
  p_enabled boolean,
  p_closes_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round rounds;
begin
  if not is_round_host(p_round_id, v_uid) then
    raise exception 'only the host can change this';
  end if;

  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'round not found'; end if;

  if v_round.status not in ('DRAFT', 'OPEN', 'LOCKED') then
    raise exception 'DATE_POLL_TOO_LATE';
  end if;

  if p_closes_at is not null and p_closes_at <= now() then
    raise exception 'DATE_POLL_DEADLINE_PAST';
  end if;

  update rounds
     set date_poll = p_enabled,
         date_poll_closes_at = case when p_enabled then p_closes_at else null end,
         -- Turning the poll off keeps whatever date was typed or confirmed;
         -- turning it on clears a confirmation that no longer applies.
         date_chosen_day = case when p_enabled and not v_round.date_poll then null else date_chosen_day end,
         date_chosen_part = case when p_enabled and not v_round.date_poll then null else date_chosen_part end
   where id = p_round_id;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'DATE_POLL_SET',
          jsonb_build_object('enabled', p_enabled, 'closes_at', p_closes_at));
end;
$$;

grant execute on function set_date_poll(uuid, boolean, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- One day, for me. parts = 0 (or null) takes the day off my answer.
-- ---------------------------------------------------------------------------

create or replace function set_my_availability(p_round_id uuid, p_day date, p_parts smallint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_member_id uuid;
  v_round rounds;
begin
  select * into v_round from rounds where id = p_round_id;
  if not found then raise exception 'round not found'; end if;
  if not v_round.date_poll then raise exception 'DATE_POLL_OFF'; end if;
  if v_round.date_chosen_day is not null then raise exception 'DATE_ALREADY_CHOSEN'; end if;
  if v_round.status not in ('DRAFT', 'OPEN', 'LOCKED') then raise exception 'DATE_POLL_TOO_LATE'; end if;

  select id into v_member_id from round_members
  where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE';
  if not found then raise exception 'not an active member of this round'; end if;

  if p_day < current_date - 1 then raise exception 'DATE_IN_PAST'; end if;
  if p_day > current_date + 400 then raise exception 'DATE_TOO_FAR'; end if;

  if coalesce(p_parts, 0) = 0 then
    delete from date_availability
    where round_id = p_round_id and member_id = v_member_id and day = p_day;
    return;
  end if;

  if p_parts < 1 or p_parts > 7 then raise exception 'BAD_PARTS'; end if;

  insert into date_availability (round_id, member_id, day, parts)
  values (p_round_id, v_member_id, p_day, p_parts)
  on conflict (round_id, member_id, day)
  do update set parts = excluded.parts, updated_at = now();
end;
$$;

grant execute on function set_my_availability(uuid, date, smallint) to authenticated;

-- ---------------------------------------------------------------------------
-- Everything the calendar needs, in one read: every answer with the name of
-- whoever gave it. Names are not a secret here — who is at the table is known
-- to the table before the roulette, and the client hides them behind an eye
-- for anybody who would rather just see the numbers. The secret pseudonym is
-- sent too, for a covered dinner whose roster shows it instead.
-- ---------------------------------------------------------------------------

create or replace function get_date_poll(p_round_id uuid)
returns table (
  member_id uuid,
  display_name text,
  secret_name text,
  is_me boolean,
  day date,
  parts smallint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not (is_round_host(p_round_id, v_uid) or is_round_member(p_round_id, v_uid)) then
    raise exception 'not a member of this round';
  end if;

  return query
  select da.member_id, pr.display_name, m.secret_name, m.profile_id = v_uid, da.day, da.parts
  from date_availability da
  join round_members m on m.id = da.member_id
  left join profiles pr on pr.id = m.profile_id
  where da.round_id = p_round_id
    and m.status = 'ACTIVE'
  order by da.day, pr.display_name;
end;
$$;

grant execute on function get_date_poll(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The Executive Chef confirms. The dinner's date becomes that day at the time
-- given (or a sensible one for the part of the day), in the dinner's own time
-- zone. A null day reopens the poll and clears the confirmation.
--
-- Whoever had not marked that day/part is told on the round page, and offered
-- the two honest answers: leave the dinner, or come anyway (which simply adds
-- the part to their availability — see the client, DatePollPanel).
-- ---------------------------------------------------------------------------

create or replace function confirm_dinner_date(
  p_round_id uuid,
  p_day date,
  p_part smallint,
  p_time time default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round rounds;
  v_time time;
begin
  if not is_round_host(p_round_id, v_uid) then
    raise exception 'only the host can confirm the date';
  end if;

  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'round not found'; end if;
  if not v_round.date_poll then raise exception 'DATE_POLL_OFF'; end if;
  if v_round.status not in ('DRAFT', 'OPEN', 'LOCKED') then raise exception 'DATE_POLL_TOO_LATE'; end if;

  if p_day is null then
    update rounds set date_chosen_day = null, date_chosen_part = null where id = p_round_id;
    insert into audit_log (round_id, actor_id, action, payload)
    values (p_round_id, v_uid, 'DATE_REOPENED', '{}'::jsonb);
    return;
  end if;

  if p_part not in (1, 2, 4, 7) then raise exception 'BAD_PARTS'; end if;

  v_time := coalesce(
    p_time,
    case p_part when 1 then time '11:00' when 2 then time '16:00' else time '20:00' end
  );

  update rounds
     set date_chosen_day = p_day,
         date_chosen_part = p_part,
         dinner_at = (p_day + v_time) at time zone coalesce(nullif(v_round.timezone, ''), 'UTC')
   where id = p_round_id;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'DATE_CONFIRMED',
          jsonb_build_object('day', p_day, 'part', p_part, 'time', v_time));
end;
$$;

grant execute on function confirm_dinner_date(uuid, date, smallint, time) to authenticated;
