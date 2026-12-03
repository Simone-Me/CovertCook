-- Guests are not a course, and an old chain is not reused.
--
-- 1. THE MENU COUNTS CHEFS. Since 0100 the roulette demanded one course per
--    person at the table, guests included, and dealt each guest a course of
--    the Executive Chef's menu. A guest is outside the exchange: the menu is
--    one course per chef, and a guest's dish appears only when the guest
--    writes what they bring. Their course is created at that moment, marked
--    `for_guest`, and never counted against the menu.
--
-- 2. AN OLD CHAIN IS NOT REUSED. Stepping back (ASSIGNED -> LOCKED -> OPEN)
--    keeps the pairings. If somebody then becomes a guest, joins, or is
--    removed, going forward again used to start the dinner on a chain that no
--    longer matches the table: a guest still cooking for somebody, the course
--    count still the old one. Moving to ASSIGNED now refuses with
--    CHAIN_OUT_OF_DATE, and the Executive Chef is told how many recipes a new
--    roulette would throw away before deciding (get_assignment_state).

alter table slots add column if not exists for_guest boolean not null default false;

-- A guest's course already dealt by 0100 is theirs, not the menu's.
update slots s set for_guest = true
where exists (select 1 from pairings p where p.slot_id = s.id and p.is_self);

-- A guest's course lives and dies with their dish: whatever deletes the dish
-- (clearing the roulette, re-rolling, removing the guest) takes the course too.
create or replace function drop_guest_slot()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.is_self then
    delete from slots s
    where s.id = old.slot_id and s.for_guest
      and not exists (select 1 from pairings p where p.slot_id = s.id);
  end if;
  return old;
end;
$$;

drop trigger if exists pairings_drop_guest_slot on pairings;
create trigger pairings_drop_guest_slot
  after delete on pairings
  for each row execute function drop_guest_slot();

