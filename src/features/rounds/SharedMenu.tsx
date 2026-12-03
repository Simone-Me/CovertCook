import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { getRoundDishes, MENU_NOT_SHARED } from '../../lib/rpc'

/**
 * The dishes already sent, named and unattributed.
 *
 * WHAT IT IS FOR, AND IT IS ONE THING. Three people writing a tiramisù. In
 * FREE mode nothing else prevents it and the table finds out at the buffet.
 *
 * WHAT IT DELIBERATELY IS NOT. Not a leaderboard of who has finished, not a
 * list of who is cooking what, not a preview of the recipes. Course and name,
 * which is all get_round_dishes returns (0087) — the server does not have a
 * mode where it would return more.
 *
 * WHERE IT LIVES. Inside the Menu envelope on the dinner's page, which is only
 * drawn when this reader may see it: everybody on a NAMES dinner, the
 * Executive Chef alone on a HOST one (0096). It used to sit inside "My
 * recipe", under the form, where nobody read it.
 *
 * Silent if the server refuses anyway: the RPC refuses rather than returning
 * nothing, so a closed menu and an empty one can be told apart, and a closed
 * one renders nothing at all rather than an empty heading.
 */
export function SharedMenu({
  roundId,
  shared,
  onlyYou = false,
  expected,
}: {
  roundId: string | undefined
  shared: boolean
  /** A HOST dinner, read by its host: say so, so nobody quotes it at the table. */
  onlyYou?: boolean
  /** How many dishes the table will end up with: one per chef, plus guests who sent theirs. */
  expected?: number
}) {
  const { t } = useTranslation()

  const { data, error } = useQuery({
    queryKey: ['rounds', roundId, 'shared-dishes'],
    // Not asked at all on a dinner that keeps its menu secret: the server
    // would only refuse, and a refusal is still a failed request in the log.
    enabled: !!roundId && shared,
    queryFn: () => getRoundDishes(roundId as string),
    retry: false,
    staleTime: 30 * 1000,
  })

  const closed = error instanceof Error && error.message === MENU_NOT_SHARED
  if (!shared || closed || !data) return null

  return (
    <div className="menucard">
      <p className="menucard__head">{t('rounds.sharedMenu.title')}</p>
      {data.length === 0 ? (
        <p className="menucard__note">{t('rounds.sharedMenu.nothingYet')}</p>
      ) : (
        <ul className="menucard__list">
          {data.map((d, i) => (
            <li key={`${d.course}-${d.dish_name}-${i}`} className="menucard__course">
              <span className="menucard__name">{d.dish_name}</span>
              <span className="menucard__course-kind">{t(`briefs.courseOption.${d.course}`)}</span>
            </li>
          ))}
        </ul>
      )}
      {/* The reason is for an empty menu. Once a dish is on it the table has
          understood, and what is useful instead is how many are still to come. */}
      {data.length === 0 ? (
        <p className="menucard__note">{t('rounds.sharedMenu.why')}</p>
      ) : (
        expected !== undefined &&
        expected > data.length && (
          <p className="menucard__note">
            <em>{t('rounds.sharedMenu.waiting', { count: expected - data.length })}</em>
          </p>
        )
      )}
      {onlyYou && <p className="menucard__note">{t('rounds.sharedMenu.onlyYou')}</p>}
    </div>
  )
}
