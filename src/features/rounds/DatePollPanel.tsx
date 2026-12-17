import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ALL_DAY,
  DAY_PARTS,
  confirmDinnerDate,
  getDatePoll,
  setMyAvailability,
  type DatePollAnswer,
} from '../../lib/rpc'
import { stillToCome } from '../../lib/daylight'
import type { RoundRow } from './hooks'

/**
 * WHEN? THE TABLE COLOURS ITS DAYS, THE APP COUNTS, THE EXECUTIVE CHEF PICKS.
 *
 * A small month. One tap on a free day marks it whole (green) — the common
 * answer, so it is the one-tap answer. Tapping a marked day opens it, and there
 * the day narrows to morning (yellow), afternoon (orange) or evening (red), in
 * any combination. Each colour carries its initial too, so nobody has to tell
 * orange from red to read it.
 *
 * The number in the corner of a day is how many people can make some part of
 * it. Underneath, the best moments — the day and part the most people can make
 * — with who they are behind an eye, closed by default: most people want the
 * number, not the list.
 *
 * Once the host confirms, the panel says the date, and anybody who had not
 * marked it is asked the two honest questions (ChosenDateNotice).
 */

const PART_CLASS: Record<number, string> = { 1: 'is-morning', 2: 'is-afternoon', 4: 'is-evening' }

export function dayKey(d: Date) {
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function fromKey(key: string) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** The colour of a day, from its bits. */
function partsStyle(parts: number): string {
  if (parts === ALL_DAY) return 'is-allday'
  const on = DAY_PARTS.filter((p) => parts & p)
  if (on.length === 1) return PART_CLASS[on[0]]
  return 'is-mixed ' + on.map((p) => PART_CLASS[p]).join(' ')
}

function mixedBackground(parts: number): string | undefined {
  if (parts === ALL_DAY) return undefined
  const on = DAY_PARTS.filter((p) => parts & p)
  if (on.length < 2) return undefined
  const colour = { 1: 'var(--part-morning)', 2: 'var(--part-afternoon)', 4: 'var(--part-evening)' } as const
  const step = 100 / on.length
  return `linear-gradient(135deg, ${on
    .map((p, i) => `${colour[p]} ${i * step}%, ${colour[p]} ${(i + 1) * step}%`)
    .join(', ')})`
}

export interface Moment {
  day: string
  part: number
  names: string[]
}

/** Every day and part still to come with at least one person, the most people
 *  first. A moment that has gone is never the best one. */
export function bestMoments(answers: DatePollAnswer[], now = new Date()): Moment[] {
  const byDay = new Map<string, DatePollAnswer[]>()
  for (const a of answers) byDay.set(a.day, [...(byDay.get(a.day) ?? []), a])
  const out: Moment[] = []
  for (const [day, rows] of byDay) {
    for (const part of DAY_PARTS) {
      const names = rows
        .filter((r) => r.parts & part)
        .map((r) => r.display_name ?? r.secret_name ?? '?')
      if (names.length && stillToCome(day, part, dayKey(now), now.getHours())) out.push({ day, part, names })
    }
  }
  // Most people first; then the evening (it is a dinner); then the earliest.
  return out.sort(
    (a, b) => b.names.length - a.names.length || b.part - a.part || a.day.localeCompare(b.day),
  )
}

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <line x1="3" y1="3" x2="21" y2="21" />}
    </svg>
  )
}

