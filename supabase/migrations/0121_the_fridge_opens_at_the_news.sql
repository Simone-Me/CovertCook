-- ---------------------------------------------------------------------------
-- THE FRIDGE OPENS AT THE NEWS.
--
-- The fridge opened at the top, so the newest lines were the ones furthest
-- away. It now opens at the last line, or at a "new messages" rule above the
-- first line the reader has not seen. To draw that rule the client needs to
-- know which lines are new, and it must not get a timestamp to work it out:
-- no time finer than a day on anonymous content (CLAUDE.md). So get_board
-- answers the question itself, one boolean per line.
--
-- New means: written by somebody else (or by the Executive Chef) after this
-- seat last opened the fridge (board_seen_at, 0022). A host without a seat
-- has no such mark, and sees nothing as new.
-- ---------------------------------------------------------------------------

drop function if exists get_board(uuid);

create function get_board(p_round_id uuid)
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
         case when v_open then ap.display_name else am.secret_name end,
         coalesce(rm.author_member_id = v_member_id, false), rm.reported,
         am.id, rm.from_host,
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
