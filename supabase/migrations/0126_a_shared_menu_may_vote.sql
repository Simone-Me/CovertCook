-- ---------------------------------------------------------------------------
-- A MENU COOKED TOGETHER MAY VOTE, IF ITS HOST WANTS TO.
--
-- 0114 gave a shared-menu dinner no vote at all, and that stays the default.
-- On the day (DINNER) the Executive Chef may now open a small one: the best
-- cook, the best recipe or ingredient, or both. It is not the ranked ballot of
-- the secret dinner — that one is built on the chain, which this dinner does
-- not have — but one choice per person and question, changeable until closed.
--
-- WHO VOTED FOR WHOM IS NEVER SENT, not even to the host: get_menu_poll
-- returns the reader's own choices, how many people have voted, and the counts
-- only once the vote is closed (by the host, or because the dinner moved on).
-- Nobody votes for themselves, their own recipe or what they brought.
--
-- menu_poll_votes has no column for the dinner: the voter's seat says it, and
-- a key between rounds and round_members is what broke the dinner list (0115).
-- target_id has no foreign key because it points at one of three tables;
-- a vote whose target is gone stops counting.
-- ---------------------------------------------------------------------------

create table if not exists menu_polls (
  round_id uuid primary key references rounds (id) on delete cascade,
  best_cook boolean not null default false,
  best_dish boolean not null default false,
  closed boolean not null default false
);

create table if not exists menu_poll_votes (
  id uuid primary key default gen_random_uuid(),
  voter_id uuid not null references round_members (id) on delete cascade,
  question text not null check (question in ('COOK', 'DISH')),
  target_id uuid not null,
  unique (voter_id, question)
);

alter table menu_polls enable row level security;
alter table menu_poll_votes enable row level security;
revoke all on menu_polls, menu_poll_votes from anon, authenticated;