-- Whether the current pairings still describe the table: every chef in the
-- chain, nobody else in it. Internal; callers are the functions below.
create or replace function chain_out_of_date(p_round_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with r as (select assignment_version v from rounds where id = p_round_id),
  cur as (
    select p.* from pairings p, r
    where p.round_id = p_round_id and p.assignment_version = r.v
  ),
  chefs as (
    select id from round_members
    where round_id = p_round_id and status = 'ACTIVE' and approved and not is_guest
  )
  select exists (select 1 from cur)
    and (
      exists (select 1 from chefs c where not exists (
        select 1 from cur where not cur.is_self and cur.sender_id = c.id))
      or exists (select 1 from cur where not cur.is_self and (
        cur.sender_id not in (select id from chefs) or cur.cook_id not in (select id from chefs)))
    );
$$;

revoke all on function chain_out_of_date(uuid) from public, anon, authenticated;

-- What a new roulette would cost, asked before the Executive Chef confirms:
-- how many of the people in the current assignment have started a recipe.
create or replace function get_assignment_state(p_round_id uuid)
returns table (stale boolean, written int, senders int)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_round rounds;
begin
  if not is_round_host(p_round_id, auth.uid()) then
    raise exception 'only the Executive Chef can read the assignment';
  end if;
  select * into v_round from rounds where id = p_round_id;

  return query
  select
    chain_out_of_date(p_round_id),
    (select count(distinct p.id)::int from pairings p join briefs b on b.pairing_id = p.id
      where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version),
    (select count(*)::int from pairings p
      where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version);
end;
$$;

grant execute on function get_assignment_state(uuid) to authenticated;

create or replace function get_menu_status(p_round_id uuid)
returns table (courses int, seats int)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not (is_round_host(p_round_id, v_uid) or is_round_member(p_round_id, v_uid)) then
    raise exception 'not a member of this round';
  end if;

  -- One course per chef; guests are not a course (0116).
  return query
  select
    (select count(*)::int from slots s where s.round_id = p_round_id and not s.for_guest),
    (select count(*)::int from round_members m
      where m.round_id = p_round_id and m.status = 'ACTIVE' and m.approved and not m.is_guest);
end;
$$;

create or replace function generate_assignment(p_round_id uuid)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round rounds;
  v_members uuid[];
  v_slot_ids uuid[];
  v_threads text[];
  v_pool_n int;
  v_n int;
  v_slot_count int;
  v_attempt int := 0;
  v_ok boolean;
  v_new_version int;
  i int;
  j int;
  tmp uuid;
  tmps text;
begin
  if not is_round_host(p_round_id, v_uid) then
    raise exception 'only the host can generate an assignment';
  end if;

  select * into v_round from rounds where id = p_round_id for update;

  if v_round.status <> 'LOCKED' then
    raise exception 'round must be LOCKED to generate or re-roll an assignment';
  end if;

  if exists (
    select 1 from briefs b join pairings p on p.id = b.pairing_id where p.round_id = p_round_id
  ) then
    raise exception 'cannot re-roll: briefs already exist for this round';
  end if;

  -- Guests' courses go with their dishes (trigger drop_guest_slot).
  delete from pairings where round_id = p_round_id;

  -- Only the chefs are dealt. A guest gets no course here: theirs is created
  -- when they write what they bring (save_brief_draft, 0116).
  select array_agg(id) into v_members from round_members
  where round_id = p_round_id and status = 'ACTIVE' and approved and not is_guest;

  v_n := coalesce(array_length(v_members, 1), 0);
  if v_n < 3 then
    raise exception 'need at least 3 active, approved players';
  end if;

  if v_round.slot_mode = 'FREE' then
    delete from slots where round_id = p_round_id;
    insert into slots (round_id, course)
    select p_round_id, 'OTHER' from generate_series(1, v_n);
  end if;

  select array_agg(id) into v_slot_ids from slots where round_id = p_round_id and not for_guest;
  v_slot_count := coalesce(array_length(v_slot_ids, 1), 0);

  if v_slot_count <> v_n then
    raise exception 'slot count (%) must equal active player count (%) before assigning', v_slot_count, v_n;
  end if;

  if v_n = 2 and not v_round.allow_mutual_pairs then
    raise exception 'two players can only be assigned when mutual pairs are allowed';
  end if;

  v_new_version := v_round.assignment_version + 1;

  <<retry>>
  loop
    v_attempt := v_attempt + 1;
    if v_attempt > 1000 then
      raise exception 'could not find an assignment honouring every exclusion after 1000 attempts';
    end if;

    for i in reverse v_n..2 loop
      j := 1 + floor(random() * i)::int;
      tmp := v_members[i]; v_members[i] := v_members[j]; v_members[j] := tmp;
    end loop;

    v_ok := true;
    for i in 1..v_n loop
      if exists (
        select 1 from exclusion_pairs ep
        where ep.round_id = p_round_id
          and ((ep.member_a = v_members[i] and ep.member_b = v_members[(i % v_n) + 1])
            or (ep.member_a = v_members[(i % v_n) + 1] and ep.member_b = v_members[i]))
      ) then
        v_ok := false;
        exit;
      end if;
    end loop;

    exit retry when v_ok;
  end loop;

  for i in reverse v_slot_count..2 loop
    j := 1 + floor(random() * i)::int;
    tmp := v_slot_ids[i]; v_slot_ids[i] := v_slot_ids[j]; v_slot_ids[j] := tmp;
  end loop;

  if v_round.fil_rouge_scope = 'PER_COOK' then
    v_threads := v_round.fil_rouge_pool;
    v_pool_n := coalesce(array_length(v_threads, 1), 0);
    if v_pool_n > 1 then
      for i in reverse v_pool_n..2 loop
        j := 1 + floor(random() * i)::int;
        tmps := v_threads[i]; v_threads[i] := v_threads[j]; v_threads[j] := tmps;
      end loop;
    end if;
  end if;

  for i in 1..v_n loop
    insert into pairings (round_id, sender_id, cook_id, slot_id, assignment_version, lap, fil_rouge_code)
    values (p_round_id, v_members[i], v_members[(i % v_n) + 1], v_slot_ids[i], v_new_version, 0,
            case when v_pool_n > 0 then v_threads[((i - 1) % v_pool_n) + 1] end);
  end loop;

  update rounds set assignment_version = v_new_version where id = p_round_id;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'ASSIGNMENT_GENERATED',
          jsonb_build_object('version', v_new_version, 'attempts', v_attempt,
                             'threads', coalesce(v_pool_n, 0)));

  return v_new_version;
end;
$$;

grant execute on function generate_assignment(uuid) to authenticated;

create or replace function advance_phase(p_round_id uuid, p_target round_status)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_is_service boolean := auth.uid() is null;
  v_round rounds;
  v_order round_status[] := array[
    'DRAFT','OPEN','LOCKED','ASSIGNED','BRIEFS_CLOSED','DINNER','VOTING','RESULTS','ARCHIVED'
  ]::round_status[];
  v_shared boolean;
  v_current_idx int;
  v_target_idx int;
  v_step int;
  v_active_count int;
  v_slot_count int;
