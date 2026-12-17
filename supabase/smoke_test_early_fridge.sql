-- The fridge opens at the door, unsigned (0123). Against a local stack:
--   docker exec -i supabase_db_covertcook psql -U postgres -d postgres < supabase/smoke_test_early_fridge.sql
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000005a1', 'alice10@test.local'),
  ('00000000-0000-0000-0000-0000000005a2', 'bob10@test.local'),
  ('00000000-0000-0000-0000-0000000005a3', 'carol10@test.local');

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

select _as('00000000-0000-0000-0000-0000000005a1'); select complete_signup('Alice10', 'it', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000005a2'); select complete_signup('Bob10', 'en', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000005a3'); select complete_signup('Carol10', 'fr', true, '[]'::jsonb);

select _as('00000000-0000-0000-0000-0000000005a1');
select create_round('Smoke 10', 'CODE', 'ANONYMOUS', 'FREE', null, null, 'Europe/Paris', null, false, false) as round_id \gset
select advance_phase(:'round_id'::uuid, 'OPEN');
select set_free_messages(:'round_id'::uuid, true);
select join_code from rounds where id = :'round_id'::uuid \gset

\echo '--- Bob sits down and writes at once, before any roulette ---'
select _as('00000000-0000-0000-0000-0000000005a2'); select join_round(:'join_code');
select post_free_to_board(:'round_id'::uuid, 'early line');

\echo '--- he sees his own pseudonym on it; Alice sees a line nobody signed ---'
do $$
declare v_round uuid := (select id from rounds where name = 'Smoke 10'); m record;
begin
  select * into m from get_board(v_round);
  if m.author_name is null or not m.is_mine then raise exception 'own line lost its name'; end if;
  perform _as('00000000-0000-0000-0000-0000000005a1');
  select * into m from get_board(v_round);
  if m.body <> 'early line' then raise exception 'the line is missing'; end if;
  if m.author_name is not null or m.author_member_id is not null then raise exception 'a covered line is signed'; end if;
  if get_board_unread(v_round) <> 1 then raise exception 'no badge'; end if;
end $$;

\echo '--- once the roster is uncovered: the old line stays unsigned, a new one is signed ---'
select _as('00000000-0000-0000-0000-0000000005a3'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000005a1'); select advance_phase(:'round_id'::uuid, 'LOCKED');
select _as('00000000-0000-0000-0000-0000000005a2'); select post_free_to_board(:'round_id'::uuid, 'late line');
do $$
declare v_round uuid := (select id from rounds where name = 'Smoke 10');
begin
  perform _as('00000000-0000-0000-0000-0000000005a1');
  if exists (select 1 from get_board(v_round) where body = 'early line' and (author_name is not null or author_member_id is not null))
    then raise exception 'the reveal of the roster signed an early line'; end if;
  if not exists (select 1 from get_board(v_round) where body = 'late line' and author_name is not null and author_member_id is not null)
    then raise exception 'a line after the lock is not signed'; end if;
end $$;

\echo '--- the column is not readable ---'
select _refused('select covered from round_messages', 'permission denied%');

rollback;
\echo 'early fridge smoke test: OK (rolled back)'
