-- ---------------------------------------------------------------------------
-- THE FRIDGE OPENS AT THE DOOR.
--
-- The fridge was shut until the roulette. It now opens as soon as somebody has
-- a seat: the weeks before a dinner are when a table has most to say.
--
-- What that would have given away: while sign-ups are open the roster is
-- covered (0032), because with two people in the room a pseudonym is a name.
-- A line signed "Chef Saffron" at that moment undoes it — and so does the same
-- line read later, once the roster is uncovered, by whoever remembers who was
-- in the room. So a line written while the roster is covered stays unsigned
-- for good: no pseudonym, and no seat id to look one up with. Names appear on
-- it only where this reader may see real names anyway (names_are_open).
--
-- Set by a trigger rather than in each posting function, so that no way of
-- writing on the fridge can forget it.
-- ---------------------------------------------------------------------------

alter table round_messages add column if not exists covered boolean not null default false;
comment on column round_messages.covered is
  'Written while the roster was covered (0123): never signed before the reveal.';

create or replace function cover_early_board_lines()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.covered := not new.from_host and exists (
    select 1 from rounds r
    where r.id = new.round_id and r.status in ('DRAFT', 'OPEN') and r.anonymity <> 'OPEN'
  );
  return new;
end;
$$;

revoke all on function cover_early_board_lines() from public, anon, authenticated;

drop trigger if exists round_messages_cover_early on round_messages;
create trigger round_messages_cover_early
  before insert on round_messages
  for each row execute function cover_early_board_lines();

-- A shared menu could already talk this early; its lines get the same cover.
update round_messages rm set covered = true
from rounds r
where r.id = rm.round_id and not rm.from_host
  and r.status in ('DRAFT', 'OPEN') and r.anonymity <> 'OPEN';

-- ---------------------------------------------------------------------------
-- 0121's get_board, with the two fields that could sign a covered line.
-- ---------------------------------------------------------------------------

create or replace function get_board(p_round_id uuid)
returns table (
  message_id uuid,
  parent_id uuid,
  body text,
  author_name text,
  is_mine boolean,
  reported boolean,
  author_member_id uuid,
  from_host boolean,
  is_new boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_member_id uuid;
  v_seen timestamptz;
  v_locale text := my_locale();
  v_open boolean;
begin
  if not (is_round_host(p_round_id, v_uid) or is_round_member(p_round_id, v_uid)) then
    raise exception 'not a member of this round';
  end if;

  select id, board_seen_at into v_member_id, v_seen from round_members
  where round_id = p_round_id and profile_id = v_uid and status = 'ACTIVE';

  v_open := names_are_open(p_round_id, v_uid);

  return query
  select rm.id,
         rm.parent_message_id,
         case
           when rm.free_body is not null then rm.free_body
           when rm.slot_value is null then phrase_in(rm.template_id, v_locale)
           else regexp_replace(phrase_in(rm.template_id, v_locale), '\{[^}]+\}', rm.slot_value)
         end,
         case
           when v_open then ap.display_name
           when rm.covered and rm.author_member_id is distinct from v_member_id then null
           else am.secret_name
         end,
         coalesce(rm.author_member_id = v_member_id, false), rm.reported,
         case
           when rm.covered and not v_open and rm.author_member_id is distinct from v_member_id then null
           else am.id
         end,
         rm.from_host,
         v_member_id is not null
           and rm.author_member_id is distinct from v_member_id
           and (v_seen is null or rm.created_at > v_seen)
  from round_messages rm
  left join round_members am on am.id = rm.author_member_id
  left join profiles ap on ap.id = am.profile_id
  where rm.round_id = p_round_id
    and (rm.from_host or rm.created_at > now() - interval '48 hours')
    and (not rm.reported or rm.author_member_id = v_member_id)
    and not exists (
      select 1 from blocked_users b
      where b.profile_id = v_uid and b.blocked_profile_id = am.profile_id
    )
  order by
    coalesce((select o.created_at from round_messages o where o.id = rm.parent_message_id), rm.created_at),
    rm.parent_message_id nulls first,
    rm.created_at;
end;
$$;

revoke all on function get_board(uuid) from public, anon;
grant execute on function get_board(uuid) to authenticated;