begin
  select * into v_round from rounds where id = p_round_id for update;
  if not found then
    raise exception 'round not found';
  end if;

  if not v_is_service and not is_round_host(p_round_id, v_uid) then
    raise exception 'only the host can advance this round''s phase';
  end if;

  if p_target = 'CANCELLED' then
    if v_round.status in ('RESULTS', 'ARCHIVED', 'CANCELLED') then
      raise exception 'round cannot be cancelled from its current phase';
    end if;
    update rounds set status = 'CANCELLED' where id = p_round_id;
    insert into audit_log (round_id, actor_id, action)
    values (p_round_id, v_uid, 'ROUND_CANCELLED');
    return;
  end if;

  v_shared := v_round.dinner_kind = 'SHARED_MENU';

  if v_round.status <> 'BRIEFS_CLOSED' then
    v_order := array_remove(v_order, 'BRIEFS_CLOSED'::round_status);
  end if;
  if not v_round.voting_enabled and v_round.status <> 'VOTING' then
    v_order := array_remove(v_order, 'VOTING'::round_status);
  end if;
  if v_shared and v_round.status <> 'ASSIGNED' then
    v_order := array_remove(v_order, 'ASSIGNED'::round_status);
  end if;

  v_current_idx := array_position(v_order, v_round.status);
  v_target_idx := array_position(v_order, p_target);

  if v_current_idx is null or v_target_idx is null then
    if v_shared and p_target = 'ASSIGNED' then
      raise exception 'SHARED_MENU_HAS_NO_ROULETTE';
    end if;
    raise exception 'invalid phase for this round''s current state';
  end if;

  v_step := v_target_idx - v_current_idx;

  if v_step = 1 then
    if p_target = 'LOCKED' then
      select count(*) into v_active_count from round_members
      where round_id = p_round_id and status = 'ACTIVE' and approved;
      if v_active_count < (case when v_shared then 2 else 3 end) then
        raise exception 'need at least % active, approved players to lock the round',
          case when v_shared then 2 else 3 end;
      end if;

    elsif p_target = 'ASSIGNED' then
      if v_round.date_poll and v_round.date_chosen_day is null then
        raise exception 'DATE_NOT_CHOSEN';
      end if;
      if not exists (
        select 1 from pairings where round_id = p_round_id and assignment_version = v_round.assignment_version
      ) then
        raise exception 'generate an assignment before moving to ASSIGNED';
      end if;
      -- A chain made before stepping back may no longer match the table (0116).
      if chain_out_of_date(p_round_id) then
        raise exception 'CHAIN_OUT_OF_DATE';
      end if;
      -- One course per chef; guests are not a course (0116).
      select count(*) into v_active_count from round_members
      where round_id = p_round_id and status = 'ACTIVE' and approved and not is_guest;
      select count(*) into v_slot_count from slots where round_id = p_round_id and not for_guest;
      if v_slot_count <> v_active_count then
        raise exception 'slot count (%) must equal active player count (%)', v_slot_count, v_active_count;
      end if;

    elsif p_target = 'DINNER' and v_shared then
      if v_round.date_poll and v_round.date_chosen_day is null then
        raise exception 'DATE_NOT_CHOSEN';
      end if;

    elsif p_target = 'BRIEFS_CLOSED' then
      if not v_is_service and v_round.briefs_due_at is not null and now() < v_round.briefs_due_at then
        raise exception 'briefs are not due yet';
      end if;

    elsif p_target = 'RESULTS' then
      if not v_is_service and v_round.voting_closes_at is not null and now() < v_round.voting_closes_at then
        raise exception 'voting has not closed yet';
      end if;
      perform compute_results(p_round_id);
    end if;

    update rounds set status = p_target where id = p_round_id;

  elsif v_step = -1 then
    if v_is_service then
      raise exception 'automated jobs may only move a round forward';
    end if;
    update rounds set status = p_target where id = p_round_id;

  else
    raise exception 'can only advance one phase forward or step back one phase at a time';
  end if;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'PHASE_CHANGED', jsonb_build_object(
    'from', v_round.status, 'to', p_target, 'automated', v_is_service
  ));
end;
$$;

