import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { findProfanity } from '../../lib/profanity'
import {
  getHostNotices,
  postHostFreeNotice,
  postHostNotice,
  NOTICE_ALREADY_POSTED,
  type HostNotice,
} from '../../lib/rpc'

// The Executive Chef's own voice in the fridge (0119): one button, then a few
// ready-made notices and a line to type. Whatever is sent shows as a 📣 notice
// signed "Executive Chef", stays until deleted, and reaches every seat.
// Only rendered for the host; the server refuses everybody else anyway.
export function ExecutiveChefNotice({
  roundId,
  locale,
  onBeforeSend,
}: {
  roundId: string
  locale: string
  /** Lets the fridge scroll to the notice once it is up. */
  onBeforeSend?: () => void
}) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const rude = draft.trim() ? findProfanity(draft, { locale: i18n.language }) : null

  const { data: notices } = useQuery({
    queryKey: ['host-notices', locale],
    queryFn: () => getHostNotices(locale),
    enabled: open,
  })

  async function send(fn: () => Promise<unknown>) {
    setError(null)
    setSent(false)
    setBusy(true)
    try {
      onBeforeSend?.()
      await fn()
      setSent(true)
      setDraft('')
      await queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'board'] })
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(
        raw === NOTICE_ALREADY_POSTED
          ? t('alerts.errors.NOTICE_ALREADY_POSTED')
          : t(`board.errors.${raw}`, { defaultValue: '' }) || raw || t('errors.generic'),
      )
    } finally {
      setBusy(false)
    }
  }

  const sayReady = (key: HostNotice) => send(() => postHostNotice(roundId, key))

  function sayTyped(e: React.FormEvent) {
    e.preventDefault()
    const body = draft.trim()
    if (!body || rude) return
    void send(() => postHostFreeNotice(roundId, body))
  }

  if (!open) {
    return (
      <button
        type="button"
        className="secondary"
        onClick={() => {
          setOpen(true)
          setSent(false)
        }}
      >
        📣 {t('board.host.open')}
      </button>
    )
  }

  return (
    <div className="card stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>📣 {t('board.host.title')}</strong>
        <button
          type="button"
          className="chat-act"
          title={t('actions.close')}
          aria-label={t('actions.close')}
          onClick={() => setOpen(false)}
        >
          ×
        </button>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        {t('board.host.help')}
      </p>

      {error && <div className="error">{error}</div>}
      {sent && <p className="notice">{t('board.host.sent')}</p>}

      <div className="stack">
        {(notices ?? []).map((n) => (
          <button
            key={n.template_key}
            type="button"
            className="secondary"
            style={{ textAlign: 'left' }}
            disabled={busy}
            onClick={() => sayReady(n.template_key)}
          >
            {n.body}
          </button>
        ))}
      </div>

      <form className="fridge-write" onSubmit={sayTyped}>
        <label htmlFor="fridge-host" className="visually-hidden">
          {t('board.host.placeholder')}
        </label>
        <textarea
          id="fridge-host"
          rows={2}
          maxLength={280}
          value={draft}
          placeholder={t('board.host.placeholder')}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" disabled={busy || !draft.trim() || !!rude}>
          {t('chat.send')}
        </button>
        {rude && <p className="fridge-write__warn">{t('errors.profanity', { word: rude })}</p>}
      </form>
    </div>
  )
}
