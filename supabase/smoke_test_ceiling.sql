-- The four budgets (0125). Against a local stack:
--   docker exec -i supabase_db_covertcook psql -U postgres -d postgres < supabase/smoke_test_ceiling.sql
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000007a1', 'alice12@test.local'),
  ('00000000-0000-0000-0000-0000000007a2', 'bob12@test.local'),
  ('00000000-0000-0000-0000-0000000007a3', 'carol12@test.local');

create or replace function _as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, false);
$$;
-- Runs a statement that must be refused with exactly this message.
create or replace function _refused(p_sql text, p_message text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_message then raise exception 'expected "%", got "%"', p_message, sqlerrm; end if;
    return;
  end;
  raise exception 'not refused: %', p_sql;
end;
$$;

set role authenticated;

select _as('00000000-0000-0000-0000-0000000007a1'); select complete_signup('Alice12', 'it', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000007a2'); select complete_signup('Bob12', 'en', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000007a3'); select complete_signup('Carol12', 'fr', true, '[]'::jsonb);

select _as('00000000-0000-0000-0000-0000000007a1');
select create_round('Smoke 12', 'CODE', 'ANONYMOUS', 'FREE', null, null, 'Europe/Paris', null, false, false) as round_id \gset
\echo '--- no budget: nothing to move, nothing to record ---'
select _refused(format('select set_budget_per_head(%L, 1500)', :'round_id'), 'COSTS_NOT_SHARED');

\echo '--- a ceiling only: kept, moves all evening, cannot be emptied, records no spending ---'
select set_cost_settings(:'round_id'::uuid, 'NONE', 1500);
select advance_phase(:'round_id'::uuid, 'OPEN');
select set_budget_per_head(:'round_id'::uuid, 2000);
select _refused(format('select set_budget_per_head(%L, null)', :'round_id'), 'AMOUNT_INVALID');
select _refused(format('select record_expense(%L, 1000)', :'round_id'), 'COSTS_NOT_SHARED');
select _refused(format('select set_cost_settings(%L, %L, null)', :'round_id', 'SHARED'), 'MODE_SETTLED');
do $$ begin
  if (select cost_mode::text || budget_per_head from rounds where name = 'Smoke 12') <> 'NONE2000' then raise exception 'the ceiling was not kept'; end if;
end $$;

\echo '--- shared, with a ceiling and then without ---'
select create_round('Smoke 12b', 'CODE', 'ANONYMOUS', 'FREE', null, null, 'Europe/Paris', null, false, false) as shared_id \gset
select set_cost_settings(:'shared_id'::uuid, 'SHARED', 1500);
select set_budget_per_head(:'shared_id'::uuid, null);
select record_expense(:'shared_id'::uuid, 1000);
do $$ begin
  if (select budget_per_head from rounds where name = 'Smoke 12b') is not null then raise exception 'the limit is still there'; end if;
end $$;

rollback;
\echo 'ceiling smoke test: OK (rolled back)'
