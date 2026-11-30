import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { ChoiceList } from '../../components/ChoiceList'
import { Fold } from '../../components/Fold'
import {
  DINNER_KINDS,
  setDatePoll,
  setDinnerKind,
  setFreeMessages,
  type DinnerKind,
} from '../../lib/rpc'
import type { RoundRow } from './hooks'

/**
 * THREE DECISIONS ABOUT THE EVENING ITSELF (0112–0114), in one place for both
 * screens that ask them: the creation form (controlled, nothing saved until
 * the dinner exists) and the settings page (each change saved as it is made).
 *
 *   - which kind of dinner: the secret chain, or a menu cooked together;
 *   - when: a date the host types later, or one the table decides;
 *   - how the fridge talks: phrases only, or free text too.
 */
export interface EveningValue {
  dinnerKind: DinnerKind
  datePoll: boolean
  /** Null: answers close once everybody has answered. Otherwise a local
   *  datetime string from <input type="datetime-local">. */
  datePollCloses: string | null
  freeMessages: boolean
}

export function EveningFolds({
  value,
  onChange,
  disabled = {},
}: {
  value: EveningValue
  onChange: (next: EveningValue) => void
  disabled?: { kind?: boolean; date?: boolean }
}) {
  const { t } = useTranslation()
  const closeMode = value.datePollCloses === null ? 'ALL' : 'DEADLINE'

  return (
    <>
      <Fold
        title={t('evening.kind.title')}
        hint={t('evening.kind.label')}
        aside={t(`evening.kind.${value.dinnerKind}`)}
      >
        <ChoiceList
          name="dinner-kind"
          value={value.dinnerKind}
          onChange={(v) => !disabled.kind && onChange({ ...value, dinnerKind: v as DinnerKind })}
          options={DINNER_KINDS.map((k) => ({
            value: k,
            label: t(`evening.kind.${k}`),
            hint: t(`evening.kind.${k}Hint`),
          }))}
        />
        {disabled.kind && <p className="muted">{t('evening.tooLate')}</p>}
      </Fold>

      <Fold
        title={t('evening.date.title')}
        hint={t('evening.date.label')}
        aside={t(value.datePoll ? 'evening.date.POLL' : 'evening.date.FIXED')}
      >
        <ChoiceList
          name="date-mode"
          value={value.datePoll ? 'POLL' : 'FIXED'}
          onChange={(v) => !disabled.date && onChange({ ...value, datePoll: v === 'POLL' })}
          options={(['FIXED', 'POLL'] as const).map((k) => ({
            value: k,
            label: t(`evening.date.${k}`),
            hint: t(`evening.date.${k}Hint`),
          }))}
        />
        {value.datePoll && (
          <div className="stack" style={{ marginTop: 8 }}>
            <span className="muted">{t('evening.date.closeLabel')}</span>
            <ChoiceList
              name="date-close"
              value={closeMode}
              onChange={(v) => {
                if (disabled.date) return
                if (v === 'ALL') onChange({ ...value, datePollCloses: null })
                else {
                  const in3 = new Date(Date.now() + 3 * 86400000)
                  in3.setMinutes(0, 0, 0)
                  const pad = (n: number) => `${n}`.padStart(2, '0')
                  const local = `${in3.getFullYear()}-${pad(in3.getMonth() + 1)}-${pad(in3.getDate())}T${pad(in3.getHours())}:00`
                  onChange({ ...value, datePollCloses: value.datePollCloses ?? local })
                }
              }}
              options={(['ALL', 'DEADLINE'] as const).map((k) => ({
                value: k,
                label: t(`evening.date.close${k}`),
              }))}
            />
            {closeMode === 'DEADLINE' && (
              <input
                type="datetime-local"
                aria-label={t('evening.date.closeDEADLINE')}
                disabled={disabled.date}
                value={value.datePollCloses ?? ''}
                onChange={(e) => onChange({ ...value, datePollCloses: e.target.value || null })}
              />
            )}
          </div>
        )}
        {disabled.date && <p className="muted">{t('evening.tooLate')}</p>}
      </Fold>

      <Fold
        title={t('evening.messages.title')}
        hint={t('evening.messages.label')}
        aside={t(value.freeMessages ? 'evening.messages.FREE' : 'evening.messages.PHRASES')}
      >
        <ChoiceList
          name="free-messages"
          value={value.freeMessages ? 'FREE' : 'PHRASES'}
          onChange={(v) => onChange({ ...value, freeMessages: v === 'FREE' })}
          options={(['PHRASES', 'FREE'] as const).map((k) => ({
            value: k,
            label: t(`evening.messages.${k}`),
            hint: t(`evening.messages.${k}Hint`),
          }))}
        />
      </Fold>
    </>
  )
}

/** Local datetime-local value → ISO, or null. */
export function closesToIso(local: string | null): string | null {
  if (!local) return null
  const d = new Date(local)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

function isoToLocal(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  const pad = (n: number) => `${n}`.padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The same three, on a dinner that exists: each change is saved at once. */
export function EveningSettings({ round }: { round: RoundRow }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [pendingCloses, setPendingCloses] = useState<string | null | undefined>(undefined)
  const beforeRoulette = ['DRAFT', 'OPEN', 'LOCKED'].includes(round.status)

  const value: EveningValue = {
    dinnerKind: round.dinner_kind,
    datePoll: round.date_poll,
    datePollCloses: pendingCloses !== undefined ? pendingCloses : isoToLocal(round.date_poll_closes_at),
    freeMessages: round.free_messages,
  }

  async function onChange(next: EveningValue) {
    setError(null)
    try {
      if (next.dinnerKind !== value.dinnerKind) await setDinnerKind(round.id, next.dinnerKind)
      if (next.freeMessages !== value.freeMessages) await setFreeMessages(round.id, next.freeMessages)
      if (next.datePoll !== value.datePoll || next.datePollCloses !== value.datePollCloses) {
        setPendingCloses(next.datePollCloses)
        // A deadline being typed is not saved until it is a whole date.
        if (next.datePollCloses === null || closesToIso(next.datePollCloses)) {
          await setDatePoll(round.id, next.datePoll, closesToIso(next.datePollCloses))
        }
      }
      await queryClient.invalidateQueries({ queryKey: ['rounds', round.id] })
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(t(`datePoll.errors.${raw}`, { defaultValue: '' }) || raw || t('errors.generic'))
    }
  }

  return (
    <section className="rules rules--group">
      <header className="rules__head">
        <h2 className="rules__title">{t('evening.group')}</h2>
      </header>
      {error && <div className="error">{error}</div>}
      <EveningFolds
        value={value}
        onChange={onChange}
        disabled={{ kind: !beforeRoulette, date: !beforeRoulette || !!round.date_chosen_day }}
      />
    </section>
  )
}
