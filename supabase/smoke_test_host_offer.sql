-- The Executive Chef hands the role over, with consent (0124). Against a local stack:
--   docker exec -i supabase_db_covertcook psql -U postgres -d postgres < supabase/smoke_test_host_offer.sql
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000006a1', 'alice11@test.local'),
  ('00000000-0000-0000-0000-0000000006a2', 'bob11@test.local'),
  ('00000000-0000-0000-0000-0000000006a3', 'carol11@test.local');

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

select _as('00000000-0000-0000-0000-0000000006a1'); select complete_signup('Alice11', 'it', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000006a2'); select complete_signup('Bob11', 'en', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000006a3'); select complete_signup('Carol11', 'fr', true, '[]'::jsonb);

select _as('00000000-0000-0000-0000-0000000006a1');
select create_round('Smoke 11', 'CODE', 'ANONYMOUS', 'FREE', null, null, 'Europe/Paris', null, false, false) as round_id \gset
select advance_phase(:'round_id'::uuid, 'OPEN');
select join_code from rounds where id = :'round_id'::uuid \gset
select _as('00000000-0000-0000-0000-0000000006a2'); select join_round(:'join_code');

\echo '--- only the host offers, only to somebody seated, never to themselves ---'
select _refused(format('select offer_host(%L, %L)', :'round_id', '00000000-0000-0000-0000-0000000006a2'), 'only the Executive Chef%');
select _as('00000000-0000-0000-0000-0000000006a1');
select _refused(format('select offer_host(%L, %L)', :'round_id', '00000000-0000-0000-0000-0000000006a1'), 'NOT_AT_THIS_TABLE');
select _refused(format('select offer_host(%L, %L)', :'round_id', '00000000-0000-0000-0000-0000000006a3'), 'NOT_AT_THIS_TABLE');
select _refused(format('select answer_host_offer(%L, true)', :'round_id'), 'NO_SUCH_OFFER');
select _refused('select * from host_offers', 'permission denied%');
select _refused(format('select transfer_host(%L, %L)', :'round_id', :'round_id'), '%does not exist');

\echo '--- an offer moves nothing by itself; Bob declines, Alice sees it ---'
select offer_host(:'round_id'::uuid, '00000000-0000-0000-0000-0000000006a2');
select * from get_host_offer(:'round_id'::uuid);
select _as('00000000-0000-0000-0000-0000000006a3');
do $$ begin if exists (select 1 from my_host_offers()) then raise exception 'Carol sees an offer that is not hers'; end if; end $$;
select _as('00000000-0000-0000-0000-0000000006a2');
select round_name, from_name from my_host_offers();
select answer_host_offer(:'round_id'::uuid, false);
select _refused(format('select answer_host_offer(%L, true)', :'round_id'), 'NO_SUCH_OFFER');
select _as('00000000-0000-0000-0000-0000000006a1');
do $$
declare v_round uuid := (select id from rounds where name = 'Smoke 11');
begin
  if not (select declined from get_host_offer(v_round)) then raise exception 'the refusal is not shown'; end if;
  if (select host_id from rounds where id = v_round) <> '00000000-0000-0000-0000-0000000006a1' then raise exception 'a refusal moved the role'; end if;
end $$;

\echo '--- withdrawn before the answer: too late to accept ---'
select offer_host(:'round_id'::uuid, '00000000-0000-0000-0000-0000000006a2');
select withdraw_host_offer(:'round_id'::uuid);
select _as('00000000-0000-0000-0000-0000000006a2');
select _refused(format('select answer_host_offer(%L, true)', :'round_id'), 'NO_SUCH_OFFER');

\echo '--- offered again, accepted by a guest: role, powers and the old host''s way out all move ---'
select set_my_guest(:'round_id'::uuid, true);
select _as('00000000-0000-0000-0000-0000000006a1');
select offer_host(:'round_id'::uuid, '00000000-0000-0000-0000-0000000006a2');
select _as('00000000-0000-0000-0000-0000000006a2');
select answer_host_offer(:'round_id'::uuid, true);
do $$
declare v_round uuid := (select id from rounds where name = 'Smoke 11');
begin
  if (select host_id from rounds where id = v_round) <> '00000000-0000-0000-0000-0000000006a2' then raise exception 'the role did not move'; end if;
  if (select count(*) from list_round_members(v_round) where role = 'HOST') <> 1 then raise exception 'not exactly one host'; end if;
  if not exists (select 1 from list_round_members(v_round) where role = 'HOST' and profile_id = auth.uid()) then raise exception 'the wrong seat is host'; end if;
  if exists (select 1 from my_host_offers()) then raise exception 'the offer outlived its answer'; end if;
  perform set_my_guest(v_round, false);
  perform _refused(format('select set_my_guest(%L, true)', v_round), 'GUEST_NOT_HOST');
end $$;
select _as('00000000-0000-0000-0000-0000000006a1');
select _refused(format('select advance_phase(%L, %L)', :'round_id', 'LOCKED'), '%');
select leave_round(:'round_id'::uuid);

\echo '--- the phone list is for the server alone ---'
select _refused(format('select * from push_audience_for_host_offer(%L, %L)', :'round_id', :'round_id'), 'permission denied%');

rollback;
\echo 'host offer smoke test: OK (rolled back)'
