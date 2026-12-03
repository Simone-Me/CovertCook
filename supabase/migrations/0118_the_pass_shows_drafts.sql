-- ---------------------------------------------------------------------------
-- The pass says how many recipes are being written, not only how many are sent.
--
-- A draft with nothing sent yet counts as "being written". The pass draws those
-- in yellow beside the sent ones in red. It is a count, never who: the seats
-- stay hidden until the reveal. A guest's draft is not counted, because their
-- dish joins the total only once it is sent (0117).
-- ---------------------------------------------------------------------------

-- Dropped rather than replaced: it gains an OUT column.
drop function if exists get_round_progress(uuid);

create function get_round_progress(p_round_id uuid)
returns table (
  total_players int,
  briefs_submitted int,
  briefs_drafting int,
  briefs_due_at timestamptz,
  missing_sender_display_names text[]
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round rounds;
begin
  select * into v_round from rounds where id = p_round_id;
  if not found then raise exception 'round not found'; end if;

  if not (is_round_host(p_round_id, v_uid) or is_round_member(p_round_id, v_uid)) then
    raise exception 'not a member of this round';
  end if;

  return query
    select
      (select count(*)::int from round_members
        where round_id = p_round_id and status = 'ACTIVE' and approved and not is_guest)
      + (select count(*)::int from pairings p
          where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version and p.is_self
            and exists (select 1 from briefs b where b.pairing_id = p.id and b.status = 'SUBMITTED')),
      (select count(*)::int from briefs b join pairings p on p.id = b.pairing_id
        where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version and b.status = 'SUBMITTED'),
      (select count(*)::int from pairings p
        where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version
          -- A guest's draft is not counted: their dish joins the total once sent.
          and not p.is_self
          and exists (select 1 from briefs b where b.pairing_id = p.id and b.status = 'DRAFT')
          and not exists (select 1 from briefs b where b.pairing_id = p.id and b.status <> 'DRAFT')),
      v_round.briefs_due_at,
      case when v_round.anonymity = 'OPEN' then (
        select array_agg(pr.display_name) from pairings p
        join round_members sm on sm.id = p.sender_id
        join profiles pr on pr.id = sm.profile_id
        left join briefs b on b.pairing_id = p.id and b.status = 'SUBMITTED'
        where p.round_id = p_round_id and p.assignment_version = v_round.assignment_version
          and b.id is null and not p.is_self
      ) else null end;
end;
$$;

grant execute on function get_round_progress(uuid) to authenticated;
