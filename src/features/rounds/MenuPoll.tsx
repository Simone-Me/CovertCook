import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import {
  castMenuPollVote,
  closeMenuPoll,
  setMenuPoll,
  type MenuPollOption,
  type MenuPollQuestion,
} from '../../lib/rpc'
import { useMenuPoll } from './useMenuPoll'

/**
 * THE SMALL VOTE OF A MENU COOKED TOGETHER (0126).
 *
 * Off until the Executive Chef opens it at the table: the best cook, the best
 * recipe or ingredient, or both. One choice each, changeable until it closes.
 * How many have voted is shown; how it is going is not, and who chose whom is
 * never sent by the server.
 */
function useRun(roundId: string) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run(action: () => Promise<unknown>) {
    setError(null)
    setBusy(true)
    try {
      await action()
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(t(`menuPoll.errors.${raw}`, { defaultValue: '' }) || raw || t('errors.generic'))
    } finally {
      // Also after a refusal: "it is closed" should be followed by the results.
      await queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'menu-poll'] })
      setBusy(false)
    }
  }
  return { run, busy, error }
}

/** The host's two switches, in the pass, on the day. */
export function MenuPollSwitch({ roundId }: { roundId: string }) {
  const { t } = useTranslation()
  const { data: poll } = useMenuPoll(roundId, true)
  const { run, busy, error } = useRun(roundId)
  if (!poll) return null
  const on = poll.cook || poll.dish

  return (
    <div className="stack">
      <span className="pass__section-title">{t('menuPoll.title')}</span>
      <p className="muted" style={{ margin: 0 }}>{t('menuPoll.hostHint')}</p>
      {error && <div className="error">{error}</div>}
      {([['cook', 'COOK'], ['dish', 'DISH']] as const).map(([key, question]) => (
        <label key={key} className="row menupoll__switch">
          <input
            type="checkbox"
            checked={poll[key]}
            disabled={busy || poll.closed}
            onChange={(e) =>
              void run(() =>
                setMenuPoll(
                  roundId,
                  key === 'cook' ? e.target.checked : poll.cook,
                  key === 'dish' ? e.target.checked : poll.dish,
                ),
              )
            }
          />
          <span>{t(`menuPoll.question.${question}`)}</span>
        </label>
      ))}
      {on && (
        <>
          <p style={{ margin: 0 }}>
            {poll.closed
              ? t('menuPoll.closedNote')
              : t('menuPoll.voted', { count: poll.voted, total: poll.eligible })}
          </p>
          <button
            type="button"
            className={poll.closed ? 'secondary' : ''}
            disabled={busy}
            onClick={() =>
              void run(() => (poll.closed ? setMenuPoll(roundId, poll.cook, poll.dish) : closeMenuPoll(roundId)))
            }
          >
            {t(poll.closed ? 'menuPoll.reopen' : 'menuPoll.close')}
          </button>
        </>
      )}
    </div>
  )
}

/** What everybody opens: the choices while it is open, the winners after. */
export function MenuPollPanel({ roundId }: { roundId: string }) {
  const { t } = useTranslation()
  const { data: poll } = useMenuPoll(roundId, true)
  const { run, busy, error } = useRun(roundId)
  if (!poll || !(poll.cook || poll.dish)) return null
  const questions = (['COOK', 'DISH'] as MenuPollQuestion[]).filter((q) => (q === 'COOK' ? poll.cook : poll.dish))

  const name = (o: MenuPollOption) => (
    <span className="menupoll__name">
      {o.label}
      {o.who && (
        <span className="muted menupoll__who">
          {t(o.kind === 'RECIPE' ? 'sharedMenu.by' : 'menuPoll.broughtBy', { name: o.who })}
        </span>
      )}
    </span>
  )

  return (
    <div className="stack menupoll">
      {error && <div className="error">{error}</div>}
      <p className="muted" style={{ margin: 0 }}>
        {poll.closed ? t('menuPoll.closedNote') : t('menuPoll.how')}
      </p>

      {questions.map((q) => {
        const options = poll.options.filter((o) => o.question === q)
        const top = Math.max(0, ...options.map((o) => o.votes ?? 0))
        const voted = options.filter((o) => o.votes).sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0))
        return (
          <fieldset key={q} className="menupoll__q">
            <legend>{t(`menuPoll.question.${q}`)}</legend>
            {poll.closed ? (
              voted.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>{t('menuPoll.noVotes')}</p>
              ) : (
                <ol className="menupoll__results">
                  {voted.map((o) => (
                    <li key={o.id} className={o.votes === top ? 'is-top' : ''}>
                      {name(o)}
                      <strong>{t('menuPoll.votes', { count: o.votes ?? 0 })}</strong>
                    </li>
                  ))}
                </ol>
              )
            ) : (
              options.map((o) => (
                <label key={o.id} className={`menupoll__option${o.own ? ' is-own' : ''}`}>
                  <input
                    type="radio"
                    name={`menupoll-${q}`}
                    checked={poll.mine[q] === o.id}
                    disabled={busy || o.own}
                    onChange={() => void run(() => castMenuPollVote(roundId, q, o.id))}
                  />
                  {name(o)}
                  {o.own && <span className="muted">{t(q === 'COOK' ? 'menuPoll.you' : 'menuPoll.yours')}</span>}
                </label>
              ))
            )}
          </fieldset>
        )
      })}

      {!poll.closed && (
        <p className="muted" style={{ margin: 0 }}>
          {t('menuPoll.voted', { count: poll.voted, total: poll.eligible })}
        </p>
      )}
    </div>
  )
}
