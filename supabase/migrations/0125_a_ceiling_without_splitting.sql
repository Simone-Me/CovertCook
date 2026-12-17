-- ---------------------------------------------------------------------------
-- A CEILING WITHOUT SPLITTING.
--
-- A budget could only be set on a dinner that shares its costs, so "everyone
-- pays their own, but let's stay under fifteen each" could not be said. There
-- are four answers, and the two columns already hold them all:
--
--   cost_mode  budget_per_head
--   NONE       null             no budget
--   NONE       a number         a ceiling only: each pays their own
--   SHARED     a number         shared, with a ceiling
--   SHARED     null             shared, no limit
--
-- Only the two setters refused the second line. Whether costs are shared is
-- still settled at creation, and the number still moves all evening (0074).
-- ---------------------------------------------------------------------------

comment on column rounds.budget_per_head is
  'Cents. With cost_mode NONE it is a ceiling only, each paying their own (0125).';

create or replace function set_cost_settings(
  p_round_id uuid,
  p_mode cost_mode,
  p_budget_per_head int default null,
  p_currency text default 'EUR'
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
  select * into v_round from rounds where id = p_round_id;
  if not found then raise exception 'round not found'; end if;
  if not is_round_host(p_round_id, v_uid) then
    raise exception 'only the host can set the budget';
  end if;

  if v_round.cost_mode is distinct from p_mode and v_round.status <> 'DRAFT' then
    raise exception 'MODE_SETTLED';
  end if;

  update rounds
  set cost_mode = p_mode,
      budget_per_head = p_budget_per_head,
      currency = coalesce(nullif(btrim(p_currency), ''), 'EUR')
  where id = p_round_id;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'ROUND_UPDATED',
          jsonb_build_object('cost_mode', p_mode, 'budget_per_head', p_budget_per_head));
end;
$$;

grant execute on function set_cost_settings(uuid, cost_mode, int, text) to authenticated;

create or replace function set_budget_per_head(p_round_id uuid, p_budget_per_head int)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round rounds;
begin
  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'round not found'; end if;

  if not is_round_host(p_round_id, v_uid) then
    raise exception 'only the Executive Chef sets the budget';
  end if;

  if v_round.cost_mode <> 'SHARED' then
    -- No budget was agreed at all: nothing to move.
    if v_round.budget_per_head is null then raise exception 'COSTS_NOT_SHARED'; end if;
    -- A ceiling is the whole of this option; it moves, it does not vanish.
    if p_budget_per_head is null then raise exception 'AMOUNT_INVALID'; end if;
  end if;

  -- A record does not take new numbers (0054): the settlement has been read
  -- and people have paid each other by then.
  if v_round.status in ('ARCHIVED', 'CANCELLED') then
    raise exception 'ROUND_IS_OVER';
  end if;

  if p_budget_per_head is not null and (p_budget_per_head < 0 or p_budget_per_head > 100000000) then
    raise exception 'AMOUNT_INVALID';
  end if;

  update rounds set budget_per_head = p_budget_per_head where id = p_round_id;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'ROUND_UPDATED', jsonb_build_object('budget_per_head', p_budget_per_head));
end;
$$;

grant execute on function set_budget_per_head(uuid, int) to authenticated;