export function DatePollPanel({
  round,
  isHost,
  seated,
}: {
  round: RoundRow
  isHost: boolean
  /** Seated people the date is for: the denominator of every count. */
  seated: number
}) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const locale = i18n.language

  const [month, setMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [selected, setSelected] = useState<string | null>(null)
  const [showNames, setShowNames] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmAt, setConfirmAt] = useState<{ day: string; part: number; time: string } | null>(null)

  const { data: answers } = useQuery({
    queryKey: ['rounds', round.id, 'date-poll'],
    queryFn: () => getDatePoll(round.id),
    refetchInterval: 30_000,
  })

  // Open on the month where the answers are, once, the first time they
  // arrive: a calendar showing the last two days of November while everybody
  // has marked December looks empty. Never after the person has moved it.
  const moved = useRef(false)
  useEffect(() => {
    if (moved.current || !answers?.length) return
    const today_ = dayKey(new Date())
    const target = round.date_chosen_day ?? answers.map((a) => a.day).filter((d) => d >= today_).sort()[0]
    if (!target) return
    const d = fromKey(target)
    moved.current = true
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1))
  }, [answers, round.date_chosen_day])

  // What I tapped and the server has not confirmed yet, so a run of quick
  // taps walks through the cycle without waiting for each round trip.
  const [local, setLocal] = useState<Map<string, number>>(new Map())
  // The brush: null cycles (whole day → morning → afternoon → evening →
  // nothing), a part paints that part on every day tapped.
  const [brush, setBrush] = useState<number | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const mine = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of answers ?? []) if (a.is_me) m.set(a.day, a.parts)
    for (const [day, parts] of local) {
      if (parts) m.set(day, parts)
      else m.delete(day)
    }
    return m
  }, [answers, local])

  const countByDay = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of answers ?? []) m.set(a.day, (m.get(a.day) ?? 0) + 1)
    return m
  }, [answers])

  const moments = useMemo(() => bestMoments(answers ?? []), [answers])
  const top = moments[0]?.names.length ?? 0
  const bestDays = new Set(moments.filter((m) => m.names.length === top && top > 0).map((m) => m.day))
  const chosen = round.date_chosen_day
  const today = dayKey(new Date())
  // Somebody whose marked days have all gone has not answered any more.
  const answered = new Set((answers ?? []).filter((a) => chosen || a.day >= today).map((a) => a.member_id)).size
  const deadline = round.date_poll_closes_at ? new Date(round.date_poll_closes_at) : null
  const ready = deadline ? deadline <= new Date() : seated > 0 && answered >= seated
  const editable = !chosen && ['DRAFT', 'OPEN', 'LOCKED'].includes(round.status)

  const fmtDay = (key: string, long = false) =>
    fromKey(key).toLocaleDateString(locale, long
      ? { weekday: 'long', day: 'numeric', month: 'long' }
      : { weekday: 'short', day: 'numeric', month: 'short' })

  // Monday first, the way a European calendar is printed.
  const cells: (string | null)[] = []
  const lead = (month.getDay() + 6) % 7
  for (let i = 0; i < lead; i++) cells.push(null)
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  for (let d = 1; d <= days; d++) cells.push(dayKey(new Date(month.getFullYear(), month.getMonth(), d)))
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: 'narrow' }),
  )
  const thisMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1)

  // Saves go out one after another, in the order they were tapped, so the
  // last tap is the one that sticks.
  function save(day: string, parts: number) {
    setError(null)
    setLocal((m) => new Map(m).set(day, parts))
    queue.current = queue.current
      .then(() => setMyAvailability(round.id, day, parts))
      .then(async () => {
        await queryClient.invalidateQueries({ queryKey: ['rounds', round.id, 'date-poll'] })
        setLocal((m) => {
          if (m.get(day) !== parts) return m
          const next = new Map(m)
          next.delete(day)
          return next
        })
      })
      .catch((err) => {
        const raw = err instanceof Error ? err.message : ''
        setError(t(`datePoll.errors.${raw}`, { defaultValue: '' }) || raw || t('errors.generic'))
        setLocal((m) => {
          const next = new Map(m)
          next.delete(day)
          return next
        })
      })
  }

  /** Whole day → morning → afternoon → evening → nothing → whole day… */
  function nextInCycle(parts: number) {
    switch (parts) {
      case 0: return ALL_DAY
      case ALL_DAY: return 1
      case 1: return 2
      case 2: return 4
      default: return 0
    }
  }

  function onDay(day: string) {
    if (!editable || day < today) {
      setSelected(day)
      return
    }
    const parts = mine.get(day) ?? 0
    // With a brush, every tap paints that part; tapping a day already painted
    // exactly so clears it. Without one, each tap moves along the cycle.
    const next = brush !== null ? (parts === brush ? 0 : brush) : nextInCycle(parts)
    save(day, next)
    setSelected(day)
  }

  async function onConfirm(day: string | null, part: number | null, time: string | null) {
    setError(null)
    setBusy(true)
    try {
      await confirmDinnerDate(round.id, day, part, time)
      setConfirmAt(null)
      await queryClient.invalidateQueries({ queryKey: ['rounds', round.id] })
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(t(`datePoll.errors.${raw}`, { defaultValue: '' }) || raw || t('errors.generic'))
    } finally {
      setBusy(false)
    }
  }

  const partName = (p: number) => t(`datePoll.parts.${p}`)
  const defaultTime = (p: number) => (p === 1 ? '11:00' : p === 2 ? '16:00' : '20:00')
  const selParts = selected ? mine.get(selected) ?? 0 : 0
  const selRows = selected ? (answers ?? []).filter((a) => a.day === selected) : []
  // The real name, as asked: knowing who can come is the point of the poll.
  // Behind the eye for anybody who only wants the numbers.
  const nameOf = (a: DatePollAnswer) => a.display_name ?? a.secret_name ?? '?'

  const eye = (
    <button
      type="button"
      className="secondary datepoll__eye"
      aria-pressed={showNames}
      onClick={() => setShowNames((v) => !v)}
      title={showNames ? t('datePoll.hideNames') : t('datePoll.showNames')}
      aria-label={showNames ? t('datePoll.hideNames') : t('datePoll.showNames')}
    >
      {/* The icon says the state: an open eye while the names are shown, a
          crossed-out one while they are hidden. */}
      <EyeIcon open={showNames} />
    </button>
  )

  return (
    <div className="stack datepoll">
      {chosen ? (
        <div className="datepoll__chosen">
          <strong>
            {t('datePoll.chosen', {
              day: fmtDay(chosen, true),
              part: partName(round.date_chosen_part ?? ALL_DAY),
            })}
          </strong>
          {isHost && ['DRAFT', 'OPEN', 'LOCKED'].includes(round.status) && (
            <button type="button" className="secondary" disabled={busy} onClick={() => onConfirm(null, null, null)}>
              {t('datePoll.reopen')}
            </button>
          )}
        </div>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          {t('datePoll.how')}
        </p>
      )}

      <p className="datepoll__status">
        {t('datePoll.answered', { count: answered, total: seated })}
        {' · '}
        {deadline
          ? deadline > new Date()
            ? t('datePoll.closesAt', { when: deadline.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) })
            : t('datePoll.closed')
          : t('datePoll.closesWhenAll')}
      </p>

      {error && <div className="error">{error}</div>}

      <div className="datepoll__month">
        <div className="datepoll__head">
          <button
            type="button"
            className="secondary datepoll__nav"
            disabled={month <= thisMonth}
            onClick={() => {
              moved.current = true
              setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
            }}
            aria-label={t('datePoll.prevMonth')}
          >
            ‹
          </button>
          <strong>{month.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</strong>
          <button
            type="button"
            className="secondary datepoll__nav"
            onClick={() => {
              moved.current = true
              setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
            }}
            aria-label={t('datePoll.nextMonth')}
          >
            ›
          </button>
        </div>
        <div className="datepoll__grid" role="grid">
          {weekdays.map((w, i) => (
            <span key={`w${i}`} className="datepoll__wd" aria-hidden="true">
              {w}
            </span>
          ))}
          {cells.map((key, i) => {
            if (!key) return <span key={`e${i}`} />
            const parts = mine.get(key) ?? 0
            const count = countByDay.get(key) ?? 0
            const past = key < today
            const cls = [
              'datepoll__day',
              parts ? partsStyle(parts) : '',
              past ? 'is-past' : '',
              selected === key ? 'is-selected' : '',
              bestDays.has(key) ? 'is-best' : '',
              chosen === key ? 'is-chosen' : '',
            ].join(' ')
            const initials = parts && parts !== ALL_DAY
              ? DAY_PARTS.filter((p) => parts & p).map((p) => t(`datePoll.initials.${p}`)).join('')
              : ''
            return (
              <button
                key={key}
                type="button"
                className={cls}
                style={parts ? { background: mixedBackground(parts) } : undefined}
                disabled={past && !count}
                onClick={() => onDay(key)}
                aria-label={`${fmtDay(key, true)}${parts ? ` — ${parts === ALL_DAY ? partName(ALL_DAY) : initials}` : ''}${count ? ` — ${t('datePoll.people', { count })}` : ''}`}
              >
                <span className="datepoll__num">{fromKey(key).getDate()}</span>
                {initials && <span className="datepoll__ini">{initials}</span>}
                {count > 0 && <span className="datepoll__count">{count}</span>}
              </button>
            )
          })}
        </div>
        {/* The legend is also the brush: pick a colour and every tap paints
            it; pick it again to go back to cycling. */}
        <div className="datepoll__legend" role="group" aria-label={t('datePoll.brush')}>
          {[ALL_DAY, ...DAY_PARTS].map((p) => (
            <button
              key={p}
              type="button"
              className={`datepoll__key${brush === p ? ' is-on' : ''}`}
              aria-pressed={brush === p}
              disabled={!editable}
              onClick={() => setBrush((cur) => (cur === p ? null : p))}
            >
              <span className={`datepoll__swatch ${p === ALL_DAY ? 'is-allday' : PART_CLASS[p]}`} />
              {partName(p)}
            </button>
          ))}
        </div>
        {editable && (
          <p className="muted datepoll__brushhint">
            {brush === null ? t('datePoll.cycleHint') : t('datePoll.brushHint', { part: partName(brush) })}
          </p>
        )}
      </div>

      {selected && (
        <div className="datepoll__editor">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{fmtDay(selected, true)}</strong>
            <button type="button" className="secondary datepoll__close" onClick={() => setSelected(null)} aria-label={t('actions.close', { defaultValue: '×' })}>
              ×
            </button>
          </div>
          {editable && selected >= today && (
            <>
              <p className="muted" style={{ margin: 0 }}>{t('datePoll.whenThatDay')}</p>
              <div className="datepoll__parts">
                {DAY_PARTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`datepoll__part ${PART_CLASS[p]}${selParts & p ? ' is-on' : ''}`}
                    aria-pressed={!!(selParts & p)}
                    disabled={busy}
                    onClick={() => save(selected, selParts ^ p)}
                  >
                    {partName(p)}
                  </button>
                ))}
                <button
                  type="button"
                  className={`datepoll__part is-allday${selParts === ALL_DAY ? ' is-on' : ''}`}
                  aria-pressed={selParts === ALL_DAY}
                  disabled={busy}
                  onClick={() => save(selected, ALL_DAY)}
                >
                  {partName(ALL_DAY)}
                </button>
                {selParts > 0 && (
                  <button type="button" className="secondary" disabled={busy} onClick={() => save(selected, 0)}>
                    {t('datePoll.notThisDay')}
                  </button>
                )}
              </div>
            </>
          )}
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="muted">{t('datePoll.people', { count: selRows.length })}</span>
            {selRows.length > 0 && eye}
          </div>
          {showNames && selRows.length > 0 && (
            <ul className="datepoll__names">
              {selRows.map((a) => (
                <li key={a.member_id}>
                  {nameOf(a)} —{' '}
                  {a.parts === ALL_DAY
                    ? partName(ALL_DAY)
                    : DAY_PARTS.filter((p) => a.parts & p).map(partName).join(', ')}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {editable && moments.length === 0 && (answers ?? []).length > 0 && (
        <p className="muted" style={{ margin: 0 }}>{t('datePoll.allPast')}</p>
      )}

      {moments.length > 0 && !chosen && (
        <div className="datepoll__best">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{ready ? t('datePoll.readyBest') : t('datePoll.best')}</strong>
            {eye}
          </div>
          <ol>
            {moments.slice(0, 3).map((m) => {
              const all = seated > 0 && m.names.length >= seated
              return (
                <li key={`${m.day}-${m.part}`} className={m.names.length === top ? 'is-top' : ''}>
                  <span>
                    <span className={`datepoll__swatch ${PART_CLASS[m.part]}`} aria-hidden="true" />{' '}
                    {fmtDay(m.day)} · {partName(m.part)} —{' '}
                    <strong>
                      {m.names.length}/{seated}
                    </strong>
                    {all && <span className="datepoll__all"> {t('datePoll.everybody')}</span>}
                  </span>
                  {showNames && <span className="muted datepoll__who">{m.names.join(', ')}</span>}
                  {isHost && editable && (
                    confirmAt && confirmAt.day === m.day && confirmAt.part === m.part ? (
                      <span className="row datepoll__confirm">
                        <label className="visually-hidden" htmlFor={`t-${m.day}-${m.part}`}>
                          {t('datePoll.time')}
                        </label>
                        <input
                          id={`t-${m.day}-${m.part}`}
                          type="time"
                          value={confirmAt.time}
                          onChange={(e) => setConfirmAt({ ...confirmAt, time: e.target.value })}
                        />
                        <button type="button" disabled={busy} onClick={() => onConfirm(m.day, m.part, confirmAt.time)}>
                          {t('datePoll.confirm')}
                        </button>
                        <button type="button" className="secondary" onClick={() => setConfirmAt(null)}>
                          {t('actions.cancel')}
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="secondary datepoll__pick"
                        onClick={() => setConfirmAt({ day: m.day, part: m.part, time: defaultTime(m.part) })}
                      >
                        {t('datePoll.choose')}
                      </button>
                    )
                  )}
                </li>
              )
            })}
          </ol>
          {isHost && editable && <p className="muted" style={{ margin: 0 }}>{t('datePoll.hostNote')}</p>}
        </div>
      )}
    </div>
  )
}

/**
 * The date is set and you had not said you could make it. Two honest answers:
 * leave the dinner, or come anyway. "Anyway" is remembered on this device —
 * the poll is closed, so there is nothing to write back, and the question has
 * done its job once it has been answered.
 */
export function ChosenDateNotice({
  round,
  onLeave,
}: {
  round: RoundRow
  onLeave: () => void
}) {
  const { t, i18n } = useTranslation()
  const key = `covertcook.dateOk.${round.id}.${round.date_chosen_day}.${round.date_chosen_part}`
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(key) === '1')

  const { data: answers } = useQuery({
    queryKey: ['rounds', round.id, 'date-poll'],
    enabled: !!round.date_chosen_day,
    queryFn: () => getDatePoll(round.id),
  })

  if (!round.date_chosen_day || dismissed || !answers) return null
  const part = round.date_chosen_part ?? ALL_DAY
  const mine = answers.find((a) => a.is_me && a.day === round.date_chosen_day)
  const canMake = !!mine && (mine.parts & part) === part
  if (canMake) return null

  const day = new Date(`${round.date_chosen_day}T12:00:00`).toLocaleDateString(i18n.language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  return (
    <div className="paper stack datepoll__notice">
      <strong>{t('datePoll.notice.title', { day, part: t(`datePoll.parts.${part}`) })}</strong>
      <p style={{ margin: 0 }}>{t('datePoll.notice.body')}</p>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => {
            localStorage.setItem(key, '1')
            setDismissed(true)
          }}
        >
          {t('datePoll.notice.comeAnyway')}
        </button>
        <button type="button" className="secondary" onClick={onLeave}>
          {t('datePoll.notice.leave')}
        </button>
      </div>
    </div>
  )
}
