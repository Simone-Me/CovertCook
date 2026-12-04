-- Words a dinner allows (0120) and the fridge's "new" marks (0121). Run
-- against a local stack with migrations applied:
--   docker exec -i supabase_db_covertcook psql -U postgres -d postgres < supabase/smoke_test_allowed_words.sql
-- Alice hosts; Bob, Carol, Dave cook. Bob sends a recipe with a flagged word.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000004a1', 'alice5@test.local'),
  ('00000000-0000-0000-0000-0000000004a2', 'bob5@test.local'),
  ('00000000-0000-0000-0000-0000000004a3', 'carol5@test.local'),
  ('00000000-0000-0000-0000-0000000004a4', 'dave5@test.local');

create or replace function _as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, false);
$$;

set role authenticated;

select _as('00000000-0000-0000-0000-0000000004a1'); select complete_signup('Alice5', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000004a2'); select complete_signup('Bob5', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000004a3'); select complete_signup('Carol5', 'fr', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000004a4'); select complete_signup('Dave5', 'fr', true, '[]'::jsonb);

select _as('00000000-0000-0000-0000-0000000004a1');
select create_round('Allowed Dinner', 'CODE', 'ANONYMOUS', 'FREE', null, null, 'Europe/Paris', null, false, false) as round_id \gset
select advance_phase(:'round_id'::uuid, 'OPEN');
reset role;
select join_code from rounds where id = :'round_id'::uuid \gset
set role authenticated;

select _as('00000000-0000-0000-0000-0000000004a2'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000004a3'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000004a4'); select join_round(:'join_code');

select _as('00000000-0000-0000-0000-0000000004a1');
select advance_phase(:'round_id'::uuid, 'LOCKED');
select generate_assignment(:'round_id'::uuid);
select advance_phase(:'round_id'::uuid, 'ASSIGNED');

\echo '--- Bob sends a recipe with "Rapes" in it and it is reported ---'
select _as('00000000-0000-0000-0000-0000000004a2');
select save_brief_draft(:'round_id'::uuid, 'Gratin', 'MAIN', '[{"name":"gruyère","quantity":200,"unit":"g"}]'::jsonb,
  'Prendre deux rapes. Râper le fromage. Cuire 40 minutes.', null, 2, '8', 30, null, '{}', true);
select submit_brief(:'round_id'::uuid);
select report_my_recipe_word(:'round_id'::uuid, 'Rapes', 'Prendre deux rapes.');

\echo '--- the Executive Chef sees the sentence only: no name, no dish, no pairing ---'
select _as('00000000-0000-0000-0000-0000000004a1');
select alert_type, phrase, who, dish, seat_pairing_id, seat_id is not null as can_warn
from get_host_alerts_detailed(:'round_id'::uuid) where alert_type = 'REPORTED_RECIPE';
do $$ declare r record; begin
  select * into r from get_host_alerts_detailed((select id from rounds where name = 'Allowed Dinner'))
  where alert_type = 'REPORTED_RECIPE';
  if r.who is not null or r.dish is not null or r.seat_pairing_id is not null then
    raise exception 'the reported recipe still says who or which dish';
  end if;
  if r.phrase <> 'Prendre deux rapes.' or r.seat_id is null then
    raise exception 'the sentence or the seat is missing';
  end if;
end $$;

\echo '--- a seat cannot allow a word ---'
reset role;
select set_config('smoke.alert', (select id::text from host_alerts where payload->>'type' = 'REPORTED_RECIPE'
  and round_id = :'round_id'::uuid), false);
set role authenticated;
select _as('00000000-0000-0000-0000-0000000004a3');
do $$ begin
  begin
    perform allow_recipe_word(current_setting('smoke.alert')::uuid);
    raise exception 'a seat allowed a word';
  exception when others then
    if sqlerrm not like 'only the host%' then raise; end if;
  end;
end $$;

\echo '--- "It is fine": the word is allowed for this dinner and the alert closes ---'
select _as('00000000-0000-0000-0000-0000000004a1');
select allow_recipe_word((select alert_id from get_host_alerts_detailed(:'round_id'::uuid) where alert_type = 'REPORTED_RECIPE'));
select get_round_allowed_words(:'round_id'::uuid) as allowed;
do $$ begin
  if get_round_allowed_words((select id from rounds where name = 'Allowed Dinner')) <> array['rapes'] then
    raise exception 'the word was not stored, lowercased';
  end if;
  if exists (select 1 from get_host_alerts_detailed((select id from rounds where name = 'Allowed Dinner'))
             where alert_type = 'REPORTED_RECIPE') then
    raise exception 'the alert is still open';
  end if;
end $$;

\echo '--- a seat reads the list; the same word reported again opens nothing ---'
select _as('00000000-0000-0000-0000-0000000004a2');
select get_round_allowed_words(:'round_id'::uuid) as allowed_for_bob;
select report_my_recipe_word(:'round_id'::uuid, 'rapes', 'Prendre deux rapes.');
reset role;
do $$ begin
  if (select count(*) from host_alerts where payload->>'type' = 'REPORTED_RECIPE' and resolved_at is null
      and round_id = (select id from rounds where name = 'Allowed Dinner')) <> 0 then
    raise exception 'an allowed word was reported again';
  end if;
end $$;
set role authenticated;

\echo '--- the fridge: Carol opens it, Bob writes, Carol sees one new line ---'
select _as('00000000-0000-0000-0000-0000000004a3');
select mark_board_read(:'round_id'::uuid);
reset role;
-- board_seen_at is now(); the transaction clock is frozen, so step it back.
update round_members set board_seen_at = now() - interval '1 minute'
where profile_id = '00000000-0000-0000-0000-0000000004a3';
set role authenticated;
select _as('00000000-0000-0000-0000-0000000004a2');
select post_to_board(:'round_id'::uuid,
  (select id from message_templates where template_key = 'BOARD_NONE_01' and locale = 'fr'), null, null);
select message_id is not null as has_line, is_mine, is_new from get_board(:'round_id'::uuid);
do $$ begin
  if exists (select 1 from get_board((select id from rounds where name = 'Allowed Dinner')) where is_new) then
    raise exception 'Bob''s own line is new to Bob';
  end if;
end $$;
select _as('00000000-0000-0000-0000-0000000004a3');
select is_mine, is_new from get_board(:'round_id'::uuid);
do $$ begin
  if (select count(*) from get_board((select id from rounds where name = 'Allowed Dinner')) where is_new) <> 1 then
    raise exception 'Carol does not see Bob''s line as new';
  end if;
end $$;

rollback;
\echo 'allowed words smoke test: OK (rolled back)'
