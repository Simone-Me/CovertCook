-- ---------------------------------------------------------------------------
-- THE EXECUTIVE CHEF SPEAKS BRIEFLY, AND WHENEVER THEY LIKE.
--
-- Three things were wrong with the host's voice in the fridge (0080):
--
--   1. The notices were paragraphs. A fridge door holds a line.
--   2. They began "The Executive Chef:", and the bubble already says so (the
--      client prints board.fromExecutiveChef above every from_host row).
--   3. "A chef has no recipe" posted the notice written for "a chef cannot
--      cook it" — the table was told to adapt a recipe nobody had sent.
--
-- And the host could only speak in answer to an alert. Running a dinner means
-- saying ordinary things to everybody: bring a box for the leftovers, there is
-- a hot plate for the dishes. So:
--
--   * the two notices are rewritten short, in all four languages;
--   * a notice for a missing recipe, and a few practical ones, are added;
--   * post_host_notice accepts any host-only phrase instead of a fixed list;
--   * post_host_free_notice lets the host type a line, signed as the
--     Executive Chef, whether or not free text is on for the table. The role
--     is public, so its words out nobody; the seats stay canned as before.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. Shorter, without the signature the bubble already prints.
--    Rewritten in place so notices already posted read the new way too.
-- ---------------------------------------------------------------------------

update message_templates t set body = v.body
from (values
  ('HOST_RECIPE_REVIEW', 'en', 'A recipe is causing trouble. Every recipe can be adapted: talk it over in your thread.'),
  ('HOST_RECIPE_REVIEW', 'fr', 'Une recette pose problème. Toute recette peut s''adapter : parlez-en dans votre fil.'),
  ('HOST_RECIPE_REVIEW', 'it', 'Una ricetta crea difficoltà. Ogni ricetta si può adattare: parlatene nel vostro thread.'),
  ('HOST_RECIPE_REVIEW', 'es', 'Una receta está dando problemas. Toda receta se puede adaptar: habladlo en vuestro hilo.'),
  ('HOST_ALLERGEN_CARE', 'en', 'There is an allergy at this table. Say clearly what is in your dish.'),
  ('HOST_ALLERGEN_CARE', 'fr', 'Il y a une allergie à cette table. Dites clairement ce qu''il y a dans votre plat.'),
  ('HOST_ALLERGEN_CARE', 'it', 'C''è un''allergia a questo tavolo. Dite chiaramente cosa c''è nel vostro piatto.'),
  ('HOST_ALLERGEN_CARE', 'es', 'Hay una alergia en esta mesa. Decid claramente qué lleva vuestro plato.')
) as v(template_key, locale, body)
where t.template_key = v.template_key and t.locale = v.locale;

-- ---------------------------------------------------------------------------
-- 2. New notices. Host-only BOARD openers with no blank, like the first two.
-- ---------------------------------------------------------------------------

insert into message_templates
  (category, locale, body, slot_type, active, day_of, template_key, host_only, board_role, slot_source)
select 'BOARD'::message_category, v.locale, v.body, 'NONE'::message_slot_type, true, false,
       v.template_key, true, 'OPEN', null
