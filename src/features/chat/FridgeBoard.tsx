import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../lib/auth'
import { faceFor } from '../../lib/themes'
import { Popup } from '../../components/Popup'
import { findProfanity } from '../../lib/profanity'
import { useRound, useRoundMembers } from '../rounds/hooks'
import { ExecutiveChefNotice } from './ExecutiveChefNotice'
import {
  getBoard,
  getMessageTemplates,
  markBoardRead,
  postToBoard,
  blockMember,
  hostDeleteBoardMessage,
  notifyHostOfAlert,
  postFreeToBoard,
  reportBoardMessage,
  type BoardMessage,
  type MessageTemplate,
} from '../../lib/rpc'

// The Fridge: the one place in a covered dinner where the whole table talks
// at once. Drawn as the inside of an open fridge because that is the room
// this app is actually set in, and because a shelf is a better shape for a
// short cheerful line than a card is.
//
// The phrases are canned by default (docs/PRODUCT.md, "Anonymity"): no free
// text, so writing style can't out anyone before the reveal. A host can switch
// free text on for one dinner (0112); the pin stays, and a line can be typed
// under it. The vulgarity check warns while typing and refuses on send, and
// the Executive Chef can take any line down.

// The icon is drawn from the author's name, so it stays with them for the
// whole evening: Chef Persil is always the carrot. That is the point now —
// you can see who said what and answer them (0037). It was deliberately the
// opposite before, keyed to the message id so nobody could be followed; that
// anonymity was given up knowingly, and real identities are still the game's
// secret.
//
// The palette it draws from is the dinner's own pseudonym list (0072): a
// brigade of stations wearing vegetables was the host's choice of theme being
// thrown away at the one screen where the whole table is looking at each
// other. See lib/themes.ts — faceFor() is the same hash, over a different set.

// The rolling pin. Horizontal, and mostly handles — that is what makes a
// rolling pin recognisable, and leaving them off is why the first attempt
// read as a cropped list instead of an object.
//
// The phrases scroll TOP TO BOTTOM, not side to side. That is the direction a
// pin actually turns: the surface rolls away from you over the top and comes
// back underneath, so a phrase rises into the light band across the middle and
// leaves under it. Scrolling sideways would be the pin sliding along the
// counter, which is not the gesture.
//
// Underneath it is an ordinary vertical scroll container with snap points, so
// the wheel, a swipe, Tab and the arrow keys all still work. The barrel is
// shading — a bright band across the middle, shadow top and bottom — not a
// widget pretending to be 3D.
function RollingPin({
  phrases,
  disabled,
  onPick,
}: {
  phrases: MessageTemplate[]
  disabled: boolean
  onPick: (id: string) => void
}) {
  const { t } = useTranslation()
  const barrel = useRef<HTMLDivElement>(null)
  // The hint retires the moment the pin is actually turned — it exists to
  // teach the gesture once, not to decorate the control forever.
  const [untouched, setUntouched] = useState(true)

  // The egg. Throwing it picks and sends in one gesture — the same commitment
  // as tapping a phrase — and rolls the pin to the phrase it chose, so you
  // see what you just said instead of having to go and look.
  function throwEgg() {
    if (phrases.length === 0) return
    const pick = phrases[Math.floor(Math.random() * phrases.length)]
    barrel.current?.querySelector(`[data-tpl="${pick.id}"]`)?.scrollIntoView({
      block: 'center',
      inline: 'nearest',
      behavior: 'smooth',
    })
    onPick(pick.id)
  }

  return (
    <div className="pinrow">
      <div className="pin">
        <span className="pin__handle" aria-hidden="true" />
        <div className="pin__wrap">
          <div
            className="pin__barrel"
            ref={barrel}
            data-untouched={untouched ? 'true' : 'false'}
            onScroll={() => setUntouched(false)}
          >
            {phrases.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                data-tpl={tpl.id}
                className="pin__slat"
                disabled={disabled}
                onClick={() => onPick(tpl.id)}
              >
                {tpl.body}
              </button>
            ))}
          </div>
          {/* Says the pin turns. A flat cylinder gives no hint that there is
              anything above or below the phrase in the light. */}
          <span className="pin__scroll" aria-hidden="true">
            ⌄
          </span>
        </div>
        <span className="pin__handle" aria-hidden="true" />
      </div>

      <button
        type="button"
        className="egg"
        disabled={disabled || phrases.length === 0}
        onClick={throwEgg}
        title={t('board.throwEgg')}
        aria-label={t('board.throwEgg')}
      >
        🥚
      </button>
    </div>
  )
}

