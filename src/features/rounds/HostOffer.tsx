import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../lib/auth'
import { ChoiceList } from '../../components/ChoiceList'
import { InlineConfirm } from '../../components/InlineConfirm'
import {
  answerHostOffer,
  getHostOffer,
  getMyHostOffers,
  listTableChefs,
  offerHost,
  withdrawHostOffer,
} from '../../lib/rpc'

/**
 * THE HAT, OFFERED (0124).
 *
 * In the danger zone, because an accepted offer cannot be taken back: the new
 * Executive Chef would have to offer it in turn. The list is people by their
 * own names, never seats, so choosing one tells the host nothing about who is
 * behind which code name.
 */
export function HandOverHost({ roundId }: { roundId: string }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: offer } = useQuery({
    queryKey: ['rounds', roundId, 'host-offer'],
    queryFn: () => getHostOffer(roundId),
    refetchInterval: 20000,
  })
  const { data: chefs } = useQuery({
    queryKey: ['rounds', roundId, 'table-chefs'],
    enabled: picking,
    queryFn: () => listTableChefs(roundId),
  })
  const pickedName = chefs?.find((c) => c.profile_id === picked)?.real_name

  async function run(action: () => Promise<unknown>) {
    setError(null)
    setBusy(true)
    try {
      await action()
      setPicking(false)
      setPicked('')
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(t(`rounds.handOver.errors.${raw}`, { defaultValue: raw || t('errors.generic') }))
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'host-offer'] })
      setBusy(false)
    }
  }

  if (offer && !offer.declined) {
    return (
      <div className="stack">
        <p style={{ margin: 0 }}>{t('rounds.handOver.waiting', { name: offer.to_name })}</p>
        {error && <div className="error">{error}</div>}
        <button type="button" className="secondary" disabled={busy} onClick={() => run(() => withdrawHostOffer(roundId))}>
          {t('rounds.handOver.withdraw')}
        </button>
      </div>
    )
  }

  return (
    <div className="stack">
      {offer?.declined && <p style={{ margin: 0 }}>{t('rounds.handOver.declined', { name: offer.to_name })}</p>}
      {error && <div className="error">{error}</div>}
      {!picking ? (
        <button type="button" className="secondary" onClick={() => setPicking(true)}>
          {t('rounds.handOver.open')}
        </button>
      ) : chefs?.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>{t('rounds.handOver.alone')}</p>
      ) : (
        <>
          <p style={{ margin: 0 }}>{t('rounds.handOver.who')}</p>
          <ChoiceList
            name="hand-over"
            value={picked}
            onChange={setPicked}
            options={(chefs ?? []).map((c) => ({ value: c.profile_id, label: c.real_name }))}
          />
          {picked ? (
            <InlineConfirm
              title={t('rounds.handOver.confirmTitle', { name: pickedName })}
              confirmLabel={t('rounds.handOver.confirm')}
              busy={busy}
              onConfirm={() => run(() => offerHost(roundId, picked))}
              onCancel={() => {
                setPicked('')
                setPicking(false)
              }}
            >
              <p className="confirmbox__why">{t('rounds.handOver.why', { name: pickedName })}</p>
            </InlineConfirm>
          ) : (
            <button type="button" className="secondary" onClick={() => setPicking(false)}>
              {t('actions.cancel')}
            </button>
          )}
        </>
      )}
    </div>
  )
}

/**
 * The same offer, seen by the person it is made to: on the dinner's page and
 * on the list of dinners, so it is found without the notification. Says what
 * changes before asking — above all that the role is public.
 */
export function HostOffersForMe({ roundId }: { roundId?: string }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: offers } = useQuery({
    queryKey: ['host-offers', profile?.id],
    enabled: !!profile?.id,
    queryFn: getMyHostOffers,
    refetchInterval: 60000,
  })
  const shown = (offers ?? []).filter((o) => !roundId || o.round_id === roundId)

  async function onAnswer(id: string, accept: boolean) {
    setError(null)
    setBusy(true)
    try {
      await answerHostOffer(id, accept)
      if (accept) {
        await queryClient.invalidateQueries({ queryKey: ['rounds'] })
        navigate(`/rounds/${id}`)
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(t(`rounds.handOver.errors.${raw}`, { defaultValue: raw || t('errors.generic') }))
    } finally {
      // Refused as "withdrawn" too: the card must not stay to be pressed again.
      await queryClient.invalidateQueries({ queryKey: ['host-offers'] })
      setBusy(false)
    }
  }

  return (
    <>
      {error && <div className="error">{error}</div>}
      {shown.map((o) => (
        <div key={o.round_id} className="paper stack">
          <strong>{t('rounds.handOver.asked', { name: o.from_name })}</strong>
          {!roundId && (
            <span>
              {o.accent_emoji} {o.round_name}
            </span>
          )}
          <p className="muted" style={{ margin: 0 }}>{t('rounds.handOver.askedWhy')}</p>
          <div className="row">
            <button type="button" disabled={busy} onClick={() => onAnswer(o.round_id, true)}>
              {t('rounds.handOver.accept')}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => onAnswer(o.round_id, false)}>
              {t('rounds.handOver.decline')}
            </button>
          </div>
        </div>
      ))}
    </>
  )
}
