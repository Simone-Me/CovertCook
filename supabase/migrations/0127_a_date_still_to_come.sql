-- ---------------------------------------------------------------------------
-- A DINNER IS NOT SET FOR A DAY THAT HAS GONE.
--
-- The calendar counted every day anybody had marked, so once the first ones
-- passed, the "best moment" could be last Tuesday and the host could confirm
-- it. The client now counts only what is still to come; this is the same rule
-- where it cannot be skipped. 0113's body, plus that check.
-- ---------------------------------------------------------------------------

create or replace function confirm_dinner_date(
  p_round_id uuid,
  p_day date,
  p_part smallint,
  p_time time default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_round rounds;
  v_time time;
begin
  if not is_round_host(p_round_id, v_uid) then
    raise exception 'only the host can confirm the date';
  end if;

  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'round not found'; end if;
  if not v_round.date_poll then raise exception 'DATE_POLL_OFF'; end if;
  if v_round.status not in ('DRAFT', 'OPEN', 'LOCKED') then raise exception 'DATE_POLL_TOO_LATE'; end if;

  if p_day is null then
    update rounds set date_chosen_day = null, date_chosen_part = null where id = p_round_id;
    insert into audit_log (round_id, actor_id, action, payload)
    values (p_round_id, v_uid, 'DATE_REOPENED', '{}'::jsonb);
    return;
  end if;

  if p_part not in (1, 2, 4, 7) then raise exception 'BAD_PARTS'; end if;
  -- Today by the dinner's own clock, not the server's.
  if p_day < (now() at time zone coalesce(nullif(v_round.timezone, ''), 'UTC'))::date then
    raise exception 'DATE_IN_PAST';
  end if;

  v_time := coalesce(
    p_time,
    case p_part when 1 then time '11:00' when 2 then time '16:00' else time '20:00' end
  );

  update rounds
     set date_chosen_day = p_day,
         date_chosen_part = p_part,
         dinner_at = (p_day + v_time) at time zone coalesce(nullif(v_round.timezone, ''), 'UTC')
   where id = p_round_id;

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'DATE_CONFIRMED',
          jsonb_build_object('day', p_day, 'part', p_part, 'time', v_time));
end;
$$;

grant execute on function confirm_dinner_date(uuid, date, smallint, time) to authenticated;