-- What can be voted for, in one place: the casting, the list and the count all
-- read it, so they cannot disagree. owner_id is who may not choose it.
create or replace function menu_poll_options(p_round_id uuid)
returns table (question text, kind text, target_id uuid, label text, who text, owner_id uuid, pos bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select 'COOK', 'COOK', m.id, coalesce(p.display_name, m.secret_name), null::text, m.id,
         row_number() over (order by coalesce(p.display_name, m.secret_name))
  from round_members m left join profiles p on p.id = m.profile_id
  where m.round_id = p_round_id and m.status = 'ACTIVE' and m.approved
  union all
  select 'DISH', 'RECIPE', mp.id, mp.title, coalesce(p.display_name, m.secret_name), mp.member_id,
         row_number() over (order by mp.created_at)
  from menu_proposals mp
  join round_members m on m.id = mp.member_id
  left join profiles p on p.id = m.profile_id
  where mp.round_id = p_round_id and mp.chosen
  union all
  -- Only what somebody brought: an ingredient nobody claimed was not there.
  select 'DISH', 'INGREDIENT', i.id, i.name, coalesce(p.display_name, m.secret_name), i.claimed_by,
         10000 + row_number() over (order by mp.created_at, i.position, i.created_at)
  from menu_ingredients i
  join menu_proposals mp on mp.id = i.proposal_id
  join round_members m on m.id = i.claimed_by
  left join profiles p on p.id = m.profile_id
  where mp.round_id = p_round_id and mp.chosen
$$;

revoke all on function menu_poll_options(uuid) from public, anon, authenticated;

-- The host turns questions on and off. Changing them reopens a closed vote;
-- votes already given are kept.
create or replace function set_menu_poll(p_round_id uuid, p_best_cook boolean, p_best_dish boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_round rounds;
begin
  if not is_round_host(p_round_id, auth.uid()) then
    raise exception 'only the host can change this';
  end if;
  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'round not found'; end if;
  if v_round.dinner_kind <> 'SHARED_MENU' then raise exception 'NOT_A_SHARED_MENU'; end if;
  if v_round.status <> 'DINNER' then raise exception 'POLL_ONLY_AT_DINNER'; end if;

  insert into menu_polls (round_id, best_cook, best_dish)
  values (p_round_id, coalesce(p_best_cook, false), coalesce(p_best_dish, false))
  on conflict (round_id) do update
    set best_cook = excluded.best_cook, best_dish = excluded.best_dish, closed = false;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, auth.uid(), 'MENU_POLL_SET',
          jsonb_build_object('cook', p_best_cook, 'dish', p_best_dish));
end;
$$;

revoke all on function set_menu_poll(uuid, boolean, boolean) from public, anon;
grant execute on function set_menu_poll(uuid, boolean, boolean) to authenticated;

create or replace function close_menu_poll(p_round_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not is_round_host(p_round_id, auth.uid()) then
    raise exception 'only the host can change this';
  end if;
  if not exists (select 1 from rounds where id = p_round_id and status = 'DINNER') then
    raise exception 'POLL_ONLY_AT_DINNER';
  end if;
  update menu_polls set closed = true where round_id = p_round_id and (best_cook or best_dish);
  if not found then raise exception 'POLL_OFF'; end if;
  insert into audit_log (round_id, actor_id, action) values (p_round_id, auth.uid(), 'MENU_POLL_CLOSED');
end;
$$;

revoke all on function close_menu_poll(uuid) from public, anon;
grant execute on function close_menu_poll(uuid) to authenticated;

-- One choice per question. A null target takes it back.
create or replace function cast_menu_poll_vote(p_round_id uuid, p_question text, p_target uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := shared_menu_seat(p_round_id);
  v_poll menu_polls;
  v_owner uuid;
begin
  -- Locked, so a vote cannot slip in while the host is closing.
  select * into v_poll from menu_polls where round_id = p_round_id for share;
  if not found
     or not (case p_question when 'COOK' then v_poll.best_cook when 'DISH' then v_poll.best_dish else false end) then
    raise exception 'POLL_OFF';
  end if;
  if v_poll.closed or not exists (select 1 from rounds where id = p_round_id and status = 'DINNER') then
    raise exception 'POLL_CLOSED';
  end if;

  if p_target is null then
    delete from menu_poll_votes where voter_id = v_me and question = p_question;
    return;
  end if;

  select o.owner_id into v_owner from menu_poll_options(p_round_id) o
  where o.question = p_question and o.target_id = p_target;
  if not found then raise exception 'NOT_AN_OPTION'; end if;
  if v_owner = v_me then raise exception 'NOT_YOUR_OWN'; end if;

  insert into menu_poll_votes (voter_id, question, target_id)
  values (v_me, p_question, p_target)
  on conflict (voter_id, question) do update set target_id = excluded.target_id;
end;
$$;

revoke all on function cast_menu_poll_vote(uuid, text, uuid) from public, anon;
grant execute on function cast_menu_poll_vote(uuid, text, uuid) to authenticated;

create or replace function get_menu_poll(p_round_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_me uuid;
  v_status round_status;
  v_poll menu_polls;
  v_closed boolean;
begin
  if not (is_round_host(p_round_id, v_uid) or is_round_member(p_round_id, v_uid)) then
    raise exception 'not a member of this round';
  end if;
  select status into v_status from rounds where id = p_round_id;
  select * into v_poll from menu_polls where round_id = p_round_id;
  if not found or not (v_poll.best_cook or v_poll.best_dish) then
    return jsonb_build_object('cook', false, 'dish', false, 'closed', false, 'voted', 0,
                              'eligible', 0, 'mine', '{}'::jsonb, 'options', '[]'::jsonb);
  end if;
  -- Stepping back before the dinner hides nothing and opens nothing: only a
  -- dinner that has moved on closes its vote.
  v_closed := v_poll.closed or v_status in ('RESULTS', 'ARCHIVED');

  select id into v_me from round_members
  where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE' and approved;

  return jsonb_build_object(
    'cook', v_poll.best_cook,
    'dish', v_poll.best_dish,
    'closed', v_closed,
    'voted', (
      select count(distinct v.voter_id)
      from menu_poll_votes v join round_members m on m.id = v.voter_id
      where m.round_id = p_round_id and m.status = 'ACTIVE'
        and case v.question when 'COOK' then v_poll.best_cook else v_poll.best_dish end
    ),
    'eligible', (
      select count(*) from round_members
      where round_id = p_round_id and status = 'ACTIVE' and approved
    ),
    'mine', coalesce((
      select jsonb_object_agg(v.question, v.target_id) from menu_poll_votes v where v.voter_id = v_me
    ), '{}'::jsonb),
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
        'question', o.question,
        'kind', o.kind,
        'id', o.target_id,
        'label', o.label,
        'who', o.who,
        'own', o.owner_id is not distinct from v_me,
        'votes', case when v_closed then (
          select count(*) from menu_poll_votes v join round_members m on m.id = v.voter_id
          where v.question = o.question and v.target_id = o.target_id and m.status = 'ACTIVE'
            -- Somebody who picked up the ingredient after voting for it.
            and o.owner_id is distinct from v.voter_id
        ) end
      ) order by o.question, o.pos)
      from menu_poll_options(p_round_id) o
      where case o.question when 'COOK' then v_poll.best_cook else v_poll.best_dish end
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function get_menu_poll(uuid) from public, anon;
grant execute on function get_menu_poll(uuid) to authenticated;
