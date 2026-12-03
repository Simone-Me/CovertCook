-- Guests are not a course, and an old chain is not reused (0116). Run against a
-- local stack with migrations applied:
--   docker exec -i supabase_db_covertcook psql -U postgres -d postgres < supabase/smoke_test_guest2.sql
-- The reported case: a composed menu, the roulette dealt, one recipe started,
-- the Executive Chef steps back to OPEN and a chef becomes a guest.
-- Alice hosts; Bob, Carol, Dave, Eve cook; Eve then becomes a guest.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000001a1', 'alice2@test.local'),
  ('00000000-0000-0000-0000-0000000001a2', 'bob2@test.local'),
  ('00000000-0000-0000-0000-0000000001a3', 'carol2@test.local'),
  ('00000000-0000-0000-0000-0000000001a4', 'dave2@test.local'),
  ('00000000-0000-0000-0000-0000000001a5', 'eve2@test.local');

create or replace function _as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, false);
$$;

set role authenticated;

select _as('00000000-0000-0000-0000-0000000001a1'); select complete_signup('Alice2', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000001a2'); select complete_signup('Bob2', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000001a3'); select complete_signup('Carol2', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000001a4'); select complete_signup('Dave2', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000001a5'); select complete_signup('Eve2', 'fr', true, '[]'::jsonb);

select _as('00000000-0000-0000-0000-0000000001a1');
select create_round('Guest Menu Dinner', 'CODE', 'ANONYMOUS', 'CATEGORIES', null, null, 'Europe/Paris', null, false, false) as round_id \gset
select advance_phase(:'round_id'::uuid, 'OPEN');
select join_code from rounds where id = :'round_id'::uuid \gset

select _as('00000000-0000-0000-0000-0000000001a2'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000001a3'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000001a4'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000001a5'); select join_round(:'join_code');

\echo '--- five chefs, five courses, roulette, Bob starts a recipe ---'
select _as('00000000-0000-0000-0000-0000000001a1');
select advance_phase(:'round_id'::uuid, 'LOCKED');
select add_course(:'round_id'::uuid, 'STARTER');
select add_course(:'round_id'::uuid, 'MAIN');
select add_course(:'round_id'::uuid, 'MAIN');
select add_course(:'round_id'::uuid, 'DESSERT');
select add_course(:'round_id'::uuid, 'DESSERT');
select generate_assignment(:'round_id'::uuid);
select advance_phase(:'round_id'::uuid, 'ASSIGNED');

select _as('00000000-0000-0000-0000-0000000001a2');
select save_brief_draft(:'round_id'::uuid, 'Risotto', 'MAIN', '[{"name":"rice","quantity":300,"unit":"g"}]'::jsonb,
  'Toast the rice, add stock a ladle at a time and stir until creamy.', null, 2, '8', 30, null, '{}', true);

\echo '--- step back to OPEN, Eve becomes a guest, lock again ---'
select _as('00000000-0000-0000-0000-0000000001a1');
select advance_phase(:'round_id'::uuid, 'LOCKED');
select advance_phase(:'round_id'::uuid, 'OPEN');
select _as('00000000-0000-0000-0000-0000000001a5');
select set_my_guest(:'round_id'::uuid, true);
select _as('00000000-0000-0000-0000-0000000001a1');
select advance_phase(:'round_id'::uuid, 'LOCKED');

\echo '--- the menu asks for 4 courses, not 5 (expect courses 5, seats 4) ---'
select * from get_menu_status(:'round_id'::uuid);

\echo '--- the old chain is out of date, 1 of 5 started a recipe (expect t, 1, 5) ---'
select * from get_assignment_state(:'round_id'::uuid);

\echo '--- going on with the old chain is refused (expect CHAIN_OUT_OF_DATE) ---'
do $$ begin
  begin
    perform advance_phase((select id from rounds where name = 'Guest Menu Dinner'), 'ASSIGNED');
    raise exception 'old chain was reused';
  exception when others then
    if sqlerrm <> 'CHAIN_OUT_OF_DATE' then raise; end if;
  end;
end $$;

\echo '--- the Executive Chef confirms: recipes discarded, one course off, new roulette (expect 1) ---'
select clear_assignment(:'round_id'::uuid, true) as discarded;
select remove_course(:'round_id'::uuid, (select id from slots where round_id = :'round_id'::uuid and course = 'DESSERT' limit 1));
select generate_assignment(:'round_id'::uuid);

\echo '--- chain of 4 without Eve, no dish dealt to her (expect 4, 0, 0) ---'
select count(*) as links,
       count(*) filter (where sender_display_name = 'Eve2' or cook_display_name = 'Eve2') as eve_links,
       (select count(*) from get_assignment_state(:'round_id'::uuid) where stale) as stale
from get_chain(:'round_id'::uuid);
reset role;
select count(*) as self_pairings from pairings where round_id = :'round_id'::uuid and is_self;
set role authenticated;

select advance_phase(:'round_id'::uuid, 'ASSIGNED');

\echo '--- Eve writes what she brings: her own course appears, the menu still asks 4 (expect 4, 4) ---'
select _as('00000000-0000-0000-0000-0000000001a5');
select save_brief_draft(:'round_id'::uuid, 'Tiramisu', 'DESSERT', '[{"name":"mascarpone","quantity":250,"unit":"g"}]'::jsonb,
  'Whip the cream, layer with coffee-soaked biscuits and chill overnight.', null, 2, '8', 30, null, '{}', true);
select * from get_menu_status(:'round_id'::uuid);

\echo '--- the pass counts recipes against the 4 chefs, not 5 people (expect 4; 0117) ---'
select total_players from get_round_progress(:'round_id'::uuid);

\echo '--- a guest draft is not a recipe being written, a chef draft is (expect 0, then 1; 0118) ---'
select briefs_drafting from get_round_progress(:'round_id'::uuid);
select _as('00000000-0000-0000-0000-0000000001a2');
select save_brief_draft(:'round_id'::uuid, 'Risotto', 'MAIN', '[{"name":"rice","quantity":300,"unit":"g"}]'::jsonb,
  'Toast the rice, add stock a ladle at a time and stir until creamy.', null, 2, '8', 30, null, '{}', true);
select briefs_drafting from get_round_progress(:'round_id'::uuid);
reset role;
select count(*) filter (where for_guest) as guest_courses, count(*) as all_courses
from slots where round_id = :'round_id'::uuid;
set role authenticated;

\echo '--- clearing the roulette takes the guest course with it (expect 4 courses left, 0 for guests) ---'
select _as('00000000-0000-0000-0000-0000000001a1');
select advance_phase(:'round_id'::uuid, 'LOCKED');
select clear_assignment(:'round_id'::uuid, true);
reset role;
select count(*) as courses, count(*) filter (where for_guest) as guest_courses
from slots where round_id = :'round_id'::uuid;

rollback;
\echo 'guest smoke test 2: OK (rolled back)'
