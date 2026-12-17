-- The optional vote of a shared menu (0126) and dates still to come (0127).
-- Against a local stack:
--   docker exec -i supabase_db_covertcook psql -U postgres -d postgres < supabase/smoke_test_menu_poll.sql
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000008a1', 'alice13@test.local'),
  ('00000000-0000-0000-0000-0000000008a2', 'bob13@test.local'),
  ('00000000-0000-0000-0000-0000000008a3', 'carol13@test.local'),
  ('00000000-0000-0000-0000-0000000008a4', 'dave13@test.local');

create or replace function _as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, false);
$$;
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
create or replace function _is(p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'expected "%", got "%"', p_want, p_got; end if;
end;
$$;

set role authenticated;
select _as('00000000-0000-0000-0000-0000000008a1'); select complete_signup('Alice13', 'it', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000008a2'); select complete_signup('Bob13', 'en', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000008a3'); select complete_signup('Carol13', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000008a4'); select complete_signup('Dave13', 'es', true, '[]'::jsonb);

select _as('00000000-0000-0000-0000-0000000008a1');
select create_round('Smoke 13', 'CODE', 'OPEN', 'FREE', null, null, 'Europe/Paris', null, false, false) as r \gset
select set_dinner_kind(:'r'::uuid, 'SHARED_MENU');
select set_date_poll(:'r'::uuid, true, null);
select advance_phase(:'r'::uuid, 'OPEN');
select join_code from rounds where id = :'r'::uuid \gset
select _as('00000000-0000-0000-0000-0000000008a2'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000008a3'); select join_round(:'join_code');

\echo '--- a day that has gone cannot be confirmed; today can ---'
select _as('00000000-0000-0000-0000-0000000008a1');
select _refused(format('select confirm_dinner_date(%L, %L, 4::smallint)', :'r', current_date - 2), 'DATE_IN_PAST');
select confirm_dinner_date(:'r'::uuid, (now() at time zone 'Europe/Paris')::date, 4::smallint);

\echo '--- the menu: Alice proposes risotto, Bob brings the rice ---'
select add_menu_proposal(:'r'::uuid, 'Risotto', '', array['rice', 'saffron']) as p \gset
select set_menu_chosen(:'p'::uuid, true);
select i->>'id' as rice from jsonb_array_elements(get_shared_menu(:'r'::uuid)->'proposals'->0->'ingredients') i where i->>'name' = 'rice' \gset
select i->>'id' as saffron from jsonb_array_elements(get_shared_menu(:'r'::uuid)->'proposals'->0->'ingredients') i where i->>'name' = 'saffron' \gset
select _as('00000000-0000-0000-0000-0000000008a2'); select claim_menu_ingredient(:'rice'::uuid, true);

\echo '--- no vote before the day, and none by default ---'
select _as('00000000-0000-0000-0000-0000000008a1');
select _refused(format('select set_menu_poll(%L, true, true)', :'r'), 'POLL_ONLY_AT_DINNER');
select advance_phase(:'r'::uuid, 'LOCKED');
select advance_phase(:'r'::uuid, 'DINNER');
select _is(get_menu_poll(:'r'::uuid)->>'cook', 'false');
select _refused(format('select cast_menu_poll_vote(%L, %L, %L)', :'r', 'DISH', :'rice'), 'POLL_OFF');

\echo '--- only the host opens it, only the questions asked are answered ---'
select _as('00000000-0000-0000-0000-0000000008a2');
select _refused(format('select set_menu_poll(%L, true, true)', :'r'), 'only the host%');
select _as('00000000-0000-0000-0000-0000000008a1');
select set_menu_poll(:'r'::uuid, false, true);
select _as('00000000-0000-0000-0000-0000000008a3');
select _refused(format('select cast_menu_poll_vote(%L, %L, %L)', :'r', 'COOK', :'rice'), 'POLL_OFF');
select _refused(format('select cast_menu_poll_vote(%L, %L, %L)', :'r', 'DISH', :'saffron'), 'NOT_AN_OPTION');

\echo '--- both questions; nobody votes for themselves ---'
select _as('00000000-0000-0000-0000-0000000008a1'); select set_menu_poll(:'r'::uuid, true, true);
select _refused(format('select cast_menu_poll_vote(%L, %L, %L)', :'r', 'DISH', :'p'), 'NOT_YOUR_OWN');
select o->>'id' as alice from jsonb_array_elements(get_menu_poll(:'r'::uuid)->'options') o where o->>'question' = 'COOK' and (o->>'own')::boolean \gset
select _refused(format('select cast_menu_poll_vote(%L, %L, %L)', :'r', 'COOK', :'alice'), 'NOT_YOUR_OWN');
select cast_menu_poll_vote(:'r'::uuid, 'DISH', :'rice'::uuid);
select _as('00000000-0000-0000-0000-0000000008a2'); select cast_menu_poll_vote(:'r'::uuid, 'COOK', :'alice'::uuid);
select _as('00000000-0000-0000-0000-0000000008a3');
select cast_menu_poll_vote(:'r'::uuid, 'COOK', :'alice'::uuid);
select cast_menu_poll_vote(:'r'::uuid, 'DISH', :'p'::uuid);
select cast_menu_poll_vote(:'r'::uuid, 'DISH', :'rice'::uuid);

\echo '--- while it is open: how many, never how it is going ---'
select _is(get_menu_poll(:'r'::uuid)->>'voted', '3');
select _is(get_menu_poll(:'r'::uuid)->'mine'->>'DISH', :'rice');
select _is((select count(*)::text from jsonb_array_elements(get_menu_poll(:'r'::uuid)->'options') o where o->>'votes' is not null), '0');

\echo '--- a stranger, and the tables themselves ---'
select _as('00000000-0000-0000-0000-0000000008a4');
select _refused(format('select get_menu_poll(%L)', :'r'), 'not a member%');
select _refused('select * from menu_poll_votes', 'permission denied%');
select _refused('select * from menu_polls', 'permission denied%');
select _refused(format('select * from menu_poll_options(%L)', :'r'), 'permission denied%');

\echo '--- closed: counts for everybody, no more votes ---'
select _as('00000000-0000-0000-0000-0000000008a1'); select close_menu_poll(:'r'::uuid);
select _as('00000000-0000-0000-0000-0000000008a2');
select _refused(format('select cast_menu_poll_vote(%L, %L, null)', :'r', 'COOK'), 'POLL_CLOSED');
select _is((select o->>'votes' from jsonb_array_elements(get_menu_poll(:'r'::uuid)->'options') o where o->>'id' = :'rice'), '2');
select _is((select o->>'votes' from jsonb_array_elements(get_menu_poll(:'r'::uuid)->'options') o where o->>'id' = :'alice'), '2');

\echo '--- the results stay after the dinner ---'
select _as('00000000-0000-0000-0000-0000000008a1'); select advance_phase(:'r'::uuid, 'RESULTS');
select _is(get_menu_poll(:'r'::uuid)->>'closed', 'true');
select _refused(format('select set_menu_poll(%L, true, true)', :'r'), 'POLL_ONLY_AT_DINNER');

rollback;
\echo 'menu poll smoke test: OK (rolled back)'
