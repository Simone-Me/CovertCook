-- ---------------------------------------------------------------------------
-- A MENU COOKED TOGETHER: THE SECOND KIND OF DINNER.
--
-- The game CovertCook was built for is the secret one: you write what somebody
-- else cooks. Some tables want the opposite evening — decide the food
-- together and share the shopping. That is a different dinner, not a setting
-- of the first one, so it is a kind (rounds.dinner_kind), chosen when the
-- dinner is made and changeable until the dinner starts.
--
-- HOW IT GOES.
--   1. Anybody seated proposes a recipe: a title, a few notes, its ingredients.
--   2. Everybody votes for as many proposals as they like (approval vote).
--   3. The Executive Chef keeps one or more of them — the votes are advice.
--      That validation is the turn of the evening: before it, the table
--      proposes, votes and adds ingredients; after it, proposals and votes
--      close and the table only says what it brings.
--   4. Anybody can add an ingredient to a recipe; those additions are kept
--      apart from the recipe as proposed. On a kept recipe each ingredient is
--      claimed by whoever will bring it, one person each, with a note if they
--      like ("200 g", "wholemeal flour").
--   5. Anybody can add what else they bring: drinks, bread, a snack.
--
-- NOTHING IS SECRET in this kind of dinner, so names travel with everything.
-- There is no roulette and no vote on the dishes afterwards: the phases go
-- OPEN → LOCKED → DINNER → RESULTS, and voting is set to DISABLED.
-- ---------------------------------------------------------------------------

alter table rounds add column if not exists dinner_kind text not null default 'SECRET';
alter table rounds drop constraint if exists rounds_dinner_kind_check;
alter table rounds add constraint rounds_dinner_kind_check check (dinner_kind in ('SECRET', 'SHARED_MENU'));
comment on column rounds.dinner_kind is
  'SECRET: the chain game. SHARED_MENU: recipes proposed and voted together, ingredients claimed (0114).';

grant select (dinner_kind) on rounds to authenticated;

