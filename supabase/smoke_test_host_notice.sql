-- The Executive Chef speaks briefly (0119). Run against a local stack with
-- migrations applied:
--   docker exec -i supabase_db_covertcook psql -U postgres -d postgres < supabase/smoke_test_host_notice.sql
-- Alice hosts with free text OFF; Bob and Carol sit at the table.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000003a1', 'alice4@test.local'),
  ('00000000-0000-0000-0000-0000000003a2', 'bob4@test.local'),
  ('00000000-0000-0000-0000-0000000003a3', 'carol4@test.local');

create or replace function _as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, false);
$$;

set role authenticated;

select _as('00000000-0000-0000-0000-0000000003a1'); select complete_signup('Alice4', 'it', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000003a2'); select complete_signup('Bob4', 'en', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000003a3'); select complete_signup('Carol4', 'fr', true, '[]'::jsonb);

select _as('00000000-0000-0000-0000-0000000003a1');
select create_round('Notice Dinner', 'CODE', 'ANONYMOUS', 'FREE', null, null, 'Europe/Paris', null, false, false) as round_id \gset
select advance_phase(:'round_id'::uuid, 'OPEN');
select join_code from rounds where id = :'round_id'::uuid \gset

select _as('00000000-0000-0000-0000-0000000003a2'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000003a3'); select join_round(:'join_code');

\echo '--- every host notice exists in all four languages (expect 7 rows, 4 each) ---'
select template_key, count(*) from message_templates
where host_only and category = 'BOARD' group by template_key order by 1;
do $$ begin
  if exists (
    select 1 from message_templates where host_only and category = 'BOARD'
    group by template_key having count(*) <> 4
  ) then raise exception 'a host notice is missing a language'; end if;
  if exists (select 1 from message_templates where host_only and body ilike '%Executive Chef%') then
    raise exception 'a host notice still signs itself';
  end if;
end $$;

\echo '--- the host posts a ready-made notice, and a second time is refused ---'
select _as('00000000-0000-0000-0000-0000000003a1');
select post_host_notice(:'round_id'::uuid, 'HOST_LEFTOVER_BOX');
do $$ begin
  begin
    perform post_host_notice((select id from rounds where name = 'Notice Dinner'), 'HOST_LEFTOVER_BOX');
    raise exception 'posted the same notice twice';
  exception when others then
    if sqlerrm <> 'NOTICE_ALREADY_POSTED' then raise; end if;
  end;
end $$;

\echo '--- a seat phrase cannot be posted as the host (expect NO_SUCH_NOTICE) ---'
do $$ begin
  begin
    perform post_host_notice((select id from rounds where name = 'Notice Dinner'), 'BOARD_NONE_01');
    raise exception 'a seat phrase went up as the host';
  exception when others then
    if sqlerrm <> 'NO_SUCH_NOTICE' then raise; end if;
  end;
end $$;

\echo '--- the host types a line though free text is off for the seats ---'
select post_host_free_notice(:'round_id'::uuid, '  Ho uno scaldavivande per tutti  ');
do $$ begin
  begin
    perform post_host_free_notice((select id from rounds where name = 'Notice Dinner'), '   ');
    raise exception 'posted an empty notice';
  exception when others then
    if sqlerrm <> 'EMPTY_MESSAGE' then raise; end if;
  end;
end $$;

\echo '--- a seat cannot speak as the Executive Chef ---'
select _as('00000000-0000-0000-0000-0000000003a2');
do $$ begin
  begin
    perform post_host_free_notice((select id from rounds where name = 'Notice Dinner'), 'I am the boss');
    raise exception 'a seat posted as the host';
  exception when others then
    if sqlerrm not like 'only the host%' then raise; end if;
  end;
  begin
    perform post_host_notice((select id from rounds where name = 'Notice Dinner'), 'HOST_ON_TIME');
    raise exception 'a seat posted a host notice';
  exception when others then
    if sqlerrm not like 'only the host%' then raise; end if;
  end;
end $$;

\echo '--- Bob reads both, in English, signed by nobody (expect 2 rows, from_host, no author) ---'
select body, from_host, author_name is null as unsigned from get_board(:'round_id'::uuid);
do $$ begin
  if (select count(*) from get_board((select id from rounds where name = 'Notice Dinner'))
      where from_host and author_name is null) <> 2 then
    raise exception 'Bob does not see both notices';
  end if;
  if not exists (select 1 from get_board((select id from rounds where name = 'Notice Dinner'))
                 where body = 'Remember to bring a container for the leftovers.') then
    raise exception 'the ready-made notice is not in the reader''s language';
  end if;
  if not exists (select 1 from get_board((select id from rounds where name = 'Notice Dinner'))
                 where body = 'Ho uno scaldavivande per tutti') then
    raise exception 'the typed notice was not trimmed or is missing';
  end if;
end $$;

\echo '--- and the badge counts them ---'
select get_board_unread(:'round_id'::uuid) as unread_for_bob;

rollback;
\echo 'host notice smoke test: OK (rolled back)'