from (values
  ('HOST_MISSING_RECIPE', 'en', 'Someone has not sent their recipe yet. Please do!'),
  ('HOST_MISSING_RECIPE', 'fr', 'Quelqu''un n''a pas encore envoyé sa recette. Faites-le, s''il vous plaît !'),
  ('HOST_MISSING_RECIPE', 'it', 'Qualcuno non ha ancora inviato la sua ricetta. Fatelo, per favore!'),
  ('HOST_MISSING_RECIPE', 'es', 'Alguien todavía no ha enviado su receta. ¡Hacedlo, por favor!'),
  ('HOST_LEFTOVER_BOX', 'en', 'Remember to bring a container for the leftovers.'),
  ('HOST_LEFTOVER_BOX', 'fr', 'Pensez à apporter une boîte pour les restes.'),
  ('HOST_LEFTOVER_BOX', 'it', 'Ricordatevi di portare un contenitore per gli avanzi.'),
  ('HOST_LEFTOVER_BOX', 'es', 'Acordaos de traer un táper para las sobras.'),
  ('HOST_PLATE_WARMER', 'en', 'I have a way to keep the dishes warm here.'),
  ('HOST_PLATE_WARMER', 'fr', 'J''ai de quoi garder les plats au chaud ici.'),
  ('HOST_PLATE_WARMER', 'it', 'Qui ho un modo per tenere caldi i piatti.'),
  ('HOST_PLATE_WARMER', 'es', 'Aquí tengo cómo mantener calientes los platos.'),
  ('HOST_DISH_READY', 'en', 'Bring your dish ready to serve.'),
  ('HOST_DISH_READY', 'fr', 'Apportez votre plat prêt à servir.'),
  ('HOST_DISH_READY', 'it', 'Portate il vostro piatto già pronto da servire.'),
  ('HOST_DISH_READY', 'es', 'Traed vuestro plato listo para servir.'),
  ('HOST_ON_TIME', 'en', 'Please be on time: dinner starts at the agreed hour.'),
  ('HOST_ON_TIME', 'fr', 'Soyez à l''heure : le dîner commence à l''heure prévue.'),
  ('HOST_ON_TIME', 'it', 'Siate puntuali: la cena inizia all''ora stabilita.'),
  ('HOST_ON_TIME', 'es', 'Sed puntuales: la cena empieza a la hora acordada.')
) as v(template_key, locale, body)
where not exists (
  select 1 from message_templates x where x.template_key = v.template_key and x.locale = v.locale
);

-- ---------------------------------------------------------------------------
-- 3. Saying a ready-made notice. Any host-only phrase, by key: still never by
--    id, so a client cannot post a seat's phrase signed as the host.
-- ---------------------------------------------------------------------------

create or replace function post_host_notice(p_round_id uuid, p_key text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_template_id uuid;
begin
  if not is_round_host(p_round_id, v_uid) then
    raise exception 'only the host can post a notice';
  end if;

  select id into v_template_id from message_templates
  where template_key = p_key and host_only and active and category = 'BOARD'
  order by locale
  limit 1;

  if v_template_id is null then
    raise exception 'NO_SUCH_NOTICE';
  end if;

  if exists (
    select 1 from round_messages rm
    join message_templates t on t.id = rm.template_id
    where rm.round_id = p_round_id and rm.from_host
      and t.template_key = p_key
      and rm.created_at > now() - interval '1 hour'
  ) then
    raise exception 'NOTICE_ALREADY_POSTED';
  end if;

  insert into round_messages (round_id, author_member_id, template_id, from_host)
  values (p_round_id, null, v_template_id, true);

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'HOST_NOTICE_POSTED', jsonb_build_object('key', p_key));
end;
$$;

grant execute on function post_host_notice(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. A typed notice. Same limits as a typed line from a seat (0112): 280
--    characters, ten in half an hour. Not tied to rounds.free_messages — that
--    switch protects the seats' anonymity, and the host has none to protect
--    here. The vulgarity check is the client's, as for every free line.
-- ---------------------------------------------------------------------------

create or replace function post_host_free_notice(p_round_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_status round_status;
  v_recent int;
begin
  if not is_round_host(p_round_id, v_uid) then
    raise exception 'only the host can post a notice';
  end if;

  select status into v_status from rounds where id = p_round_id;
  if v_status in ('ARCHIVED', 'CANCELLED') then
    raise exception 'ROUND_FROZEN';
  end if;

  if v_body = '' then raise exception 'EMPTY_MESSAGE'; end if;
  if char_length(v_body) > 280 then raise exception 'MESSAGE_TOO_LONG'; end if;

  select count(*) into v_recent from round_messages
  where round_id = p_round_id and from_host
    and created_at > now() - interval '30 minutes';
  if v_recent >= 10 then
    raise exception 'RATE_LIMIT';
  end if;

  insert into round_messages (round_id, author_member_id, free_body, from_host)
  values (p_round_id, null, v_body, true);

  insert into audit_log (round_id, actor_id, action, payload)
  values (p_round_id, v_uid, 'HOST_FREE_NOTICE_POSTED', jsonb_build_object('body', v_body));
end;
$$;

revoke all on function post_host_free_notice(uuid, text) from public, anon;
grant execute on function post_host_free_notice(uuid, text) to authenticated;