create or replace function save_brief_draft(
  p_round_id uuid,
  p_dish_name text,
  p_course course,
  p_ingredients jsonb, -- [{name, quantity, unit}]
  p_procedure text,
  p_external_url text,
  p_difficulty int,
  p_est_cost text,
  p_prep_minutes int,
  p_note_to_cook text,
  p_contains_tags text[],
  p_contains_tags_confirmed boolean,
  p_position int default 1
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round rounds;
  v_pairing pairings;
  v_guest round_members;
  v_slot_id uuid;
  v_brief_id uuid;
  v_ing jsonb;
  v_name text;
  v_pos int := 0;
  v_link text;
begin
  select * into v_round from rounds where id = p_round_id;
  if not found then raise exception 'round not found'; end if;

  if v_round.status <> 'ASSIGNED' then
    raise exception 'ROUND_NOT_ACCEPTING';
  end if;
  if v_round.briefs_due_at is not null and now() >= v_round.briefs_due_at then
    raise exception 'DEADLINE_PASSED';
  end if;

  if p_position is null or p_position < 1 or p_position > v_round.recipes_per_brief then
    raise exception 'RECIPE_SLOT_UNAVAILABLE';
  end if;

  v_link := nullif(btrim(coalesce(p_external_url, '')), '');
  if v_link is not null and v_link !~ '^https?://' then
    raise exception 'LINK_MALFORMED';
  end if;

  select p.* into v_pairing from pairings p
  join round_members rm on rm.id = p.sender_id
  where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version
    and rm.profile_id = v_uid;

  if not found then
    -- A guest's dish exists from the moment they write it, and their course
    -- with it — never counted against the menu (0116).
    select * into v_guest from round_members
    where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE' and approved and is_guest;
    if not found then
      raise exception 'you are not a sender in this round''s current assignment';
    end if;

    insert into slots (round_id, course, for_guest)
    values (p_round_id, coalesce(p_course, 'OTHER'), true)
    returning id into v_slot_id;

    insert into pairings (round_id, sender_id, cook_id, slot_id, assignment_version, lap, is_self)
    values (p_round_id, v_guest.id, v_guest.id, v_slot_id, v_round.assignment_version, 0, true)
    returning * into v_pairing;
  elsif v_pairing.is_self and p_course is not null then
    -- The guest chooses their own course, so it follows what they write.
    update slots set course = p_course where id = v_pairing.slot_id and for_guest;
  end if;

  insert into briefs (
    pairing_id, position, dish_name, course, procedure, external_url, difficulty,
    est_cost, prep_minutes, note_to_cook, contains_tags, contains_tags_confirmed, status
  ) values (
    v_pairing.id, p_position, coalesce(p_dish_name, ''), p_course, coalesce(p_procedure, ''), v_link, p_difficulty,
    p_est_cost, p_prep_minutes, p_note_to_cook, coalesce(p_contains_tags, '{}'), coalesce(p_contains_tags_confirmed, false), 'DRAFT'
  )
  on conflict (pairing_id, position) do update set
    dish_name = excluded.dish_name,
    course = excluded.course,
    procedure = excluded.procedure,
    external_url = excluded.external_url,
    difficulty = excluded.difficulty,
    est_cost = excluded.est_cost,
    prep_minutes = excluded.prep_minutes,
    note_to_cook = excluded.note_to_cook,
    contains_tags = excluded.contains_tags,
    contains_tags_confirmed = excluded.contains_tags_confirmed,
    updated_at = now()
  where briefs.status = 'DRAFT'
  returning id into v_brief_id;

  if v_brief_id is null then
    raise exception 'ALREADY_SUBMITTED';
  end if;

  delete from brief_ingredients where brief_id = v_brief_id;
  for v_ing in select * from jsonb_array_elements(coalesce(p_ingredients, '[]'::jsonb))
  loop
    v_name := btrim(coalesce(v_ing->>'name', ''));
    continue when v_name = '';
    v_pos := v_pos + 1;
    insert into brief_ingredients (brief_id, position, name, quantity, unit)
    values (v_brief_id, v_pos, left(v_name, 80), nullif(v_ing->>'quantity', '')::numeric, nullif(btrim(coalesce(v_ing->>'unit', '')), ''));
  end loop;

  return v_brief_id;
end;
$$;

grant execute on function save_brief_draft(uuid, text, course, jsonb, text, text, int, text, int, text, text[], boolean, int) to authenticated;