create table if not exists menu_proposals (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds (id) on delete cascade,
  member_id uuid not null references round_members (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  notes text check (notes is null or char_length(notes) <= 1000),
  chosen boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists menu_proposals_round_idx on menu_proposals (round_id, created_at);

create table if not exists menu_votes (
  proposal_id uuid not null references menu_proposals (id) on delete cascade,
  member_id uuid not null references round_members (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (proposal_id, member_id)
);

create table if not exists menu_ingredients (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references menu_proposals (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  claimed_by uuid references round_members (id) on delete set null,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists menu_ingredients_proposal_idx on menu_ingredients (proposal_id, position);

create table if not exists menu_extras (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds (id) on delete cascade,
  member_id uuid not null references round_members (id) on delete cascade,
  what text not null check (char_length(btrim(what)) between 1 and 80),
  created_at timestamptz not null default now()
);
create index if not exists menu_extras_round_idx on menu_extras (round_id, created_at);

alter table menu_proposals enable row level security;
alter table menu_votes enable row level security;
alter table menu_ingredients enable row level security;
alter table menu_extras enable row level security;
revoke all on menu_proposals, menu_votes, menu_ingredients, menu_extras from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers.
-- ---------------------------------------------------------------------------

-- The caller's seat in a shared-menu dinner that is still being planned, or an
-- exception naming why not.
create or replace function shared_menu_seat(p_round_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_round rounds;
  v_member_id uuid;
begin
  select * into v_round from rounds where id = p_round_id;
  if not found then raise exception 'round not found'; end if;
  if v_round.dinner_kind <> 'SHARED_MENU' then raise exception 'NOT_A_SHARED_MENU'; end if;
  if v_round.status not in ('DRAFT', 'OPEN', 'LOCKED', 'DINNER') then
    raise exception 'MENU_CLOSED';
  end if;

  select id into v_member_id from round_members
  where round_id = p_round_id and profile_id = auth.uid() and status = 'ACTIVE' and approved;
  if not found then raise exception 'not an active member of this round'; end if;
  return v_member_id;
end;
$$;

revoke all on function shared_menu_seat(uuid) from public;

-- ---------------------------------------------------------------------------
-- The kind, set by the host until the dinner starts.
-- ---------------------------------------------------------------------------

create or replace function set_dinner_kind(p_round_id uuid, p_kind text)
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
  if p_kind not in ('SECRET', 'SHARED_MENU') then raise exception 'BAD_KIND'; end if;

  select status into v_status from rounds where id = p_round_id for update;
  if not found then raise exception 'round not found'; end if;
  -- The roulette is where the two kinds part ways for good.
  if v_status not in ('DRAFT', 'OPEN', 'LOCKED') then
    raise exception 'KIND_TOO_LATE';
  end if;

  update rounds
     set dinner_kind = p_kind,
         -- Nobody ranks a dinner everybody cooked together.
         voting_mode = case when p_kind = 'SHARED_MENU' then 'DISABLED'::voting_mode else voting_mode end
   where id = p_round_id;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'DINNER_KIND_SET', jsonb_build_object('kind', p_kind));
end;
$$;

grant execute on function set_dinner_kind(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Proposals.
-- ---------------------------------------------------------------------------

create or replace function add_menu_proposal(
  p_round_id uuid,
  p_title text,
  p_notes text,
  p_ingredients text[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_member_id uuid := shared_menu_seat(p_round_id);
  v_id uuid;
  v_name text;
  v_pos int := 0;
begin
  -- Once the Executive Chef has set the menu, the table stops proposing and
  -- starts bringing. Taking every recipe off the menu reopens proposals.
  if exists (select 1 from menu_proposals where round_id = p_round_id and chosen) then
    raise exception 'MENU_ALREADY_SET';
  end if;
  if (select count(*) from menu_proposals where round_id = p_round_id) >= 40 then
    raise exception 'TOO_MANY_PROPOSALS';
  end if;

  insert into menu_proposals (round_id, member_id, title, notes)
  values (p_round_id, v_member_id, btrim(p_title), nullif(btrim(coalesce(p_notes, '')), ''))
  returning id into v_id;

  foreach v_name in array coalesce(p_ingredients, '{}'::text[]) loop
    v_name := btrim(v_name);
    continue when v_name = '';
    v_pos := v_pos + 1;
    exit when v_pos > 40;
    insert into menu_ingredients (proposal_id, name, position) values (v_id, left(v_name, 80), v_pos);
  end loop;

  return v_id;
end;
$$;

grant execute on function add_menu_proposal(uuid, text, text, text[]) to authenticated;

-- The author while nobody has kept it, the host always.
create or replace function delete_menu_proposal(p_proposal_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_p menu_proposals;
  v_member_id uuid;
begin
  select * into v_p from menu_proposals where id = p_proposal_id;
  if not found then raise exception 'PROPOSAL_NOT_FOUND'; end if;

  if is_round_host(v_p.round_id, auth.uid()) then
    delete from menu_proposals where id = p_proposal_id;
    return;
  end if;

  v_member_id := shared_menu_seat(v_p.round_id);
  if v_p.member_id <> v_member_id then raise exception 'NOT_YOURS'; end if;
  if v_p.chosen then raise exception 'ALREADY_CHOSEN'; end if;
  delete from menu_proposals where id = p_proposal_id;
end;
$$;

grant execute on function delete_menu_proposal(uuid) to authenticated;

create or replace function toggle_menu_vote(p_proposal_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_round_id uuid;
  v_member_id uuid;
begin
  select round_id into v_round_id from menu_proposals where id = p_proposal_id;
  if not found then raise exception 'PROPOSAL_NOT_FOUND'; end if;
  v_member_id := shared_menu_seat(v_round_id);
  if exists (select 1 from menu_proposals where round_id = v_round_id and chosen) then
    raise exception 'MENU_ALREADY_SET';
  end if;

  delete from menu_votes where proposal_id = p_proposal_id and member_id = v_member_id;
  if found then return false; end if;
  insert into menu_votes (proposal_id, member_id) values (p_proposal_id, v_member_id);
  return true;
end;
$$;

grant execute on function toggle_menu_vote(uuid) to authenticated;

create or replace function set_menu_chosen(p_proposal_id uuid, p_chosen boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_round_id uuid;
begin
  select round_id into v_round_id from menu_proposals where id = p_proposal_id;
  if not found then raise exception 'PROPOSAL_NOT_FOUND'; end if;
  if not is_round_host(v_round_id, auth.uid()) then
    raise exception 'only the host can choose the menu';
  end if;

  update menu_proposals set chosen = p_chosen where id = p_proposal_id;
  -- Dropping a recipe from the menu frees what people had promised for it.
  if not p_chosen then
    update menu_ingredients set claimed_by = null where proposal_id = p_proposal_id;
  end if;

  insert into audit_log (round_id, actor_id, action, payload)
  values (v_round_id, auth.uid(), 'MENU_CHOSEN',
          jsonb_build_object('proposal_id', p_proposal_id, 'chosen', p_chosen));
end;
$$;

grant execute on function set_menu_chosen(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Ingredients.
--
-- THE BASE AND THE ADDITIONS. What the author wrote is the recipe; anybody
-- seated may add to it ("a lemon would help"), and those lines are kept apart
-- (added_by) so the recipe as proposed stays readable. The author and the host
-- can remove anything; whoever added a line can remove their own while nobody
-- has claimed it.
--
-- CLAIMING, WITH A WORD. One person per ingredient, and whoever claims it can
-- say how: "200 g", "wholemeal instead", "I have half" (claim_note).
-- ---------------------------------------------------------------------------

alter table menu_ingredients add column if not exists added_by uuid references round_members (id) on delete set null;
alter table menu_ingredients add column if not exists claim_note text;
alter table menu_ingredients drop constraint if exists menu_ingredients_claim_note_len;
alter table menu_ingredients add constraint menu_ingredients_claim_note_len
  check (claim_note is null or char_length(claim_note) <= 80);

create or replace function add_menu_ingredient(p_proposal_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_p menu_proposals;
  v_me uuid;
  v_id uuid;
begin
  select * into v_p from menu_proposals where id = p_proposal_id;
  if not found then raise exception 'PROPOSAL_NOT_FOUND'; end if;

  -- The host may not hold a seat; anybody else must.
  if is_round_host(v_p.round_id, auth.uid()) then
    select id into v_me from round_members
    where round_id = v_p.round_id and profile_id = auth.uid() and status = 'ACTIVE';
  else
    v_me := shared_menu_seat(v_p.round_id);
    -- The recipes are fixed once the menu is set; only the host still edits.
    if exists (select 1 from menu_proposals where round_id = v_p.round_id and chosen) then
      raise exception 'MENU_ALREADY_SET';
    end if;
  end if;

  if coalesce(btrim(p_name), '') = '' then raise exception 'EMPTY_INGREDIENT'; end if;
  if (select count(*) from menu_ingredients where proposal_id = p_proposal_id) >= 40 then
    raise exception 'TOO_MANY_INGREDIENTS';
  end if;

  insert into menu_ingredients (proposal_id, name, position, added_by)
  values (
    p_proposal_id, left(btrim(p_name), 80),
    coalesce((select max(position) from menu_ingredients where proposal_id = p_proposal_id), 0) + 1,
    -- The author adding to their own recipe is still the recipe.
    case when v_me = v_p.member_id then null else v_me end
  )
  returning id into v_id;
  return v_id;
end;
$$;

grant execute on function add_menu_ingredient(uuid, text) to authenticated;

create or replace function delete_menu_ingredient(p_ingredient_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_p menu_proposals;
  v_i menu_ingredients;
  v_me uuid;
begin
  select * into v_i from menu_ingredients where id = p_ingredient_id;
  if not found then raise exception 'INGREDIENT_NOT_FOUND'; end if;
  select * into v_p from menu_proposals where id = v_i.proposal_id;

  if is_round_host(v_p.round_id, auth.uid()) then
    delete from menu_ingredients where id = p_ingredient_id;
    return;
  end if;

  v_me := shared_menu_seat(v_p.round_id);
  if v_p.member_id = v_me
     or (v_i.added_by = v_me and v_i.claimed_by is null) then
    delete from menu_ingredients where id = p_ingredient_id;
    return;
  end if;
  raise exception 'NOT_YOURS';
end;
$$;

grant execute on function delete_menu_ingredient(uuid) to authenticated;

drop function if exists claim_menu_ingredient(uuid, boolean);

-- p_note: how you bring it. Ignored when giving it back. Claiming again with a
-- different note just changes the note.
create or replace function claim_menu_ingredient(p_ingredient_id uuid, p_claim boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_round_id uuid;
  v_chosen boolean;
  v_claimed uuid;
  v_member_id uuid;
begin
  select p.round_id, p.chosen, i.claimed_by into v_round_id, v_chosen, v_claimed
  from menu_ingredients i join menu_proposals p on p.id = i.proposal_id
  where i.id = p_ingredient_id
  for update of i;
  if not found then raise exception 'INGREDIENT_NOT_FOUND'; end if;

  v_member_id := shared_menu_seat(v_round_id);
  if not v_chosen then raise exception 'NOT_ON_THE_MENU'; end if;

  if p_claim then
    if v_claimed is not null and v_claimed <> v_member_id then raise exception 'ALREADY_CLAIMED'; end if;
    if char_length(coalesce(p_note, '')) > 80 then raise exception 'NOTE_TOO_LONG'; end if;
    update menu_ingredients
       set claimed_by = v_member_id,
           claim_note = nullif(btrim(coalesce(p_note, '')), '')
     where id = p_ingredient_id;
  else
    if v_claimed is distinct from v_member_id then raise exception 'NOT_YOURS'; end if;
    update menu_ingredients set claimed_by = null, claim_note = null where id = p_ingredient_id;
  end if;
end;
$$;

grant execute on function claim_menu_ingredient(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- What else I bring.
-- ---------------------------------------------------------------------------

create or replace function add_menu_extra(p_round_id uuid, p_what text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_member_id uuid := shared_menu_seat(p_round_id);
  v_id uuid;
begin
  -- "I'm also bringing" belongs to a menu that exists: before the host has
  -- set it, it would be a guess about a dinner nobody has decided yet.
  if not exists (select 1 from menu_proposals where round_id = p_round_id and chosen) then
    raise exception 'MENU_NOT_SET';
  end if;
  if (select count(*) from menu_extras where round_id = p_round_id and member_id = v_member_id) >= 10 then
    raise exception 'TOO_MANY_EXTRAS';
  end if;
  insert into menu_extras (round_id, member_id, what)
  values (p_round_id, v_member_id, left(btrim(p_what), 80))
  returning id into v_id;
  return v_id;
end;
$$;

grant execute on function add_menu_extra(uuid, text) to authenticated;

create or replace function delete_menu_extra(p_extra_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_e menu_extras;
begin
  select * into v_e from menu_extras where id = p_extra_id;
  if not found then raise exception 'EXTRA_NOT_FOUND'; end if;
  if not is_round_host(v_e.round_id, auth.uid())
     and v_e.member_id <> shared_menu_seat(v_e.round_id) then
    raise exception 'NOT_YOURS';
  end if;
  delete from menu_extras where id = p_extra_id;
end;
$$;

grant execute on function delete_menu_extra(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The whole menu in one read.
-- ---------------------------------------------------------------------------

create or replace function get_shared_menu(p_round_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_me uuid;
begin
  if not (is_round_host(p_round_id, v_uid) or is_round_member(p_round_id, v_uid)) then
    raise exception 'not a member of this round';
  end if;

  select id into v_me from round_members
  where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE';

  return jsonb_build_object(
    'proposals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'title', p.title,
        'notes', p.notes,
        'author', coalesce(ap.display_name, am.secret_name),
        'mine', p.member_id = v_me,
        'chosen', p.chosen,
        'votes', (select count(*) from menu_votes v where v.proposal_id = p.id),
        'voted', exists (select 1 from menu_votes v where v.proposal_id = p.id and v.member_id = v_me),
        'voters', coalesce((
          select jsonb_agg(coalesce(vp.display_name, vm.secret_name) order by v.created_at)
          from menu_votes v
          join round_members vm on vm.id = v.member_id
          left join profiles vp on vp.id = vm.profile_id
          where v.proposal_id = p.id
        ), '[]'::jsonb),
        'ingredients', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id,
            'name', i.name,
            'claimed_by', coalesce(cp.display_name, cm.secret_name),
            'mine', i.claimed_by = v_me,
            'note', i.claim_note,
            -- Null for the recipe as its author wrote it; a name for a line
            -- somebody else added.
            'added_by', case when i.added_by is null then null
                             else coalesce(xp.display_name, xm.secret_name) end,
            'added_by_me', i.added_by = v_me
          ) order by (i.added_by is not null), i.position, i.created_at)
          from menu_ingredients i
          left join round_members cm on cm.id = i.claimed_by
          left join profiles cp on cp.id = cm.profile_id
          left join round_members xm on xm.id = i.added_by
          left join profiles xp on xp.id = xm.profile_id
          where i.proposal_id = p.id
        ), '[]'::jsonb)
      ) order by p.chosen desc, p.created_at)
      from menu_proposals p
      join round_members am on am.id = p.member_id
      left join profiles ap on ap.id = am.profile_id
      where p.round_id = p_round_id
    ), '[]'::jsonb),
    'extras', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id,
        'what', e.what,
        'who', coalesce(ep.display_name, em.secret_name),
        'mine', e.member_id = v_me
      ) order by e.created_at)
      from menu_extras e
      join round_members em on em.id = e.member_id
      left join profiles ep on ep.id = em.profile_id
      where e.round_id = p_round_id
    ), '[]'::jsonb)
  );
end;
$$;

grant execute on function get_shared_menu(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- THE PHASE MACHINE, FOR BOTH KINDS AND AN OPEN DATE.
--
-- 0035's body, with the step counted on the phases this dinner actually goes
-- through rather than on the whole enum:
--   * BRIEFS_CLOSED is skipped unless a round is parked in it (as in 0035);
--   * VOTING is skipped when voting is off — restoring 0013's DINNER <->
--     RESULTS hop, which 0035's rewrite had dropped;
--   * ASSIGNED is skipped by a shared-menu dinner, which has no roulette:
--     LOCKED steps straight to DINNER, and two seats are enough to lock.
-- And one new guard: a dinner whose date the table is deciding cannot be dealt
-- (or, shared, started) until the Executive Chef has confirmed a day.
-- ---------------------------------------------------------------------------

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

  -- The phases this dinner goes through. A phase the round is sitting in is
  -- always kept, so nothing already in flight is stranded.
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
      select count(*) into v_active_count from round_members
      where round_id = p_round_id and status = 'ACTIVE' and approved;
      select count(*) into v_slot_count from slots where round_id = p_round_id;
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

grant execute on function advance_phase(uuid, round_status) to authenticated;
