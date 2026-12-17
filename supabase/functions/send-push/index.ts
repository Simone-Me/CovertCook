// Sends one round's worth of push notifications.
//
// WHO MAY CALL IT. The host of the round, and nobody else. The caller's own
// JWT is used to answer that question — `is_round_host` under the user's
// token, so RLS and the function's own rules apply exactly as they would to
// any other call that person makes. Only once that comes back true does this
// switch to the service key, and only to read the audience.
//
// WHY THE AUDIENCE NEVER REACHES A BROWSER. Endpoints and encryption keys are
// enough to push to somebody's phone, or to unsubscribe it. Handing them to
// the host's client — even to save a round trip — would make one player able
// to spoof or silence another's device, so `push_audience_for_round` is
// revoked from both client roles and read here with the service key alone.
//
// WHAT IT SAYS. Composed here rather than passed in by the caller: a client
// that supplies the notification text is a client that can put any words on
// somebody else's lock screen.
//
// Secrets:
//   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY  generated once (npx web-push
//                                         generate-vapid-keys); the public
//                                         half also goes in the frontend as
//                                         VITE_VAPID_PUBLIC_KEY, and the pair
//                                         must never be rotated casually —
//                                         every existing subscription dies
//                                         with it.
//   VAPID_SUBJECT                         mailto: or https: contact, required
//                                         by the push services.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

// The four moments, and nothing else (0048). A notification nobody acts on is
// how an app teaches people to ignore it.
type Kind =
  | 'ASSIGNED'
  | 'BRIEF_RECEIVED'
  | 'VOTING'
  | 'RESULTS'
  // The two at the door (0052). They are addressed by MEMBERSHIP, not by
  // round: join_round hands the client a membership id and nothing else, and
  // approving is about one person.
  | 'JOIN_REQUESTED'
  | 'JOIN_ARRIVED'
  | 'JOIN_APPROVED'
  // Not a moment in a dinner at all: the one push somebody asks for out loud,
  // to find out whether any of the others could ever arrive (0056).
  | 'TEST'
  // The mirror image of the four above (0059). Those exclude the host on
  // purpose — being interrupted by your own button press is noise. This one is
  // the host and nobody else, because the host is the only person here with
  // work to do rather than news to read.
  | 'HOST_ALERT'
  // One person, asked by the Executive Chef to take over (0124). Who it is
  // comes from the offer in the database, never from the caller.
  | 'HOST_OFFER'

const KINDS: Kind[] = [
  'ASSIGNED',
  'BRIEF_RECEIVED',
  'VOTING',
  'RESULTS',
  'JOIN_REQUESTED',
  'JOIN_ARRIVED',
  'JOIN_APPROVED',
  'TEST',
  'HOST_ALERT',
  'HOST_OFFER',
]

// Which moments are announced from a membership rather than a round. For these
// the caller says "this seat", and the database works out whose phone that
// means and whether the caller is entitled to say it.
const DOOR_KINDS = ['JOIN_REQUESTED', 'JOIN_ARRIVED', 'JOIN_APPROVED']

