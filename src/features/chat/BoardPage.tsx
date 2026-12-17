import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BackToTable } from '../../components/BackToTable'
import { Fold } from '../../components/Fold'
import { ChatThread } from './ChatThread'
import { FridgeBoard } from './FridgeBoard'
import {
  getBoardUnread,
  getMyAssignment,
  getMyBriefOffers,
  getUnreadCount,
  pickChosenBrief,
  ROUND_PHASE_ORDER,
} from '../../lib/rpc'
import { useRound } from '../rounds/hooks'

// Two different things, and now two folds rather than one long scroll.
//
// The Fridge is public and glanceable: the whole table, canned cheerful
// phrases, nobody attributable. Your Chef is the opposite — two private
// conversations with exactly two people, and it is where a question actually
// gets answered. Stacking them open meant the private threads were always
// below the fold, at the bottom of a board that grows all evening.
//
// Still no tabs: on a phone a tab hides half the screen behind a control
// people don't notice. A triangle says there is more under it.
export function BoardPage() {
  const { t } = useTranslation()
  const { roundId } = useParams()

  // The two threads: one with the chef you write for, one with the chef who
  // writes for you. Both exist only once the roulette has run.
  const { data: round } = useRound(roundId)
  const dealt = !!round && ROUND_PHASE_ORDER.indexOf(round.status) >= ROUND_PHASE_ORDER.indexOf('ASSIGNED')
  // A menu cooked together has no roulette, so no private threads either (0114).
  const shared = round?.dinner_kind === 'SHARED_MENU'

  const { data: assignment } = useQuery({
    queryKey: ['rounds', roundId, 'my-assignment'],
    enabled: !!roundId && dealt,
    queryFn: () => getMyAssignment(roundId as string),
  })

  const { data: myBrief } = useQuery({
    // One key, one shape (see the note above the same query in
    // RoundHomePage). CookViewPage holds this exact key with the array, and a
    // fetcher here that returned a single row put an object in the cache for
    // it to call .filter() on — a throw during render, which is a blank page.
    // The row this screen wants is picked from the array instead.
    queryKey: ['rounds', roundId, 'my-brief'],
    enabled: !!roundId && dealt,
    queryFn: () => getMyBriefOffers(roundId as string).catch(() => []),
    select: pickChosenBrief,
  })

  // How many arrived since the last visit, beside each fold. Taken once, on
  // the way in: both counts drop to zero the moment the page marks them read,
  // and a number that vanishes as it is read tells nobody anything.
  const fridgeNew = useFirst(
    useQuery({
      queryKey: ['rounds', roundId, 'board-unread'],
      enabled: !!roundId,
      queryFn: () => getBoardUnread(roundId as string),
    }).data,
  )
  const chefNew = useFirst(
    useQuery({
      queryKey: ['rounds', roundId, 'unread'],
      enabled: !!roundId,
      queryFn: () => getUnreadCount(roundId as string),
    }).data,
  )
  const badge = (n: number | undefined) =>
    n ? <span className="newcount">{t('chat.newCount', { count: n })}</span> : undefined

  if (!roundId) return null

  return (
    <div className="stack sheet">
      <BackToTable />
      <h1>{t('board.pageTitle')}</h1>

      <Fold title={t('board.fridge')} hint={t('board.help')} aside={badge(fridgeNew)} defaultOpen>
        <FridgeBoard roundId={roundId} isDinnerDay={round?.status === 'DINNER'} />
      </Fold>

      {/* The fridge opens with your seat (0123); these two wait for the
          roulette, and say so rather than opening on nothing. */}
      {round && !dealt && !shared && <Fold title={t('board.yourChef')} locked={t('board.yourChefWaiting')} />}

      {dealt && !shared && (
      <Fold title={t('board.yourChef')} hint={t('board.yourChefHelp')} aside={badge(chefNew)} defaultOpen={!!chefNew}>
        {/* Two conversations that look alike and are not alike: one is with
            the chef you are writing FOR, the other with the chef writing for
            you. Stacked under two plain headings they blurred together, so
            each gets its own case with its own name on the lid. */}
        {assignment && (
          <section className="threadbox threadbox--order">
            <header className="threadbox__lid">
              {/* The real name where the round hands one over — an OPEN
                  dinner, or a SPY host reading their own thread (0073).
                  get_my_assignment decides that; here it is simply printed
                  when it arrives. */}
              <span className="threadbox__who">
                {assignment.cook_display_name ?? assignment.cook_secret_name}
              </span>
              <span className="threadbox__what">{t('board.myOrder')}</span>
            </header>
            <ChatThread
            pairingId={assignment.pairing_id}
            roundId={roundId}
            side="order"
            otherName={assignment.cook_display_name ?? assignment.cook_secret_name}
          />
          </section>
        )}

        {myBrief && (
          <section className="threadbox threadbox--dish">
            <header className="threadbox__lid">
              {/* Covered on an ANONYMOUS dinner that is still running, and
                  named where the round hands the name over — an OPEN table, a
                  SPY Executive Chef, or an evening already over. 0081 wired
                  get_my_brief to the same rule the other five readers use; it
                  was the one screen still covering the author for the one
                  person entitled to read it. The bar is still covering a
                  placeholder rather than a name held back in the browser,
                  which is the only way .redact is allowed to be used. */}
              {myBrief.sender_display_name ? (
                <span className="threadbox__who">{myBrief.sender_display_name}</span>
              ) : (
                <span className="redact threadbox__who">{t('rounds.chefCovered')}</span>
              )}
              <span className="threadbox__what">{t('board.myDish')}</span>
            </header>
            <ChatThread
            pairingId={myBrief.pairing_id}
            roundId={roundId}
            side="dish"
            otherName={myBrief.sender_display_name}
          />
          </section>
        )}

        {!assignment && !myBrief && <p className="muted">{t('rounds.waiting.assignment')}</p>}
      </Fold>
      )}
    </div>
  )
}

/** The first value a query settles on, kept for the life of the page. */
function useFirst<T>(value: T | undefined): T | undefined {
  const [first, setFirst] = useState<T | undefined>(undefined)
  useEffect(() => {
    if (first === undefined && value !== undefined) setFirst(value)
  }, [first, value])
  return first
}
