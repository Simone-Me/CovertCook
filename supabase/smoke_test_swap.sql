-- One ingredient for another (0122). Run against a local stack:
--   docker exec -i supabase_db_covertcook psql -U postgres -d postgres < supabase/smoke_test_swap.sql
-- Alice hosts; three chefs in three languages. Bob swaps an ingredient for his cook.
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
select _as('00000000-0000-0000-0000-0000000003a1'); select complete_signup('Alice4', 'en', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000003a2'); select complete_signup('Bob4', 'it', true, '[]'::jsonb);
select _as('00000000-0000-0000-0000-0000000003a3'); select complete_signup('Carol4', 'es', true, '[]'::jsonb);

select _as('00000000-0000-0000-0000-0000000003a1');
select create_round('Swap Dinner', 'CODE', 'ANONYMOUS', 'FREE', null, null, 'Europe/Paris', null, false, false) as round_id \gset
select advance_phase(:'round_id'::uuid, 'OPEN');
select join_code from rounds where id = :'round_id'::uuid \gset
select _as('00000000-0000-0000-0000-0000000003a2'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000003a3'); select join_round(:'join_code');
select _as('00000000-0000-0000-0000-0000000003a1');
select advance_phase(:'round_id'::uuid, 'LOCKED');
select generate_assignment(:'round_id'::uuid);
select advance_phase(:'round_id'::uuid, 'ASSIGNED');

reset role;
select set_config('t.order', p.id::text, false), set_config('t.cook', c.profile_id::text, false)
from pairings p join round_members s on s.id = p.sender_id join round_members c on c.id = p.cook_id
where p.round_id = :'round_id'::uuid and s.profile_id = '00000000-0000-0000-0000-0000000003a2';
select set_config('t.swap', id::text, false) from message_templates where template_key = 'REPLY_SWAP_01' and locale = 'it';
select set_config('t.ask', id::text, false) from message_templates where template_key = 'SUBSTITUTION_INGREDIENT_01' and locale = 'it';
set role authenticated;

do $$
declare
  v_order uuid := current_setting('t.order')::uuid;
  v_swap uuid := current_setting('t.swap')::uuid;
  v_ask uuid := current_setting('t.ask')::uuid;
  m record;
  v_msg uuid;
begin
  perform _as('00000000-0000-0000-0000-0000000003a2');

  begin
    perform send_message(v_order, v_swap, 'ing:RICOTTA');
    raise exception 'NOT_REFUSED';
  exception when others then
    if sqlerrm <> 'this template requires a value' then raise; end if;
  end;

  begin
    perform send_message(v_order, v_swap, repeat('a', 61), 'burro');
    raise exception 'NOT_REFUSED';
  exception when others then
    if sqlerrm <> 'VALUE_TOO_LONG' then raise; end if;
  end;

  select message_id into v_msg from send_message(v_order, v_swap, 'ing:RICOTTA', ' mascarpone ');
  -- The call the previous front end makes, three arguments, still works.
  perform send_message(p_pairing_id => v_order, p_template_id => v_ask, p_slot_value => 'burro');

  perform _as(current_setting('t.cook')::uuid);
  select * into m from get_thread(v_order) where message_id = v_msg;
  if m.slot_value <> 'ing:RICOTTA' or m.slot_value_2 <> 'mascarpone' or m.is_mine then
    raise exception 'the cook reads %', m;
  end if;
  if m.body not like '%{ingredient}%{instead_of}%' then raise exception 'body: %', m.body; end if;
  if m.other_party_secret_name is not null or m.other_party_display_name is not null then
    raise exception 'the author is named before the reveal';
  end if;

  begin
    perform send_message(v_order, v_swap, 'ing:RICOTTA', 'mascarpone');
    raise exception 'NOT_REFUSED';
  exception when others then
    if sqlerrm <> 'ONLY_THE_AUTHOR_SWAPS' then raise; end if;
  end;

  perform report_message(v_msg);
  perform _as('00000000-0000-0000-0000-0000000003a1');
  if not exists (
    select 1 from get_host_alerts_detailed((select id from rounds where name = 'Swap Dinner'))
    where phrase like '%ing:RICOTTA%mascarpone%'
  ) then
    raise exception 'the Executive Chef does not see both ingredients';
  end if;
end $$;

rollback;
\echo 'swap smoke test: OK (rolled back)'
