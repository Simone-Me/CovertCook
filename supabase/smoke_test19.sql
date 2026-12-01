-- Smoke test 19: free words on the fridge (0112), a date the table agrees on
-- (0113), and a menu cooked together (0114).
-- Run after `npx supabase db reset`; self-contained. Every "expect" line says
-- what a correct database prints.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000001901', 'ana@test.local'),
  ('00000000-0000-0000-0000-000000001902', 'ben@test.local'),
  ('00000000-0000-0000-0000-000000001903', 'cat@test.local');

create or replace function _as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, false);
$$;

create or replace function _refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'NO REFUSAL — this should not have been accepted';
exception when others then
  return sqlerrm;
end;
$$;

set role authenticated;
select _as('00000000-0000-0000-0000-000000001901');
select complete_signup('Ana', 'en', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-000000001902');
select complete_signup('Ben', 'en', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-000000001903');
select complete_signup('Cat', 'en', true, '[]'::jsonb);

-- ---------------------------------------------------------------------------
-- A dinner with three seats, Ana hosting.
-- ---------------------------------------------------------------------------
select _as('00000000-0000-0000-0000-000000001901');
select create_round('Test 19', 'CODE', 'ANONYMOUS', 'FREE', null, null,
                    'Europe/Paris', null, false, false, 'LIVE') as r \gset
select advance_phase(:'r'::uuid, 'OPEN');
select join_code from rounds where id = :'r'::uuid \gset
select _as('00000000-0000-0000-0000-000000001902');
select join_round(:'join_code');
select _as('00000000-0000-0000-0000-000000001903');
select join_round(:'join_code');

-- ---------------------------------------------------------------------------
-- 1. Free text on the fridge.
-- ---------------------------------------------------------------------------
\echo '--- free text while it is off (expect FREE_TEXT_OFF)'
select _refusal(format('select post_free_to_board(%L::uuid, %L)', :'r', 'hello'));

\echo '--- only the host can switch it on (expect only the host...)'
select _refusal(format('select set_free_messages(%L::uuid, true)', :'r'));

select _as('00000000-0000-0000-0000-000000001901');
select set_free_messages(:'r'::uuid, true);

select _as('00000000-0000-0000-0000-000000001903');
select post_free_to_board(:'r'::uuid, '  who brings the ice?  ');
\echo '--- the line is on the board, trimmed (expect "who brings the ice?")'
select body from get_board(:'r'::uuid) where parent_id is null;

select message_id as m from get_board(:'r'::uuid) limit 1 \gset
select _as('00000000-0000-0000-0000-000000001902');
select post_free_to_board(:'r'::uuid, 'me!', :'m'::uuid);
\echo '--- a free answer hangs under it (expect 1)'
select count(*) from get_board(:'r'::uuid) where parent_id = :'m'::uuid;

\echo '--- 281 characters (expect MESSAGE_TOO_LONG)'
select _refusal(format('select post_free_to_board(%L::uuid, %L)', :'r', repeat('x', 281)));

\echo '--- reporting a typed line works (expect no error, then t)'
select report_board_message(:'m'::uuid);
reset role;
select reported from round_messages where id = :'m'::uuid;
set role authenticated;

\echo '--- a seat cannot delete (expect only the host can delete a message)'
select _refusal(format('select host_delete_board_message(%L::uuid)', :'m'));

select _as('00000000-0000-0000-0000-000000001901');
select host_delete_board_message(:'m'::uuid);
\echo '--- the host deletes it, answers included (expect 0)'
select count(*) from get_board(:'r'::uuid);

-- ---------------------------------------------------------------------------
-- 2. The date the table agrees on.
-- ---------------------------------------------------------------------------
select set_date_poll(:'r'::uuid, true, null);

select _as('00000000-0000-0000-0000-000000001902');
select set_my_availability(:'r'::uuid, current_date + 10, 7::smallint);
select set_my_availability(:'r'::uuid, current_date + 11, 4::smallint);
select _as('00000000-0000-0000-0000-000000001903');
select set_my_availability(:'r'::uuid, current_date + 10, 4::smallint);
select set_my_availability(:'r'::uuid, current_date + 12, 1::smallint);
select set_my_availability(:'r'::uuid, current_date + 12, 0::smallint);

\echo '--- answers as read back (expect 3 rows: ben 10 7, cat 10 4, ben 11 4)'
select display_name, day - current_date as in_days, parts from get_date_poll(:'r'::uuid) order by day, display_name;

select _as('00000000-0000-0000-0000-000000001901');
select advance_phase(:'r'::uuid, 'LOCKED');
\echo '--- no roulette before the date (expect DATE_NOT_CHOSEN)'
select generate_assignment(:'r'::uuid);
select _refusal(format('select advance_phase(%L::uuid, %L)', :'r', 'ASSIGNED'));

select confirm_dinner_date(:'r'::uuid, current_date + 10, 4::smallint, null);
\echo '--- the dinner is at 20:00 Paris on that day (expect t)'
select (dinner_at at time zone 'Europe/Paris') = (current_date + 10) + time '20:00'
from rounds where id = :'r'::uuid;

select _as('00000000-0000-0000-0000-000000001902');
\echo '--- the poll no longer takes answers (expect DATE_ALREADY_CHOSEN)'
select _refusal(format('select set_my_availability(%L::uuid, current_date + 13, 7::smallint)', :'r'));

select _as('00000000-0000-0000-0000-000000001901');
\echo '--- the roulette can now run (expect no error)'
select advance_phase(:'r'::uuid, 'ASSIGNED');

-- ---------------------------------------------------------------------------
-- 3. A menu cooked together.
-- ---------------------------------------------------------------------------
select create_round('Shared 19', 'CODE', 'OPEN', 'FREE', null, null,
                    'Europe/Paris', null, false, false, 'LIVE') as s \gset
select set_dinner_kind(:'s'::uuid, 'SHARED_MENU');
\echo '--- voting is off for a shared menu (expect DISABLED)'
select voting_mode from rounds where id = :'s'::uuid;

select advance_phase(:'s'::uuid, 'OPEN');
select join_code as scode from rounds where id = :'s'::uuid \gset
select _as('00000000-0000-0000-0000-000000001902');
select join_round(:'scode');

select add_menu_proposal(:'s'::uuid, 'Risotto', 'with saffron', array['rice', 'saffron', ' ', 'parmesan']) as p \gset
\echo '--- blank ingredients are skipped (expect 3)'
select jsonb_array_length(get_shared_menu(:'s'::uuid)->'proposals'->0->'ingredients');

select toggle_menu_vote(:'p'::uuid);
\echo '--- nothing to bring before the menu is set (expect MENU_NOT_SET)'
select _refusal(format('select add_menu_extra(%L::uuid, %L)', :'s', 'bread'));
\echo '--- one vote (expect 1)'
select (get_shared_menu(:'s'::uuid)->'proposals'->0->>'votes')::int;

select i->>'id' as ing from jsonb_array_elements(get_shared_menu(:'s'::uuid)->'proposals'->0->'ingredients') i where i->>'name' = 'rice' \gset
\echo '--- an ingredient of a recipe not on the menu (expect NOT_ON_THE_MENU)'
select _refusal(format('select claim_menu_ingredient(%L::uuid, true)', :'ing'));

\echo '--- only the host chooses (expect only the host can choose the menu)'
select _refusal(format('select set_menu_chosen(%L::uuid, true)', :'p'));

select _as('00000000-0000-0000-0000-000000001901');
select set_menu_chosen(:'p'::uuid, true);
select claim_menu_ingredient(:'ing'::uuid, true, 'carnaroli, 400 g');
\echo '--- the claim carries its note (expect carnaroli, 400 g)'
select i->>'note' from jsonb_array_elements(get_shared_menu(:'s'::uuid)->'proposals'->0->'ingredients') i where i->>'name' = 'rice';
select add_menu_ingredient(:'p'::uuid, 'lemon');
\echo '--- an addition by somebody other than the author is kept apart and last (expect lemon|ana)'
select i->>'name', i->>'added_by' from jsonb_array_elements(get_shared_menu(:'s'::uuid)->'proposals'->0->'ingredients') i where i->>'added_by' is not null;
select _as('00000000-0000-0000-0000-000000001902');
\echo '--- somebody else''s ingredient (expect ALREADY_CLAIMED)'
select _refusal(format('select claim_menu_ingredient(%L::uuid, true)', :'ing'));
\echo '--- no more proposals once the menu is set (expect MENU_ALREADY_SET)'
select _refusal(format('select add_menu_proposal(%L::uuid, %L, null, null)', :'s', 'Soup'));
select add_menu_extra(:'s'::uuid, 'two bottles of wine');
\echo '--- the extra is on the sheet with its name (expect ben — names are stored lower-case, 0097)'
select get_shared_menu(:'s'::uuid)->'extras'->0->>'who';

select _as('00000000-0000-0000-0000-000000001901');
select advance_phase(:'s'::uuid, 'LOCKED');
\echo '--- no roulette in a shared menu (expect SHARED_MENU_HAS_NO_ROULETTE)'
select _refusal(format('select advance_phase(%L::uuid, %L)', :'s', 'ASSIGNED'));
\echo '--- two seats are enough, and LOCKED steps straight to DINNER (expect DINNER)'
select advance_phase(:'s'::uuid, 'DINNER');
select status from rounds where id = :'s'::uuid;
\echo '--- with no vote, DINNER steps straight to RESULTS (expect RESULTS)'
select advance_phase(:'s'::uuid, 'RESULTS');
select status from rounds where id = :'s'::uuid;