/** The board, as conversations: every phrase with the answers to it. The
 *  server already sends answers straight under their phrase (0088); an answer
 *  whose phrase is not on the board (its author blocked) stands on its own. */
function threadsOf(board: BoardMessage[]) {
  const threads: { head: BoardMessage; replies: BoardMessage[] }[] = []
  for (const m of board) {
    const last = threads[threads.length - 1]
    if (m.parent_id && last && last.head.message_id === m.parent_id) last.replies.push(m)
    else threads.push({ head: m, replies: [] })
  }
  return threads
}

export function FridgeBoard({ roundId, isDinnerDay }: { roundId: string; isDinnerDay: boolean }) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const queryClient = useQueryClient()
  const locale = profile?.locale ?? 'en'
  // Only for the faces. The round row is already in the cache — the page above
  // this one reads it — so this is a cache hit, not a second request.
  const { data: round } = useRound(roundId)

  const [posting, setPosting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Ten in thirty minutes reached (0110). The red line below the fridge stays;
  // this is the part that cannot be missed.
  const [limited, setLimited] = useState(false)
  // Which opener the roller is currently answering. Null means it is offering
  // openers — the same control doing two jobs, which is what keeps the fridge
  // to one gesture instead of two.
  const [answering, setAnswering] = useState<string | null>(null)
  // A chef-shaped phrase waits here until a name is chosen for it. Held rather
  // than posted straight away, because the pin commits on a tap and this one
  // needs a second half.
  const [aiming, setAiming] = useState<string | null>(null)
  // Free text, where the host allows it (0112).
  const [draft, setDraft] = useState('')
  // Full screen: the same fridge, with the whole window to read it in.
  const [full, setFull] = useState(false)
  const isHost = !!round && round.host_id === profile?.id
  const freeText = !!round?.free_messages
  const rude = draft.trim() ? findProfanity(draft, { locale: i18n.language }) : null

  useEffect(() => {
    if (!full) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFull(false)
    }
    document.addEventListener('keydown', onKey)
    // The page underneath must not scroll while the fridge covers it.
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [full])

  const { data: board } = useQuery({
    queryKey: ['rounds', roundId, 'board'],
    queryFn: () => getBoard(roundId),
    refetchInterval: 20000,
  })

  const { data: templates } = useQuery({
    queryKey: ['message-templates', locale],
    queryFn: () => getMessageTemplates(locale),
  })

  // Opening the fridge is what clears its mark on the envelope — never a
  // timer. A badge that fades by itself stops meaning anything (0022, 0034).
  // After the board has arrived, not on mount: the count beside the fold
  // (BoardPage) is read on the way in, and marking first would zero it.
  const boardLength = board?.length
  useEffect(() => {
    if (boardLength === undefined) return
    markBoardRead(roundId)
      .then(() => queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'board-unread'] }))
      .catch(() => {})
  }, [roundId, boardLength, queryClient])

  // WHERE THE FRIDGE OPENS (0121). At the "new messages" rule when there is
  // news, at the last line otherwise — never at the top, where the oldest
  // lines are. The first new line is remembered from the first load: the
  // fridge is marked read right after, and the rule must not vanish with it.
  const stackRef = useRef<HTMLDivElement>(null)
  const [firstNewId, setFirstNewId] = useState<string | null | undefined>(undefined)
  // Ids on the fridge just before this reader posts; the line that is not
  // among them once it reloads is theirs, and the fridge scrolls to it.
  const beforePost = useRef<Set<string> | null>(null)

  function scrollToLine(id: string | null, atTop: boolean) {
    const box = stackRef.current
    if (!box) return
    const el = id ? box.querySelector<HTMLElement>(`[data-mid="${id}"]`) : null
    if (!el) {
      box.scrollTop = box.scrollHeight
      return
    }
    const offset = el.getBoundingClientRect().top - box.getBoundingClientRect().top
    box.scrollTop += atTop ? offset - 4 : offset - box.clientHeight + el.offsetHeight + 8
  }

  useEffect(() => {
    if (!board || firstNewId !== undefined) return
    const first = board.find((m) => m.is_new)?.message_id ?? null
    setFirstNewId(first)
  }, [board, firstNewId])

  useEffect(() => {
    if (firstNewId === undefined) return
    // After paint, so the lines are there to measure.
    requestAnimationFrame(() => scrollToLine(firstNewId ? `rule-${firstNewId}` : null, true))
  }, [firstNewId])

  useEffect(() => {
    if (!board || !beforePost.current) return
    const known = beforePost.current
    const mine = [...board].reverse().find((m) => !known.has(m.message_id) && (m.is_mine || m.from_host))
    if (!mine) return
    beforePost.current = null
    requestAnimationFrame(() => scrollToLine(mine.message_id, false))
  }, [board])

  const armScroll = () => {
    beforePost.current = new Set((board ?? []).map((m) => m.message_id))
  }

  // The roller swaps its contents on the day, it does not grow. "What a
  // lovely day!" is not what anybody needs to say at 19:40 with a dish in the
  // oven, and "I'm running 30 minutes late" means nothing the week before.
  // Two sets, one at a time.
  const board_ = templates?.filter((tpl) => tpl.category === 'BOARD') ?? []
  // Openers swap with the day, as before: "what a lovely day" is not what
  // anybody needs at 19:40 with a dish in the oven. Replies do not — an answer
  // is an answer whenever it is given.
  const phrases = answering
    ? board_.filter((tpl) => tpl.board_role === 'REPLY')
    : board_.filter((tpl) => tpl.board_role !== 'REPLY' && tpl.day_of === isDinnerDay)

  // Who can be named. The roster this dinner already shows on its own page,
  // so nothing new is disclosed — and the server checks the name again,
  // because a list in a browser is a suggestion (0088).
  const { data: members } = useRoundMembers(roundId)
  const chefs = (members ?? [])
    .filter((m) => m.status === 'ACTIVE' && m.approved)
    .map((m) => m.display_name ?? m.secret_name)
    .filter((n): n is string => !!n)

  async function onPost(templateId: string, slotValue: string | null = null) {
    // A phrase with a chef in it is not finished yet: it opens the name list
    // instead of going up half-written.
    const tpl = templates?.find((x) => x.id === templateId)
    if (tpl?.slot_source === 'MEMBER' && !slotValue) {
      setAiming(templateId)
      return
    }
    setError(null)
    setPosting(true)
    try {
      armScroll()
      await postToBoard(roundId, templateId, slotValue, answering)
      setAnswering(null)
      setAiming(null)
      await queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'board'] })
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      if (raw === 'RATE_LIMIT') setLimited(true)
      setError(
        t(`board.errors.${raw}`, { defaultValue: '' }) ||
          (raw === 'RATE_LIMIT' ? t('board.rateLimit') : raw || t('errors.generic')),
      )
    } finally {
      setPosting(false)
    }
  }

  async function onPostFree(e: React.FormEvent) {
    e.preventDefault()
    const body = draft.trim()
    if (!body || rude) return
    setError(null)
    setPosting(true)
    try {
      armScroll()
      await postFreeToBoard(roundId, body, answering)
      setDraft('')
      setAnswering(null)
      await queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'board'] })
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      if (raw === 'RATE_LIMIT') setLimited(true)
      setError(
        t(`board.errors.${raw}`, { defaultValue: '' }) ||
          (raw === 'RATE_LIMIT' ? t('board.rateLimit') : raw || t('errors.generic')),
      )
    } finally {
      setPosting(false)
    }
  }

  // The Executive Chef's eraser. No second question: the line is already
  // visible to the whole table, and every deletion is in the audit log.
  async function onDelete(messageId: string) {
    setError(null)
    try {
      await hostDeleteBoardMessage(messageId)
      if (answering === messageId) setAnswering(null)
      await queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'board'] })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'))
    }
  }

  const deleteButton = (messageId: string) =>
    isHost && (
      <button
        type="button"
        className="chat-act"
        title={t('board.delete')}
        aria-label={t('board.delete')}
        onClick={() => onDelete(messageId)}
      >
        🗑
      </button>
    )

  async function onReport(messageId: string) {
    await reportBoardMessage(messageId)
    // The host is told there is something waiting rather than left to find it
    // (0059). Not awaited: the report is already recorded.
    void notifyHostOfAlert(roundId)
    await queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'board'] })
  }

  // By seat, so nobody has to learn who somebody is to decide they would rather
  // not sit with them again. Their phrases leave this board immediately; the
  // dinner already under way is untouched, because three other people's evening
  // is built on the chain.
  async function onBlock(memberId: string) {
    await blockMember(memberId)
    await queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'board'] })
  }

  // A notice from the Executive Chef (0080). It wears no face and carries no
  // buttons: there is no seat behind it to report or to block, and it is signed
  // on purpose — the one phrase in this fridge that is not anonymous is the one
  // that had to be.
  function notice(m: BoardMessage) {
    return (
      <div key={m.message_id} data-mid={m.message_id} className="chat-bubble chat-bubble--notice">
        <span className="chat-bubble__food" aria-hidden="true">
          📣
        </span>
        <span className="chat-bubble__body">
          <span className="chat-bubble__who">{t('board.fromExecutiveChef')}</span>
          <span>{m.body}</span>
          {isHost && <span className="row chat-bubble__foot"><span className="chat-acts">{deleteButton(m.message_id)}</span></span>}
        </span>
      </div>
    )
  }

  function bubble(m: BoardMessage) {
    return (
      <div
        key={m.message_id}
        data-mid={m.message_id}
        className={`chat-bubble chat-bubble--food${m.is_mine ? ' mine' : ''}${
          answering === m.message_id ? ' is-answering' : ''
        }`}
      >
        <span className="chat-bubble__food" aria-hidden="true">
          {faceFor(m.author_name ?? '', round?.name_theme)}
        </span>
        <span className="chat-bubble__body">
          {/* Your own name would be telling you something you know. */}
          {!m.is_mine && <span className="chat-bubble__who">{m.author_name}</span>}
          <span>{m.body}</span>

          {/* THE MARKS SIT ON SOMETHING NOW. Three grey glyphs at half
              opacity, over a photograph of a fridge full of groceries,
              were invisible: people could not find the way to report a
              phrase, let alone the way to answer one. The same marks on
              a small plate in the table's own red read as controls
              without shouting. */}
          <span className="row chat-bubble__foot">
            <span className="chat-acts">
              {/* Answering is offered on openers only: one level, as
                  the server enforces. Pressing it does not send
                  anything — it turns the roller over to the replies. */}
              {!m.parent_id && !m.reported && (
                <button
                  type="button"
                  className="chat-act"
                  title={t('board.answer')}
                  aria-label={t('board.answer')}
                  aria-pressed={answering === m.message_id}
                  onClick={() => {
                    setAiming(null)
                    setAnswering((cur) => (cur === m.message_id ? null : m.message_id))
                  }}
                >
                  ↩
                </button>
              )}
              {m.reported ? (
                <span className="muted">{t('chat.reported')}</span>
              ) : (
                !m.is_mine &&
                m.author_member_id && (
                  <>
                    <button
                      type="button"
                      className="chat-act"
                      title={t('chat.report')}
                      aria-label={t('chat.report')}
                      onClick={() => onReport(m.message_id)}
                    >
                      ⚑
                    </button>
                    <button
                      type="button"
                      className="chat-act"
                      title={t('moderation.block')}
                      aria-label={t('moderation.block')}
                      onClick={() => onBlock(m.author_member_id as string)}
                    >
                      🚫
                    </button>
                  </>
                )
              )}
              {deleteButton(m.message_id)}
            </span>
          </span>
        </span>
      </div>
    )
  }

  // The line above the first thing this reader has not seen yet (0121).
  const rule = (id: string) =>
    id === firstNewId && (
      <div key={`rule-${id}`} data-mid={`rule-${id}`} className="fridge__new-rule" role="separator">
        <span>{t('board.newMessages')}</span>
      </div>
    )

  return (
    <div className={`stack fridge-room${full ? ' is-full' : ''}`} role={full ? 'dialog' : undefined} aria-modal={full || undefined} aria-label={full ? t('board.fridge') : undefined}>
      <div className="fridge-room__bar">
        {full && <strong className="fridge-room__title">{t('board.fridge')}</strong>}
        <button
          type="button"
          className="secondary fridge-room__toggle"
          onClick={() => setFull((v) => !v)}
          title={full ? t('board.closeFull') : t('board.openFull')}
          aria-label={full ? t('board.closeFull') : t('board.openFull')}
        >
          {full ? '×' : <>⤢ <span>{t('board.openFull')}</span></>}
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      <Popup open={limited} title={t('chat.limitTitle')} onClose={() => setLimited(false)}>
        <p>{t('chat.limitBody')}</p>
      </Popup>

      {/* The picture is the back of the compartment and it does not move: it
          is painted on the container at a fixed height, and the messages
          scroll over it in the window. Growing the fridge to fit the
          conversation would turn a room into a background. */}
      <div className="fridge">
        <div className="fridge__frame">
        <div className="fridge__stack" ref={stackRef}>
          {board?.length === 0 && <p className="muted fridge__empty">{t('board.empty')}</p>}
          {threadsOf(board ?? []).map(({ head, replies }) => (
            <Fragment key={head.message_id}>
            {rule(head.message_id)}
            {head.from_host ? (
              notice(head)
            ) : (
              // A phrase and every answer to it, as one piece: the wire leaves
              // from under the phrase and runs down past each answer, so it is
              // plain that all of them answer this one — not each the one
              // above it. It hangs on the phrase's own side.
              <div
                key={head.message_id}
                className={`fridge__thread${head.is_mine ? ' fridge__thread--mine' : ''}`}
              >
                {bubble(head)}
                {replies.length > 0 && (
                  <div className="fridge__replies">
                    {replies.map((r) => (
                      <div key={r.message_id} className="fridge__reply">
                        {rule(r.message_id)}
                        {bubble(r)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            </Fragment>
          ))}
        </div>
        </div>
      </div>

      {/* What the roller is doing right now, and the way back. Without this
          line the pin silently holds a different deck and nobody knows why —
          and it wears the same red plate as the marks that armed it, so the
          two halves of one gesture look like one gesture. */}
      {answering && (
        <div className="chat-answering">
          <span className="chat-answering__what">{t('board.answeringOne')}</span>
          <button
            type="button"
            className="chat-act"
            title={t('actions.cancel')}
            aria-label={t('actions.cancel')}
            onClick={() => setAnswering(null)}
          >
            ×
          </button>
        </div>
      )}

      {/* The second half of a chef-shaped phrase. A list, never a text field:
          that is what keeps the fridge free of free text. */}
      {aiming ? (
        <div className="stack">
          <p className="muted">{t('board.whichChef')}</p>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {chefs.map((name) => (
              <button
                key={name}
                type="button"
                disabled={posting}
                onClick={() => onPost(aiming, name)}
              >
                {name}
              </button>
            ))}
            <button type="button" className="secondary" onClick={() => setAiming(null)}>
              {t('actions.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <RollingPin phrases={phrases} disabled={posting} onPick={onPost} />
      )}

      {freeText && !aiming && (
        <form className="fridge-write" onSubmit={onPostFree}>
          <label htmlFor="fridge-free" className="visually-hidden">
            {t('board.freePlaceholder')}
          </label>
          <textarea
            id="fridge-free"
            rows={2}
            maxLength={280}
            value={draft}
            placeholder={answering ? t('board.freeReplyPlaceholder') : t('board.freePlaceholder')}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <button type="submit" disabled={posting || !draft.trim() || !!rude}>
            {t('chat.send')}
          </button>
          {rude && <p className="fridge-write__warn">{t('errors.profanity', { word: rude })}</p>}
        </form>
      )}

      {/* The host's own voice, signed as the Executive Chef (0119). Hidden
          while a reply or a name is being chosen: one gesture at a time. */}
      {isHost && !aiming && !answering && <ExecutiveChefNotice roundId={roundId} locale={locale} onBeforeSend={armScroll} />}
    </div>
  )
}