const COPY: Record<Kind, Record<'en' | 'fr', { title: string; body: string }>> = {
  ASSIGNED: {
    en: { title: 'Your cook has been chosen', body: 'Open the envelope and write their recipe.' },
    fr: { title: 'Votre cuisinier est tiré', body: 'Ouvrez l’enveloppe et écrivez sa recette.' },
  },
  // Says nothing about who wrote it, and cannot: the text is composed here,
  // never passed in, and the whole game depends on that name staying unknown
  // until the reveal.
  BRIEF_RECEIVED: {
    en: { title: 'Your recipe has arrived', body: 'Somebody has decided what you are cooking.' },
    fr: { title: 'Votre recette est arrivée', body: 'Quelqu’un a décidé ce que vous cuisinez.' },
  },
  VOTING: {
    en: { title: 'Voting is open', body: 'Rank the dishes before the plates are cleared.' },
    fr: { title: 'Le vote est ouvert', body: 'Classez les plats avant qu’on débarrasse.' },
  },
  RESULTS: {
    en: { title: 'The results are in', body: 'And so is the name of whoever wrote your brief.' },
    fr: { title: 'Les résultats sont là', body: 'Et le nom de qui a écrit votre consigne aussi.' },
  },
  // No names on a lock screen. The host's approval screen shows who is asking,
  // because approving a pseudonym is approving nobody — but that is a screen
  // they chose to open, not something a stranger reads over their shoulder on
  // a train. The dinner's name is carried instead: a host running two of them
  // needs to know which door this is, and neither side learns anything from it
  // they did not already know. {round} is filled in below.
  JOIN_REQUESTED: {
    en: { title: 'Somebody is at the door', body: '{round} — a request is waiting for your answer.' },
    fr: { title: 'Quelqu’un est à la porte', body: '{round} — une demande attend votre réponse.' },
  },
  JOIN_ARRIVED: {
    en: { title: 'A seat has been taken', body: '{round} — the table is filling up.' },
    fr: { title: 'Une place vient d’être prise', body: '{round} — la table se remplit.' },
  },
  JOIN_APPROVED: {
    en: { title: 'You are at the table', body: '{round} — your request was accepted.' },
    fr: { title: 'Vous êtes à table', body: '{round} — votre demande a été acceptée.' },
  },
  // Says that something is waiting and never what it is. An alert can be a
  // reported message, and the first line of a reported message is the last
  // thing that should appear on a lock screen on a train.
  HOST_ALERT: {
    en: { title: 'Something needs you', body: '{round} — an alert is waiting in your dinner.' },
    fr: { title: 'Quelque chose vous attend', body: '{round} — une alerte attend dans votre dîner.' },
  },
  HOST_OFFER: {
    en: { title: 'Will you be the Executive Chef?', body: '{round} — open the dinner to accept or decline.' },
    fr: { title: 'Voulez-vous être Executive Chef ?', body: '{round} — ouvrez le dîner pour accepter ou refuser.' },
  },
  // Says what it is. A test notification that looks like a real one teaches
  // people to distrust the real ones.
  TEST: {
    en: { title: 'CovertCook — test', body: 'Notifications work on this device. Nothing is happening at any dinner.' },
    fr: { title: 'CovertCook — test', body: 'Les notifications marchent sur cet appareil. Il ne se passe rien à aucun dîner.' },
  },
}

// Italian and Spanish, apart from the two reference locales: a missing line
// here falls back to English instead of breaking the notification.
const COPY_EXTRA: Record<Kind, Record<'it' | 'es', { title: string; body: string }>> = {
  ASSIGNED: {
    it: { title: 'Il tuo cuoco è stato scelto', body: 'Apri la busta e scrivi la sua ricetta.' },
    es: { title: 'Tu cocinero ha sido elegido', body: 'Abre el sobre y escribe su receta.' },
  },
  BRIEF_RECEIVED: {
    it: { title: 'La tua ricetta è arrivata', body: 'Qualcuno ha deciso cosa cucinerai.' },
    es: { title: 'Tu receta ha llegado', body: 'Alguien ha decidido lo que vas a cocinar.' },
  },
  VOTING: {
    it: { title: 'Il voto è aperto', body: 'Classifica i piatti prima che si sparecchi.' },
    es: { title: 'La votación está abierta', body: 'Clasifica los platos antes de que recojan la mesa.' },
  },
  RESULTS: {
    it: { title: 'I risultati sono arrivati', body: 'E anche il nome di chi ha scritto la tua ricetta.' },
    es: { title: 'Los resultados ya están', body: 'Y también el nombre de quien escribió tu receta.' },
  },
  JOIN_REQUESTED: {
    it: { title: 'Qualcuno è alla porta', body: '{round} — una richiesta aspetta la tua risposta.' },
    es: { title: 'Alguien está en la puerta', body: '{round} — una solicitud espera tu respuesta.' },
  },
  JOIN_ARRIVED: {
    it: { title: 'Un posto è stato preso', body: '{round} — la tavola si riempie.' },
    es: { title: 'Se ha ocupado un sitio', body: '{round} — la mesa se va llenando.' },
  },
  JOIN_APPROVED: {
    it: { title: 'Sei a tavola', body: '{round} — la tua richiesta è stata accettata.' },
    es: { title: 'Estás en la mesa', body: '{round} — tu solicitud ha sido aceptada.' },
  },
  HOST_ALERT: {
    it: { title: 'Qualcosa ti aspetta', body: '{round} — un avviso aspetta nella tua cena.' },
    es: { title: 'Algo te espera', body: '{round} — hay una alerta esperando en tu cena.' },
  },
  HOST_OFFER: {
    it: { title: 'Vuoi essere tu l’Executive Chef?', body: '{round} — apri la cena per accettare o rifiutare.' },
    es: { title: '¿Quieres ser el Executive Chef?', body: '{round} — abre la cena para aceptar o rechazar.' },
  },
  TEST: {
    it: { title: 'CovertCook — prova', body: 'Le notifiche funzionano su questo dispositivo. Non succede nulla in nessuna cena.' },
    es: { title: 'CovertCook — prueba', body: 'Las notificaciones funcionan en este dispositivo. No pasa nada en ninguna cena.' },
  },
}

