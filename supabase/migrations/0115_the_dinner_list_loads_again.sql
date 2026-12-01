-- ---------------------------------------------------------------------------
-- THE DINNER LIST, BACK.
--
-- 0113 gave date_availability the primary key (round_id, member_id, day). Both
-- columns are foreign keys, and PostgREST reads a table whose key contains two
-- of them as a junction: round_members and rounds suddenly had a second,
-- many-to-many relationship. The app's one embedded read —
-- round_members?select=…,rounds(…), the list of your dinners — became
-- ambiguous and came back 300 (PGRST201) for everybody.
--
-- Fixed here rather than only in the query, so an installed app still running
-- the old bundle works again too. The key becomes a plain id; "one answer per
-- seat per day" stays, as a unique constraint (set_my_availability's ON
-- CONFLICT uses it).
--
-- THE RULE FOR LATER: no table whose primary key holds foreign keys to both
-- rounds and round_members.
-- ---------------------------------------------------------------------------

alter table date_availability drop constraint if exists date_availability_pkey;
alter table date_availability add column if not exists id uuid not null default gen_random_uuid();
alter table date_availability add primary key (id);
alter table date_availability drop constraint if exists date_availability_one_per_day;
alter table date_availability add constraint date_availability_one_per_day unique (round_id, member_id, day);

notify pgrst, 'reload schema';
