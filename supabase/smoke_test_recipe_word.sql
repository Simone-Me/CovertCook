-- A word in a recipe goes to the Executive Chef (0117). Run against a local
-- stack with migrations applied:
--   docker exec -i supabase_db_covertcook psql -U postgres -d postgres < supabase/smoke_test_recipe_word.sql
-- Alice hosts; Bob, Carol, Dave cook. Bob sends a recipe with a flagged word.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000002a1', 'alice3@test.local'),
  ('00000000-0000-0000-0000-0000000002a2', 'bob3@test.local'),
  ('00000000-0000-0000-0000-0000000002a3', 'carol3@test.local'),
  ('00000000-0000-0000-0000-0000000002a4', 'dave3@test.local');

create or replace function _as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, false);
$$;

set role authenticated;

select _as('00000000-0000-0000-0000-0000000002a1'); select complete_signup('Alice3', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000002a2'); select complete_signup('Bob3', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000002a3'); select complete_signup('Carol3', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000002a4'); select complete_signup('Dave3', 'fr', true, '[]'::jsonb);

select _as('00000000-0000-0000-0000-0000000002a1');
select create_round('Word Dinner', 'CODE', 'ANONYMOUS', 'FREE', null, null, 'Europe/Paris', null, false, false) as round_id \gset
select advance_phase(:'round_id'::uuid, 'OPEN');
select join_code from rounds where id = :'round_id'::uuid \gset

select _as('00000000-0000-0000-0000-0000000002a2'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000002a3'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000002a4'); select join_round(:'join_code');

select _as('00000000-0000-0000-0000-0000000002a1');
select advance_phase(:'round_id'::uuid, 'LOCKED');
select generate_assignment(:'round_id'::uuid);
select advance_phase(:'round_id'::uuid, 'ASSIGNED');

\echo '--- before sending, there is nothing to report (expect NOTHING_WRITTEN) ---'
select _as('00000000-0000-0000-0000-0000000002a2');
do $$ begin
  begin
    perform report_my_recipe_word((select id from rounds where name = 'Word Dinner'), 'stronzo', 'x');
    raise exception 'reported an unsent recipe';
  exception when others then
    if sqlerrm <> 'NOTHING_WRITTEN' then raise; end if;
  end;
end $$;

\echo '--- Bob sends, and the recipe is delivered at once ---'
select save_brief_draft(:'round_id'::uuid, 'Gratin', 'MAIN', '[{"name":"patate","quantity":1,"unit":"kg"}]'::jsonb,
  'Tagliare le patate. Aggiungere questo stronzo di formaggio. Cuocere 40 minuti.', null, 2, '8', 30, null, '{}', true);
select submit_brief(:'round_id'::uuid);
select report_my_recipe_word(:'round_id'::uuid, 'stronzo', 'Aggiungere questo stronzo di formaggio.');
\echo '--- reporting twice keeps one open alert ---'
select report_my_recipe_word(:'round_id'::uuid, 'stronzo', 'Aggiungere questo stronzo di formaggio.');

reset role;
select count(*) filter (where status = 'SUBMITTED') as delivered from briefs b
join pairings p on p.id = b.pairing_id where p.round_id = :'round_id'::uuid;
set role authenticated;

\echo '--- the Executive Chef sees the sentence, the dish and the seat (expect 1 row, REPORTED_RECIPE) ---'
select _as('00000000-0000-0000-0000-0000000002a1');
select alert_type, phrase, dish, who is not null as has_seat_name, seat_id is not null as has_seat
from get_host_alerts_detailed(:'round_id'::uuid) where alert_type = 'REPORTED_RECIPE';

\echo '--- "It is an insult": the seat is warned like on the fridge ---'
select warn_member(:'round_id'::uuid,
  (select seat_id from get_host_alerts_detailed(:'round_id'::uuid) where alert_type = 'REPORTED_RECIPE'),
  null, null);
reset role;
select count(*) as warnings from member_warnings w join round_members m on m.id = w.member_id
where m.round_id = :'round_id'::uuid;

rollback;
\echo 'recipe word smoke test: OK (rolled back)'