function copyFor(kind: Kind, locale: string): { title: string; body: string } {
  if (locale === 'it' || locale === 'es') return COPY_EXTRA[kind][locale]
  return COPY[kind][locale === 'fr' ? 'fr' : 'en']
}

function fail(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return fail(405, 'method not allowed')

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  const subject = Deno.env.get('VAPID_SUBJECT')

  if (!url || !anonKey || !serviceKey || !publicKey || !privateKey || !subject) {
    return fail(500, 'send-push is not configured')
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return fail(401, 'not authenticated')

  let body: { round_id?: string; member_id?: string; kind?: string }
  try {
    body = await req.json()
  } catch {
    return fail(400, 'expected a JSON body')
  }
  if (!body.round_id && !body.member_id && body.kind !== 'TEST') {
    return fail(400, 'round_id or member_id is required')
  }

  // An unknown moment is not a generic notification, it is nothing: the caller
  // asked for something this app has decided not to interrupt people about.
  if (!KINDS.includes(body.kind as Kind)) {
    return new Response(JSON.stringify({ sent: 0, skipped: 'not a notified moment' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  const kind = body.kind as Kind

  // As the caller, with the caller's own permissions.
  const asCaller = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: userData } = await asCaller.auth.getUser()
  const uid = userData.user?.id
  if (!uid) return fail(401, 'not authenticated')

  const asService = createClient(url, serviceKey)

  // ---- The self-test: addressed to the caller's own devices ----
  //
  // Every other branch below answers "who else should hear about this?". This
  // one answers "can I hear anything at all?", so it is the caller's own rows
  // and nobody else's — there is no id to pass and therefore nothing to aim.
  //
  // It reports rather than refuses. No devices, notifications switched off, a
  // push service that rejected the endpoint: each of those is a different
  // fault with a different fix, and a 4xx that flattened them into "no" would
  // leave the person exactly where they started.
  if (kind === 'TEST') {
    const { data, error } = await asService.rpc('push_audience_for_me', { p_uid: uid })
    if (error) return fail(500, error.message)

    const rows = (data ?? []) as {
      endpoint: string
      p256dh: string
      auth: string
      locale: string
      notifications_enabled: boolean
    }[]

    if (!rows.length) {
      return new Response(
        JSON.stringify({ sent: 0, audience: 0, reason: 'no_subscription_on_server' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    const response = await deliver(rows, 'TEST', '', undefined, '/profile', 'covertcook-test')
    // The account switch does not stop the test — it is asked for by hand —
    // but it does stop everything else, so it travels back with the result.
    const detail = await response.json()
    return new Response(
      JSON.stringify({ ...detail, notifications_enabled: rows[0].notifications_enabled }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  // ---- The host's own alerts: addressed by round, answered by the database --
  //
  // Anyone at the table may cause an alert — reporting a phrase, backing out of
  // a dish — so anyone at the table may make the host's phone ring, and nobody
  // else can. That rule lives in the audience function rather than here,
  // alongside the query it constrains.
  if (kind === 'HOST_ALERT') {
    if (!body.round_id) return fail(400, 'round_id is required for this kind')

    const { data, error } = await asService.rpc('push_audience_for_round_host', {
      p_round_id: body.round_id,
      p_actor: uid,
    })
    if (error) return fail(500, error.message)

    const rows = (data ?? []) as {
      endpoint: string
      p256dh: string
      auth: string
      locale: string
      round_name: string
    }[]

    if (!rows.length) {
      return new Response(JSON.stringify({ sent: 0, audience: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return await deliver(
      rows,
      'HOST_ALERT',
      body.round_id,
      rows[0].round_name,
      `/rounds/${body.round_id}/alerts`,
      // One tag for the lot: five reported phrases in an evening is one thing
      // to go and look at, not five lock-screen notifications.
      `round-${body.round_id}-HOST_ALERT`,
    )
  }

  // ---- The hat, offered: one person, and only if the caller is the host ----
  if (kind === 'HOST_OFFER') {
    if (!body.round_id) return fail(400, 'round_id is required for this kind')

    const { data, error } = await asService.rpc('push_audience_for_host_offer', {
      p_round_id: body.round_id,
      p_actor: uid,
    })
    if (error) return fail(500, error.message)

    const rows = (data ?? []) as {
      endpoint: string
      p256dh: string
      auth: string
      locale: string
      round_name: string
    }[]
    return await deliver(rows, 'HOST_OFFER', body.round_id, rows[0]?.round_name)
  }

  // ---- The door: addressed by membership, authorised inside the database ----
  if (DOOR_KINDS.includes(kind)) {
    if (!body.member_id) return fail(400, 'member_id is required for this kind')

    const fn = kind === 'JOIN_APPROVED' ? 'push_audience_for_approved' : 'push_audience_for_host'
    const { data, error } = await asService.rpc(fn, {
      p_member_id: body.member_id,
      p_actor: uid,
    })
    if (error) return fail(500, error.message)

    const rows = (data ?? []) as {
      endpoint: string
      p256dh: string
      auth: string
      locale: string
      round_id: string
      round_name: string
      approved?: boolean
    }[]

    // Nobody to tell is a normal outcome here, not a failure: the host may
    // have notifications off, or the caller may not be entitled to send this
    // — and the function answers both the same way, on purpose.
    if (!rows.length) {
      return new Response(JSON.stringify({ sent: 0, audience: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // Request or arrival is the database's call, not the caller's: a round
    // that needs approval produces one, a round that does not produces the
    // other, and the seat already knows which.
    const doorKind: Kind =
      kind === 'JOIN_APPROVED' ? 'JOIN_APPROVED' : rows[0].approved ? 'JOIN_ARRIVED' : 'JOIN_REQUESTED'

    return await deliver(rows, doorKind, rows[0].round_id, rows[0].round_name)
  }

  // Two audiences, two different questions about who may speak.
  //
  //   BRIEF_RECEIVED is one person's message to the cook they wrote for. The
  //   sender may send it, and never learns who they reached: the chain
  //   resolves the recipient, the caller does not name them.
  //
  //   The other three are the Executive Chef announcing the round to everyone
  //   in it, so the caller has to actually be the host.
  let audience: unknown
  if (kind === 'BRIEF_RECEIVED') {
    const { data, error } = await asService.rpc('push_audience_for_my_cook', {
      p_round_id: body.round_id,
      p_sender: uid,
    })
    if (error) return fail(500, error.message)
    audience = data
  } else {
    const { data: isHost, error: hostError } = await asCaller.rpc('is_round_host', {
      p_round_id: body.round_id,
      p_uid: uid,
    })
    if (hostError) return fail(500, hostError.message)
    if (!isHost) return fail(403, 'only the host of this round can send this')

    // A hand-counted vote is announced out loud by somebody standing up. A
    // push there advertises something already happening in the room.
    if (kind === 'VOTING') {
      const { data: online, error: modeError } = await asService.rpc('round_vote_is_online', {
        p_round_id: body.round_id,
      })
      if (modeError) return fail(500, modeError.message)
      if (!online) {
        return new Response(JSON.stringify({ sent: 0, skipped: 'this round votes by hand' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
    }

    const { data, error } = await asService.rpc('push_audience_for_round', {
      p_round_id: body.round_id,
      p_actor: uid,
    })
    if (error) return fail(500, error.message)
    audience = data
  }

  return await deliver(
    (audience ?? []) as { endpoint: string; p256dh: string; auth: string; locale: string }[],
    kind,
    body.round_id as string,
  )

  // One sender for both routes: whatever decided the audience, what happens to
  // it afterwards is identical, and two copies of a retry-and-prune loop would
  // drift.
  async function deliver(
    rows: { endpoint: string; p256dh: string; auth: string; locale: string }[],
    copyKind: Kind,
    roundId: string,
    // Only the door copy names the dinner; the four in-play moments are read
    // by somebody already inside one.
    roundName?: string,
    // Where a tap lands, and what a second push of the same sort replaces.
    // Derived from the round for everything that belongs to one; passed in for
    // the self-test, which belongs to a person rather than to a dinner.
    openUrl?: string,
    tag?: string,
  ) {
    webpush.setVapidDetails(subject!, publicKey!, privateKey!)

    const gone: string[] = []
    let sent = 0

    await Promise.all(
      rows.map(async (row) => {
        const copy = copyFor(copyKind, row.locale)
        try {
          await webpush.sendNotification(
            { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
            JSON.stringify({
              title: copy.title,
              body: copy.body.replace('{round}', roundName ?? ''),
              url: openUrl ?? `/rounds/${roundId}`,
              // One notification per round per moment: a second push about the
              // same transition replaces the first rather than stacking.
              tag: tag ?? `round-${roundId}-${copyKind}`,
            }),
          )
          sent++
        } catch (err) {
          // 404/410 is the push service saying this browser is gone for good —
          // the subscription was revoked or the app uninstalled. Anything else
          // (a timeout, a 500 at the push service) might work next time and
          // must not cost somebody their notifications.
          const status = (err as { statusCode?: number }).statusCode
          if (status === 404 || status === 410) gone.push(row.endpoint)
        }
      }),
    )

    if (gone.length) {
      await asService.from('push_subscriptions').delete().in('endpoint', gone)
    }

    return new Response(JSON.stringify({ sent, pruned: gone.length, audience: rows.length }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
})
