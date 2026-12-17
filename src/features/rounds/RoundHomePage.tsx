import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { useRound, useRoundMembers } from './hooks'
import { useMenuPoll } from './useMenuPoll'
import { RoundProgress } from './RoundProgress'
import { MyWarnings } from './MyWarnings'
import { HostOffersForMe } from './HostOffer'
import { costChoiceOf } from '../../lib/roundSetup'
import { fromCents, getChain, roundDeletesAt, setMyGuest } from '../../lib/rpc'
import { tableThemeClass } from '../../lib/themes'
import { Envelope } from './Envelope'
import { SharedMenu } from './SharedMenu'
import { ExclusionsPanel } from './ExclusionsPanel'
import { MenuVisibilityPanel } from './MenuVisibilityPanel'
import { CutleryLink } from '../../components/CutleryLink'
import { FilRougeLine } from './FilRougeLine'
import { CopyButton } from '../../components/CopyButton'
import { Icon } from '../../components/Icon'
import { InlineConfirm } from '../../components/InlineConfirm'
import { TurnBackRow } from '../../components/TurnBack'
import { ChoiceList } from '../../components/ChoiceList'
import { RoundProNotice } from '../pro/ProNotices'
import { RemoveChef } from './RemoveChef'
import { HostPass, PassNote } from './HostAction'
import { DinnerCountdown } from './DinnerCountdown'
import { MenuPanel } from './MenuPanel'
import { DraftChanges } from './DraftChanges'
import { InfoCorner } from '../../components/InfoCorner'
import { VoteCountdown } from '../vote/VoteCountdown'
import { DietaryPanelGrid } from './DietaryPanelGrid'
import { CostsPanel } from './CostsPanel'
import { ChosenDateNotice, DatePollPanel } from './DatePollPanel'
import { SharedMenuPanel } from './SharedMenuPanel'
import { MenuPollPanel, MenuPollSwitch } from './MenuPoll'
import {
  accessAdmitsCode,
  accessAdmitsInvites,
  advancePhase,
  cancelLeaveRequest,
  leaveRound,
  notifyApproved,
  notifyRoundPhase,
  approveMember,
  rejectMember,
  removeMember,
  REMOVE_REQUIRES_CONFIRMATION,
  assignmentExists,
  generateAssignment,
  getAssignmentState,
  clearAssignment,
  BRIEFS_EXIST,
  nextPhaseFor,
  getDietaryPanel,
  getPendingMembers,
  getBoardUnread,
  getRoundProgress,
  getMyBriefDrafts,
  getUnreadCount,
  getVoteProgress,
  inviteMember,
  listRoundPeople,
  publishResults,
  setVotingDeadline,
  setVotingMode,
  closeVotingIfComplete,
  DEADLINE_ALREADY_SET,
  skipVoting,
  type DeadlineMinutes,
  NO_SUCH_CHEF,
  NOT_BY_INVITATION,
  ROUND_PHASE_ORDER,
  type RemovalMode,
  type VotingMode,
} from '../../lib/rpc'

type OpenDrawer = 'chefs' | 'allergies' | 'info' | 'costs' | 'menu' | 'when' | 'sharedMenu' | 'menuPoll' | null

// The same order the creation form asks in, so a host meets the four choices
// laid out the way they first met them.
const PASS_VOTING_ORDER: VotingMode[] = ['MANUAL', 'LIVE', 'TIMED', 'DISABLED']

// The two marks the Messages envelope can carry, in rank order — see
// messageMark below for which wins.

export function RoundHomePage() {
  const { t } = useTranslation()
  const { roundId } = useParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const queryClient = useQueryClient()

  const { data: round, isLoading: roundLoading } = useRound(roundId)
  const { data: members, error: membersError } = useRoundMembers(roundId)
  const [error, setError] = useState<string | null>(null)
  // Said beside the button that caused it: at the top of the page it was a
  // sentence nobody scrolled back up to read.
  const [advanceError, setAdvanceError] = useState<string | null>(null)
  const [leaveConfirm, setLeaveConfirm] = useState(false)
  // The bananas appear only once the Executive Chef has asked for them.
  const [removeMode, setRemoveMode] = useState(false)
  const [leaveBusy, setLeaveBusy] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [inviteName, setInviteName] = useState('')
  const [inviteNote, setInviteNote] = useState<string | null>(null)
  const [inviting, setInviting] = useState(false)
  const [open, setOpen] = useState<OpenDrawer>(null)
  // Two decisions that used to be browser dialogs. Both are held here and
  // answered on the page, beside the control that raised them.
  const [rerollAsk, setRerollAsk] = useState(false)
  // The turning arrow on the pass, armed. Going back on the voting method
  // chosen weeks ago at creation is exactly the kind of decision the arrow
  // exists for: offered, never one tap away.
  const [reVoting, setReVoting] = useState(false)
  const [removeAsk, setRemoveAsk] = useState<{ memberId: string; mode: RemovalMode } | null>(null)

  const { data: dietaryPanel } = useQuery({
    queryKey: ['rounds', roundId, 'dietary-panel'],
    enabled: !!roundId,
    queryFn: () => getDietaryPanel(roundId as string),
  })

  // Only a head-count of who is in nobody's loop; the names never leave the
  // chain page, behind its reveal.
  const { data: chainLinks } = useQuery({
    queryKey: ['rounds', roundId, 'chain-count'],
    enabled:
      !!roundId &&
      !!round &&
      round.host_id === profile?.id &&
      ROUND_PHASE_ORDER.indexOf(round.status) >= ROUND_PHASE_ORDER.indexOf('ASSIGNED') &&
      ROUND_PHASE_ORDER.indexOf(round.status) < ROUND_PHASE_ORDER.indexOf('RESULTS'),
    queryFn: () => getChain(roundId as string),
  })

  // Your own recipe, not the table's tally. The envelope used to read
  // "1 / 3" — a number about everyone else, on the one drawer that is
  // entirely about you, so it looked like a score you were losing.
  //
  // THE FETCHER HERE HAS TO BE THE ONE THE EDITOR USES, not the convenience
  // wrapper that returns the first row. React Query caches by key, not by
  // function: this key held a single object while BriefEditorPage's copy of it
  // expected the array, so opening this page and then the editor handed the
  // editor an object to call .find() on — a throw during render, and with no
  // error boundary above it React unmounted the whole application. A white
  // page, nothing in it, F5 the only way out. One key, one shape; the first
  // row is picked here, where only this page wants it.
  const { data: myBrief } = useQuery({
    queryKey: ['rounds', roundId, 'my-brief-draft'],
    enabled: !!roundId && ROUND_PHASE_ORDER.indexOf(round?.status ?? 'DRAFT') >= ROUND_PHASE_ORDER.indexOf('ASSIGNED'),
    queryFn: () => getMyBriefDrafts(roundId as string),
    select: (rows) => rows[0] ?? null,
  })

  const { data: hasAssignment } = useQuery({
    queryKey: ['rounds', roundId, 'assignment-exists'],
    enabled: !!roundId && round?.status === 'LOCKED',
    queryFn: () => assignmentExists(roundId as string),
  })

  // Whether the roulette still matches the table, and what dealing again
  // would cost — read before the host confirms, never after (0116).
  const { data: assignmentState } = useQuery({
    queryKey: ['rounds', roundId, 'assignment-state'],
    enabled: !!roundId && round?.status === 'LOCKED' && round.host_id === profile?.id && !!hasAssignment,
    queryFn: () => getAssignmentState(roundId as string),
  })

  const { data: pendingMembers } = useQuery({
    queryKey: ['rounds', roundId, 'pending-members'],
    enabled: !!roundId && !!round && round.host_id === profile?.id,
    queryFn: () => getPendingMembers(roundId as string),
  })

  // Counts only, never contents — the Executive Chef needs to know when
  // everyone has finished, not what anyone chose (0024).
  const { data: voteProgress } = useQuery({
    queryKey: ['rounds', roundId, 'vote-progress'],
    enabled: !!roundId && !!round && round.host_id === profile?.id && round.status === 'VOTING',
    queryFn: () => getVoteProgress(roundId as string),
    refetchInterval: 10000,
  })

  // How far the table has got with its recipes. Back after the "1 / 3" on the
  // My recipe envelope was replaced by a glyph: the tally was the wrong thing
  // on a personal drawer, but it is exactly the right thing on the pass.
  const { data: progress } = useQuery({
    queryKey: ['rounds', roundId, 'progress'],
    enabled: !!roundId && !!round && round.status === 'ASSIGNED',
    queryFn: () => getRoundProgress(roundId as string),
    refetchInterval: 30000,
  })

  // The fridge half of the Messages mark. Chef outranks fridge, so this is
  // only ever consulted when no chef is waiting — see messageMark below.
  // From the first day: the fridge opens with the seat (0123).
  const { data: boardUnread } = useQuery({
    queryKey: ['rounds', roundId, 'board-unread'],
    enabled: !!roundId && !!round,
    queryFn: () => getBoardUnread(roundId as string),
    refetchInterval: 30000,
  })

  const { data: menuPoll } = useMenuPoll(
    roundId,
    round?.dinner_kind === 'SHARED_MENU' &&
      ROUND_PHASE_ORDER.indexOf(round.status) >= ROUND_PHASE_ORDER.indexOf('DINNER'),
  )

  // Ends a vote that is already over. Runs for everyone in the round, not the
  // host alone, and the RPC does nothing unless every eligible member has
  // actually voted — so the last person to vote does not have to go and find
  // the host to stop the waiting (0043).
  useQuery({
    queryKey: ['rounds', roundId, 'vote-autoclose'],
    enabled: !!roundId && !!round && round.status === 'VOTING' && round.voting_mode !== 'MANUAL',
    queryFn: async () => {
      const closed = await closeVotingIfComplete(roundId as string)
      if (closed) await queryClient.invalidateQueries({ queryKey: ['rounds', roundId] })
      return closed
    },
    refetchInterval: 15000,
  })

  // Source for the Messaggi badge. Only once there is a chain to talk
  // across — before that there are no threads to be unread (0022).
  const { data: unread } = useQuery({
    queryKey: ['rounds', roundId, 'unread'],
    enabled: !!roundId && !!round && ROUND_PHASE_ORDER.indexOf(round.status) >= ROUND_PHASE_ORDER.indexOf('ASSIGNED'),
    queryFn: () => getUnreadCount(roundId as string),
    refetchInterval: 30000,
  })

  // The Executive Chef is the one person at this table who is not anonymous:
  // The design has them standing apart from the pseudonyms, the roster
  // already marks which seat is theirs, and organising is a public act. So the
  // roster names them — and names nobody else.
  const { data: hostName } = useQuery({
    queryKey: ['profiles', round?.host_id],
    enabled: !!round?.host_id,
    queryFn: async () => {
      const { data } = await supabase
        .from('profiles')
        .select('display_name')
        .eq('id', round?.host_id as string)
        .maybeSingle()
      return (data?.display_name as string | undefined) ?? null
    },
  })

  // Who is really at the table, for the Executive Chef, under the info mark
  // of the chefs' drawer. Names only, from list_round_people (0053), which
  // carries no pseudonym; shuffled here as well, so that neither the order
  // of arrival nor the order of the seats above can pair a name to a seat.
  const hostHere = !!round && round.host_id === profile?.id
  const { data: people } = useQuery({
    queryKey: ['rounds', roundId, 'people'],
    enabled: !!roundId && hostHere && removeMode && open === 'chefs',
    queryFn: () => listRoundPeople(roundId as string),
  })
  const shuffledPeople = useMemo(() => {
    const names = (people ?? []).map((p) => p.display_name).filter(Boolean)
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[names[i], names[j]] = [names[j], names[i]]
    }
    return names
  }, [people])

  // 0051 made the round row readable to somebody who left it, so that it could
  // sit in their archive — which also made this page reachable by URL, by the
  // back button, or by a link somebody still had open. Everything inside
  // refuses a former member, so the roster call comes back 42501 and the page
  // used to render around a hole. It says what happened instead.
  const notAMember =
    membersError instanceof Error && /not a member of this round/i.test(membersError.message)

  if (notAMember) {
    return (
      <div className="stack sheet">
        <h1>{round?.name ?? t('rounds.myRounds')}</h1>
        <p className="muted">{t('rounds.left.noLongerIn')}</p>
        <Link to="/">
          <button type="button">{t('rounds.myRounds')}</button>
        </Link>
      </div>
    )
  }

  if (roundLoading || !round) return <p className="muted">…</p>

  // A dinner that has been archived or cancelled is a record (0054): the
  // database refuses every write to it, so the host's controls would only lead
  // to an error. Folding that into isHost turns the whole page read-only in
  // one line — the Executive Chef keeps the title and loses the powers, which
  // is what being over means.
  const frozen = round.status === 'ARCHIVED' || round.status === 'CANCELLED'
  // Only a finished dinner has a date; a live one has nothing to count down.
  const deletesAt = roundDeletesAt(round.finished_at)
  const isHost = round.host_id === profile?.id && !frozen


  // Your own seat in this round, which the roster query already knows about.
  const myMembership = members?.find((m) => m.profile_id === profile?.id)
  const leaveIsFree = ['DRAFT', 'OPEN', 'LOCKED'].includes(round.status)
  const leaveAsked = !!myMembership?.removal_requested_at
  const isFinished = ['RESULTS', 'ARCHIVED', 'CANCELLED'].includes(round.status)

  async function onLeave() {
    if (!roundId) return
    setLeaveBusy(true)
    try {
      const outcome = await leaveRound(roundId)
      setLeaveConfirm(false)
      // Walking out means this round is no longer one of yours: the list has
      // to be re-read, or you are left looking at a dinner you have left.
      await queryClient.invalidateQueries({ queryKey: ['rounds'] })
      // The confirmation belongs on the page you land on, not the one you are
      // leaving: this page unmounts in the same tick.
      if (outcome === 'LEFT') {
        navigate('/', { replace: true, state: { leftRound: round?.name } })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'))
    } finally {
      setLeaveBusy(false)
    }
  }

  async function onCancelLeave() {
    if (!roundId) return
    setLeaveBusy(true)
    try {
      await cancelLeaveRequest(roundId)
      await queryClient.invalidateQueries({ queryKey: ['rounds'] })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'))
    } finally {
      setLeaveBusy(false)
    }
  }
  const pendingById = new Map((pendingMembers ?? []).map((p) => [p.member_id, p]))
  const phaseIdx = ROUND_PHASE_ORDER.indexOf(round.status)
  const assigned = phaseIdx >= ROUND_PHASE_ORDER.indexOf('ASSIGNED')
  // A menu cooked together has no roulette (0114): LOCKED goes straight to
  // the dinner, and the server agrees.
  const shared = round.dinner_kind === 'SHARED_MENU'
  const plainNext = nextPhaseFor(round.status, round.voting_enabled)
  const nextPhase = shared && plainNext === 'ASSIGNED' ? 'DINNER' : plainNext
  // The date the table is still deciding holds back the roulette (or, shared,
  // the dinner): the chain is built from who is coming (0113).
  const dateOpen = round.date_poll && !round.date_chosen_day
  const shareLink = `${import.meta.env.VITE_APP_BASE_URL}/join?code=${round.join_code}`
  const activeMembers = members?.filter((m) => m.status === 'ACTIVE') ?? []
  const activeApprovedCount = activeMembers.filter((m) => m.approved).length
  const guestCount = activeMembers.filter((m) => m.approved && m.is_guest).length
  const inChainIds = new Set(chainLinks?.flatMap((l) => [l.sender_member_id, l.cook_member_id]) ?? [])
  const missingFromChain = chainLinks
    ? activeMembers.filter((m) => m.approved && !m.is_guest && !inChainIds.has(m.id)).length
    : 0

  const chefLine =
    guestCount > 0
      ? `${t('rounds.chefCount', { count: activeApprovedCount - guestCount })}, ${t('rounds.guestCount', { count: guestCount })}`
      : t('rounds.chefCount', { count: activeApprovedCount })
  const rosterMeta = hostName
    ? `${chefLine} — ${t('rounds.executiveChef')} : ${hostName}`
    : chefLine
  const pendingCount = pendingMembers?.length ?? 0
  // An Executive Chef cannot become a guest, but a guest can be handed the
  // role (0124) and may still step back out of being one.
  const canBeGuest =
    (!isHost || !!myMembership?.is_guest) && myMembership?.status === 'ACTIVE' && round.status === 'OPEN' && (round.guests_allowed || myMembership.is_guest)

  // While the door is open the server sends no names but your own (0032), so
  // the list is seats rather than people. Everyone is uncovered at the same
  // instant when the round locks — see "Quando si scoprono i chef" in
  // docs/DESIGN.md for why arrival order is the thing being hidden.
  // …except on an OPEN dinner, which has no pseudonyms to reveal: the names
  // are already everybody's own, so there is nothing for the bar to cover and
  // saying "they'll be uncovered when sign-ups close" would be a promise about
  // a thing that is not happening.
  const rosterCovered =
    round.anonymity !== 'OPEN' && (round.status === 'DRAFT' || round.status === 'OPEN')

  // Read in the dinner's timezone, not the reader's: a guest flying in wants
  // the time they have to be at the door, not what their own phone calls that
  // instant. Hours and minutes only — no dinner ever started at a second past
  // the hour, and printing one invites the question of how precise this is.
  const when = round.dinner_at
    ? {
        date: new Date(round.dinner_at).toLocaleDateString(profile?.locale ?? 'en', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          timeZone: round.timezone,
        }),
        time: new Date(round.dinner_at).toLocaleTimeString(profile?.locale ?? 'en', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: round.timezone,
        }),
      }
    : null

  // One envelope, one mark, so it has to choose. A chef writing to you
  // personally always outranks the table being cheerful in the fridge — the
  // chef stays even when new fridge lines land on top of it. Only when
  // nobody has written to you does the fridge get the envelope.
  //
  // Beside the icon, the red count every other envelope carries: everything
  // new behind this flap, chef and fridge together, since one tap opens both.
  const newMessages = (unread ?? 0) + (boardUnread ?? 0)
  const messageMark =
    newMessages > 0 ? (
      <>
        <Icon name={unread && unread > 0 ? 'chefWrote' : 'fridge'} size={18} />
        <span className="env__pip">{newMessages > 99 ? '99+' : newMessages}</span>
      </>
    ) : undefined

  // Three states, one glyph each: nothing written, saved but still yours,
  // gone to the cook. A draft counts as started only if something is
  // actually in it — an empty row saved by accident isn't progress.
  const briefState = !myBrief
    ? 'blank'
    : myBrief.status === 'SUBMITTED'
      ? 'sent'
      : myBrief.dish_name.trim() || myBrief.procedure.trim() || myBrief.ingredients.length > 0
        ? 'draft'
        : 'blank'

  const nextBlockedReason =
    dateOpen && nextPhase === (shared ? 'DINNER' : 'ASSIGNED')
      ? t('datePoll.mustConfirm')
      : round.status === 'LOCKED' && nextPhase === 'ASSIGNED' && !hasAssignment
        ? t('rounds.assignment.needed')
        : null

  // One reason per envelope for why it can't be opened yet, so a dimmed
  // drawer explains itself instead of just being unavailable.
  const waitBrief = !assigned && !shared ? t('rounds.waiting.assignment') : undefined
  // The fridge needs a seat and nothing else (0123); the private threads
  // inside wait for the roulette by themselves.
  const waitMessages = !isHost && !myMembership?.approved ? t('rounds.waiting.approval') : undefined
  // A recipe now lands the moment its author submits it (0035), so the drawer
  // opens as soon as the roulette has run. Waiting for BRIEFS_CLOSED here was
  // the last place still holding recipes back a whole phase — the server had
  // already stopped doing it.
  const waitRecipe = !assigned ? t('rounds.waiting.assignment') : undefined
  const waitVote =
    phaseIdx < ROUND_PHASE_ORDER.indexOf('VOTING') ? t('rounds.waiting.vote') : undefined

  const resultsOpen = phaseIdx >= ROUND_PHASE_ORDER.indexOf('RESULTS')
  const menuShown =
    assigned &&
    phaseIdx <= ROUND_PHASE_ORDER.indexOf('DINNER') &&
    (round.menu_visibility === 'NAMES' || (round.menu_visibility === 'HOST' && round.host_id === profile?.id))

  /**
   * Whether the table can already read the results, asked the way the server
   * asks it — `results_are_public` in SQL (0024). `get_results` refuses
   * everybody but the host until this is true, so this is the question that
   * decides whether the host is still holding something.
   *
   * IT USED TO BE `voting_mode === 'LIVE'`, and that is where a hand-counted
   * dinner lost its evening. A MANUAL round never publishes itself: the host
   * counted the hands at the table, the app showed the results to the host —
   * who bypasses the gate — and refused them to everybody else, with the one
   * control that would have opened them rendered only for LIVE rounds. Nobody
   * was told, because from the host's screen it looked finished. TIMED had the
   * same hole from the other side: a vote that closes early because everyone
   * has voted (0043) reaches RESULTS with its deadline still in the future.
   *
   * Kept in step with the SQL by hand, which is the cost of not asking the
   * database — worth it here because the answer is four columns the round row
   * already carries, and the alternative is a round-trip on every screen.
   */
  const resultsShared =
    round.results_published_at !== null ||
    round.voting_mode === 'DISABLED' ||
    round.status === 'ARCHIVED' ||
    (round.voting_mode === 'TIMED' &&
      round.voting_closes_at !== null &&
      new Date(round.voting_closes_at) <= new Date())

  // The pass opens by itself only when the round is genuinely stuck on the
  // Executive Chef — an empty table, a menu that doesn't add up, a roulette
  // not yet spun, a dinner with no vote opened, results nobody has been
  // told. Anything else and it stays folded.
  const passWaiting =
    isHost &&
    ((round.status === 'OPEN' && activeApprovedCount < 3) ||
      (round.status === 'LOCKED' && !hasAssignment && !shared) ||
      (dateOpen && ['DRAFT', 'OPEN', 'LOCKED'].includes(round.status)) ||
      round.status === 'DINNER' ||
      (resultsOpen && !resultsShared))

  function toggle(which: Exclude<OpenDrawer, null>) {
    setOpen((cur) => (cur === which ? null : which))
  }

  async function onAdvance() {
    if (!nextPhase || !roundId) return
    setAdvanceError(null)
    try {
      await advancePhase(roundId, nextPhase)
      void notifyRoundPhase(roundId, nextPhase)
      queryClient.invalidateQueries({ queryKey: ['rounds', roundId] })
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      const slots = raw.match(/slot count \((\d+)\) must equal active player count \((\d+)\)/)
      setAdvanceError(
        raw.includes('DATE_NOT_CHOSEN')
          ? t('datePoll.mustConfirm')
          : raw.includes('need at least 2')
          ? t('sharedMenu.tooFew')
          : raw.includes('need at least 3')
          ? t('rounds.advanceError.tooFew')
          : raw.includes('generate an assignment')
            ? t('rounds.assignment.needed')
            : raw.includes('CHAIN_OUT_OF_DATE')
            ? t('rounds.assignment.stale')
            : slots
              ? t('rounds.advanceError.slots', { courses: slots[1], chefs: slots[2] })
              : raw || t('errors.generic'),
      )
    }
  }

  // Undo for the roulette. Re-roll refuses once anyone has written, which is
  // right, but it left a host who wanted different courses stuck: the menu is
  // frozen while any pairing uses a course, so there was a button saying no
  // and none saying undo (0037).
  async function onClearAssignment() {
    if (!roundId) return
    setError(null)
    setGenerating(true)
    try {
      await clearAssignment(roundId)
      await queryClient.invalidateQueries({ queryKey: ['rounds', roundId] })
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(raw === BRIEFS_EXIST ? t('rounds.assignment.clearBlocked') : raw || t('errors.generic'))
    } finally {
      setGenerating(false)
    }
  }

  // A new roulette over recipes already started deletes them, so the caller
  // passes discardBriefs only after the host has read how many (0116).
  async function onGenerateAssignment(discardBriefs = false) {
    if (!roundId) return
    setError(null)
    setGenerating(true)
    try {
      if (discardBriefs) await clearAssignment(roundId, true)
      await generateAssignment(roundId)
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      const slots = raw.match(/slot count \((\d+)\) must equal active player count \((\d+)\)/)
      setError(
        slots
          ? t('rounds.advanceError.slots', { courses: slots[1], chefs: slots[2] })
          : raw || t('errors.generic'),
      )
    } finally {
      // Only what the roulette changed: refreshing the whole round would
      // fold the pass shut under the host's hand.
      for (const key of ['assignment-exists', 'assignment-state', 'menu-status', 'slots']) {
        await queryClient.invalidateQueries({ queryKey: ['rounds', roundId, key] })
      }
      setGenerating(false)
    }
  }

  async function onOpenVoting() {
    if (!roundId) return
    setError(null)
    try {
      await advancePhase(roundId, 'VOTING')
      void notifyRoundPhase(roundId, 'VOTING')
      queryClient.invalidateQueries({ queryKey: ['rounds', roundId] })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'))
    }
  }

  async function onDeadline(value: string) {
    if (!roundId) return
    setError(null)
    try {
      await setVotingDeadline(roundId, value ? (Number(value) as DeadlineMinutes) : null)
      queryClient.invalidateQueries({ queryKey: ['rounds', roundId] })
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(raw === DEADLINE_ALREADY_SET ? t('vote.deadlineSetAlready') : raw || t('errors.generic'))
    }
  }

  async function onVotingMode(mode: VotingMode) {
    if (!roundId) return
    setError(null)
    try {
      await setVotingMode(roundId, mode)
      await queryClient.invalidateQueries({ queryKey: ['rounds', roundId] })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'))
    }
  }

  async function onSkipVoting() {
    if (!roundId) return
    setError(null)
    try {
      await skipVoting(roundId)
      queryClient.invalidateQueries({ queryKey: ['rounds', roundId] })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'))
    }
  }

  async function onPublish() {
    if (!roundId) return
    setError(null)
    try {
      await publishResults(roundId)
      queryClient.invalidateQueries({ queryKey: ['rounds', roundId] })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'))
    }
  }

  async function onInvite() {
    if (!roundId) return
    setInviteNote(null)
    setInviting(true)
    try {
      await inviteMember(roundId, inviteName)
      setInviteName('')
      // An address gets the same answer whether or not an account has it, so
      // the box cannot be used to ask who is registered (0101).
      setInviteNote(t(inviteName.includes('@') ? 'rounds.invitations.inviteMaybe' : 'rounds.invitations.inviteSent'))
    } catch (err) {
      const message = err instanceof Error ? err.message : t('errors.generic')
      const known =
        message === NO_SUCH_CHEF
          ? t('rounds.invitations.noSuchChef')
          : message === NOT_BY_INVITATION
            ? t('rounds.invitations.notByInvitation')
            : message.includes('already at this table') || message.includes('already in this round')
              ? t('rounds.invitations.alreadyHere')
              : message.includes('close once the round is locked')
                ? t('rounds.invitations.closed')
                : null
      setInviteNote(known ?? message)
    } finally {
      setInviting(false)
    }
  }

  async function onApprove(memberId: string) {
    if (!roundId) return
    await approveMember(roundId, memberId)
    // The person who asked has been looking at "waiting for approval" with
    // nothing they can do about it. Tell them the door opened.
    void notifyApproved(memberId)
    queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'members'] })
    queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'pending-members'] })
  }

  async function onReject(memberId: string) {
    if (!roundId) return
    await rejectMember(roundId, memberId)
    queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'members'] })
    queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'pending-members'] })
  }

  // No confirm() for the ordinary case: reaching this already took two
  // deliberate taps (the mark, then the named choice), and a modal on top
  // of that is a third click that teaches people to dismiss modals.
  //
  // The one that stays is REMOVE_REQUIRES_CONFIRMATION below, which is a
  // different question — both dishes are written and one is about to be
  // thrown away. That deserves an interruption.
  async function onRemove(memberId: string, mode: RemovalMode = 'COLLAPSE', confirmDishChange = false) {
    if (!roundId) return
    setError(null)
    try {
      await removeMember(roundId, memberId, confirmDishChange, mode)
      queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'members'] })
    } catch (err) {
      const message = err instanceof Error ? err.message : t('errors.generic')
      if (message === REMOVE_REQUIRES_CONFIRMATION) {
        setRemoveAsk({ memberId, mode })
      } else {
        setError(message)
      }
    }
  }

  return (
    // The cloth this dinner is laid on (0072). One class, and the .theme-*
    // block in table.css swaps the three --cloth-* tokens underneath: the
    // papers, envelopes and documents on top of it keep their own colours,
    // because paper on a dark table is still paper.
    <div className={`cloth table-scene ${tableThemeClass(round.table_theme)}`}>
      <div className="stack" style={{ position: 'relative', zIndex: 2, gap: 11 }}>
        <div className="paper">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            {/* The list's own mark, not a random accent: choosing herbs or
                the brigade chooses the glyph that stands for the dinner and
                the faces the fridge hands out, so the evening reads as one
                thing rather than three unrelated decorations (0072). */}
            <h1 style={{ margin: 0 }}>
              {round.accent_emoji} {round.name}
            </h1>
            {isHost && <CutleryLink to={`/rounds/${roundId}/settings`} />}
          </div>
          <FilRougeLine roundId={roundId} />
          <p className="muted" style={{ margin: '2px 0 0' }}>
            {t('rounds.seatCount', { count: activeApprovedCount })}
          </p>
          {ROUND_PHASE_ORDER.indexOf(round.status) >= 0 &&
            ROUND_PHASE_ORDER.indexOf(round.status) < ROUND_PHASE_ORDER.indexOf('DINNER') &&
            round.dinner_at && (
            <DinnerCountdown at={round.dinner_at} />
          )}
        </div>

        <div className="paper">
          <RoundProgress round={round} isHost={isHost} />
        </div>

        {/* Said once, so the missing controls read as a rule rather than as
            something broken. */}
        {frozen && <p className="notice">{t('rounds.frozen')}</p>}

        {/* Above the pass, not inside it: everybody at this table needs to know
            why the dinner has stopped, and the pass is the Executive Chef's
            drawer. Only the host is offered the way out, because only the host
            has one. */}
        <RoundProNotice round={round} isHost={round.host_id === profile?.id} />

        {/* The countdown, on the dinner it is about. Two sentences: when it
            goes, and what you keep — because "this will be deleted" on its own
            reads as a loss rather than as a tidy-up. */}
        {deletesAt && (
          <div className="paper stack">
            <strong>{t('rounds.deletesOn', { date: deletesAt.toLocaleDateString(profile?.locale ?? 'en') })}</strong>
            <p className="muted" style={{ margin: 0 }}>{t('rounds.deletesWhatSurvives')}</p>
          </div>
        )}

        {/* A warning from the Executive Chef, on the page it is about, where
            the person it was sent to will actually be. It stays until they say
            they have read it — a moderation notice that scrolls away unread is
            a moderation notice that never happened. */}
        <MyWarnings roundId={roundId as string} />

        {/* The Executive Chef asks this person to take over (0124). */}
        {!isHost && <HostOffersForMe roundId={roundId as string} />}

        {error && <div className="error">{error}</div>}

        {/* Everyone's clock, not the host's. A deadline only the Executive
            Chef could see was timing people out of a vote they had no reason
            to think was closing. */}
        {round.status === 'VOTING' && round.voting_closes_at && (
          <div className="paper">
            <VoteCountdown closesAt={round.voting_closes_at} />
          </div>
        )}

        {/* One pass, not a column of panels. Everything the Executive Chef
            is asked to do goes through here, and what shows depends on where
            the evening is — the same way a real pass only carries the orders
            that are up right now. It opens by itself when the round is
            actually blocked on them. */}
        {isHost && (
          <HostPass
            status={round.status}
            hint={
              shared
                ? t(`sharedMenu.pass.${round.status}`, { defaultValue: t(`rounds.pass.phase.${round.status}`) })
                : undefined
            }
            waiting={passWaiting}
            help={<p className="muted" style={{ margin: 0 }}>{t('rounds.pass.explain')}</p>}
          >

        {/* Not in DRAFT: a code handed out before the door is open produces
            people knocking at a dinner that does not accept them yet
            (join_round requires OPEN). The pass offers it the moment sign-ups
            actually start, and stops offering it the moment they close. */}
        {round.status === 'OPEN' && (
          <div className="stack">
            <span className="pass__section-title">{t('rounds.actions.fillTable')}</span>

            {/* Each door is offered only where the host actually left one open
                (0071). Before this, an invitation-only dinner printed a code
                that the server now refuses, and a code dinner offered a guest
                list that goes nowhere — both of them silently, which is the
                worst way to be told. */}
            {accessAdmitsCode(round.access) && (
              <>
                {/* Two buttons, because there are two things to hand somebody
                    and they are not interchangeable. A link opens the app on
                    the right screen with the code already in it — best by far,
                    when you can send one. The code alone is what you read out
                    at a table, put in a group chat that mangles links, or type
                    into a phone that has the app already open. */}
                <div className="row">
                  <code style={{ fontSize: 18, letterSpacing: '0.08em' }}>{round.join_code}</code>
                  <CopyButton value={round.join_code} label={`⧉ ${t('rounds.copyCodeShort')}`} />
                  <CopyButton value={shareLink} label={`⧉ ${t('rounds.copyLinkShort')}`} />
                </div>
              </>
            )}

            {accessAdmitsInvites(round.access) && (
              <>
                <label htmlFor="invite-username" className="invite-label">
                  <em>{t('rounds.invitations.invite')}</em>
                </label>
                <div className="stack" style={{ gap: 8 }}>
                  {/* A username, not an address (0071). The address was the one
                      thing about an account its owner never chose to show
                      anybody; the username is the name they picked. */}
                  <input
                    id="invite-username"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="none"
                    placeholder={t('rounds.invitations.inviteUsername')}
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                  />
                  <button
                    type="button"
                    style={{ width: '100%' }}
                    disabled={inviting || !inviteName.trim()}
                    onClick={onInvite}
                  >
                    {t('actions.add')}
                  </button>
                </div>
              </>
            )}
            {inviteNote && <p className="muted">{inviteNote}</p>}
          </div>
        )}

        {/* Second in the pass, and only a line: it is a thing to look at, not
            a thing to do, so it should not carry the weight of a button the
            width of the card. */}
        {assigned && !shared && (
          <Link to={`/rounds/${roundId}/chain`} className="pass__link">
            <Icon name="chain" size={22} />
            <span>
              <strong>{t('chain.title')}</strong> — {t('chain.open')}
            </span>
          </Link>
        )}

        {/* Said on the pass, without opening the chain: somebody who arrived
            after the roulette is seated but is in nobody's loop. Only a
            count — names stay behind the reveal. */}
        {assigned && !shared && missingFromChain > 0 && (
          <Link to={`/rounds/${roundId}/chain`} className="pass__link pass__link--alert">
            <Icon name="chain" size={22} />
            <span>{t('chain.missing', { count: missingFromChain })}</span>
          </Link>
        )}

        {/* Once the roulette has run the only question left is how many
            recipes are in. A bar, because "5 of 8" is a fact and "62%" is a
            feeling, and the host wants both. */}
        {round.status === 'ASSIGNED' && progress && (
          <div className="stack">
            <span className="pass__section-title">{t('rounds.actions.writing')}</span>
            {/* Sent in the usual colour, and after it, in yellow, the recipes
                being written: one look says whether the table is moving (0117). */}
            <div
              className="meter meter--split"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.total_players}
              aria-valuenow={progress.briefs_submitted}
            >
              <span
                className="meter__fill"
                style={{
                  width: `${progress.total_players ? (progress.briefs_submitted / progress.total_players) * 100 : 0}%`,
                }}
              />
              <span
                className="meter__fill meter__fill--draft"
                style={{
                  width: `${progress.total_players ? (progress.briefs_drafting / progress.total_players) * 100 : 0}%`,
                }}
              />
            </div>
            <p className="muted" style={{ margin: 0 }}>
              {t('rounds.briefProgress', {
                done: progress.briefs_submitted,
                total: progress.total_players,
              })}
            </p>
          </div>
        )}

        {/* What this thing is, said once, on the only screen where the host
            has nothing else to do yet. Repeating "sign-ups are closed" at
            every later phase was telling them something they already knew
            about a door they had shut themselves — that guidance moved to
            settings, where somebody actually goes looking for it. */}
        {/* Everything still changeable, under one roof, while the door is shut
            or only just open. */}
        {roundId && round.status === 'DRAFT' && (
          <DraftChanges round={round} locale={profile?.locale ?? 'en'} />
        )}

        {/* THE MENU IS COMPOSED AT ATTRIBUTION, and only there. Free or in
            courses, and which courses, is the first thing the Executive Chef
            decides once the door is shut: before that the number of chefs is
            still moving, and a menu offered earlier was a choice made against
            a number nobody knew. The answer given at creation is already in
            it, so most hosts only confirm. */}
        {round.status === 'LOCKED' && roundId && !shared && (
          <MenuPanel roundId={roundId} slotMode={round.slot_mode} status={round.status} />
        )}

        {/* WHO MUST NOT COOK FOR WHOM, right before the spin: the roulette
            is the only thing that reads it, so it is set where the roulette
            is. Settings keep a read-only copy. */}
        {round.status === 'LOCKED' && roundId && !shared && <ExclusionsPanel roundId={roundId} />}

        {/* Who reads the dish names, asked while the recipes are being
            prepared — from the menu step until the dinner itself. */}
        {(round.status === 'LOCKED' || round.status === 'ASSIGNED' || round.status === 'BRIEFS_CLOSED') &&
          roundId && !shared && <MenuVisibilityPanel roundId={roundId} value={round.menu_visibility} />}

        {/* A menu cooked together has its own small vote, off until it is
            switched on here (0126). */}
        {roundId && shared && round.status === 'DINNER' && <MenuPollSwitch roundId={roundId} />}

        {/* A hand-counted dinner has no deadline, no progress count and no
            ballots to wait for — it has a person with a phone and a room. So
            the whole online apparatus is replaced by one line and one way in. */}
        {((round.status === 'DINNER' && !shared) || round.status === 'VOTING') && round.voting_mode === 'MANUAL' && (
          <div className="stack">
            <span className="pass__section-title">{t('rounds.actions.voting')}</span>
            <PassNote short={t('vote.manual.chosen')} long={t('rounds.voting.MANUALHint')} />

            {/* The same arrow the other branch carries, because a table that
                said "hands up" three weeks ago is exactly as entitled to change
                its mind as one that said "phones out". Without this, choosing a
                show of hands at creation was the one voting decision that could
                not be revisited — and nothing in the database said so. */}
            {round.status === 'DINNER' && (
              <TurnBackRow
                title={t('vote.style')}
                answer={t('rounds.voting.MANUAL')}
                open={reVoting}
                label={t('rounds.voting.changeMethod')}
                onToggle={() => setReVoting((v) => !v)}
              >
                <p className="muted" style={{ margin: 0 }}>{t('rounds.voting.chosenAtCreation')}</p>
                <ChoiceList
                  name="vote-style-manual"
                  value={round.voting_mode}
                  onChange={(v) => {
                    onVotingMode(v as VotingMode)
                    setReVoting(false)
                  }}
                  options={PASS_VOTING_ORDER.map((mode) => ({
                    value: mode,
                    label: t(`rounds.voting.${mode}`),
                    hint: t(`rounds.voting.${mode}Hint`),
                  }))}
                />
              </TurnBackRow>
            )}

            {round.status === 'DINNER' ? (
              <button type="button" onClick={onOpenVoting}>
                {t('vote.openNow')}
              </button>
            ) : (
              <Link to={`/rounds/${roundId}/tally`}>
                <button type="button">{t('vote.manual.open')}</button>
              </Link>
            )}
          </div>
        )}

        {/* A DINNER WITH NO VOTE STILL GETS THIS SECTION, because "no vote"
            is now a choice like the other three rather than a door that shut
            behind the host (0078). Without it the arrow had nowhere to live on
            exactly the dinner that most needed it: the one where somebody said
            in June that nobody would want to vote, and the table said in
            October that they did.
            The moment a method is chosen the round stops being voteless — 
            `voting_enabled` is generated from `voting_mode` — so the button to
            open the vote and the ballot envelope below appear on their own. */}
        {((round.status === 'DINNER' && !shared) || round.status === 'VOTING') &&
          round.voting_mode !== 'MANUAL' && (
          <div className="stack">
            <span className="pass__section-title">{t('rounds.actions.voting')}</span>

            {/* THE ARROW, NOT A SELECT. The method was chosen when the dinner
                was created, possibly weeks ago and possibly by somebody who
                did not yet know whether the eight of them would be round a
                table with phones away or scattered home afterwards. So it is
                offered here as a decision to go back on rather than as an
                open dropdown: the same turning arrow that un-serves a course
                on the phase menu, armed by a tap and answered by a second one.
                An always-open select in the middle of the pass invited a host
                to change the rules of a vote by brushing the screen. */}
            {round.status === 'DINNER' && (
              <TurnBackRow
                title={t('vote.style')}
                answer={t(`rounds.voting.${round.voting_mode}`)}
                open={reVoting}
                label={t('rounds.voting.changeMethod')}
                onToggle={() => setReVoting((v) => !v)}
              >
                <p className="muted" style={{ margin: 0 }}>{t('rounds.voting.chosenAtCreation')}</p>
                <label htmlFor="vote-style">{t('vote.style')}</label>
                {/* All four, including "no voting" — which is why 0078
                    exists. Rows rather than a dropdown, the same shape the
                    creation form uses, so the four are compared rather than
                    revealed one at a time. */}
                <ChoiceList
                  name="vote-style"
                  value={round.voting_mode}
                  onChange={(v) => {
                    onVotingMode(v as VotingMode)
                    setReVoting(false)
                  }}
                  options={PASS_VOTING_ORDER.map((mode) => ({
                    value: mode,
                    label: t(`rounds.voting.${mode}`),
                    hint: t(`rounds.voting.${mode}Hint`),
                  }))}
                />
              </TurnBackRow>
            )}

            {/* Only once there is a method to open. On a voteless dinner the
                section is just the arrow and its explanation. */}
            {round.status === 'DINNER' && round.voting_mode !== 'DISABLED' && (
              <button type="button" onClick={onOpenVoting}>
                {t('vote.openNow')}
              </button>
            )}

            {round.voting_mode === 'DISABLED' && (
              <p className="muted" style={{ margin: 0 }}>{t('rounds.voting.DISABLEDHint')}</p>
            )}

            {/* How many have finished, never who and never what. A share as
                well as a count, because "5 of 8" and "62%" answer different
                questions and the host is asking both. */}
            {round.status === 'VOTING' && voteProgress && (
              <div className="stack">
                <div
                  className="meter"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={voteProgress.eligible}
                  aria-valuenow={voteProgress.voted}
                >
                  <span
                    className="meter__fill"
                    style={{
                      width: `${voteProgress.eligible ? (voteProgress.voted / voteProgress.eligible) * 100 : 0}%`,
                    }}
                  />
                </div>
                <p className="muted" style={{ margin: 0 }}>
                  {t('vote.turnout', {
                    voted: voteProgress.voted,
                    eligible: voteProgress.eligible,
                    percent: voteProgress.eligible
                      ? Math.round((voteProgress.voted / voteProgress.eligible) * 100)
                      : 0,
                  })}
                </p>
              </div>
            )}

            {/* TIMED only. LIVE means the Executive Chef reads the room and
                closes it themselves — offering a countdown there was the two
                modes doing the same thing, which made choosing between them
                pointless. Set once: replacing a live deadline would move a
                closing time while people were deciding whether they had time
                to think. */}
            {round.status === 'VOTING' && round.voting_mode === 'LIVE' && (
              <p className="muted" style={{ margin: 0 }}>{t('vote.liveNoDeadline')}</p>
            )}

            {round.status === 'VOTING' && round.voting_mode === 'TIMED' && (
              round.voting_closes_at && new Date(round.voting_closes_at) > new Date() ? (
                <div className="stack">
                  <p className="muted" style={{ margin: 0 }}>
                    {t('vote.deadlineSet', {
                      time: new Date(round.voting_closes_at).toLocaleTimeString(profile?.locale ?? 'en', {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                        timeZone: round.timezone,
                      }),
                    })}
                  </p>
                  <button type="button" className="secondary" onClick={() => onDeadline('')}>
                    {t('vote.deadlineClear')}
                  </button>
                </div>
              ) : (
                <div>
                  <label htmlFor="deadline">{t('vote.deadline')}</label>
                  <select id="deadline" defaultValue="" onChange={(e) => onDeadline(e.target.value)}>
                    <option value="">{t('vote.noDeadline')}</option>
                    <option value="60">1 h</option>
                    <option value="180">3 h</option>
                    <option value="720">12 h</option>
                    <option value="1440">24 h</option>
                    <option value="2880">48 h</option>
                  </select>
                </div>
              )
            )}

            {round.voting_mode !== 'DISABLED' && (
              <button type="button" className="secondary" onClick={onSkipVoting}>
                {t('vote.skip')}
              </button>
            )}
          </div>
        )}

        {/* Results exist but only the Executive Chef can see them: LIVE
            means reading the room first, then announcing. */}
        {resultsOpen && !resultsShared && (
          <div className="stack">
            <span className="pass__section-title">{t('vote.publish')}</span>
            <PassNote short={t('vote.hostOnly')} />
            <button type="button" onClick={onPublish}>
              {t('vote.publish')}
            </button>
          </div>
        )}

        {round.status === 'LOCKED' && !shared && (
          <div className="stack">
            <span className="pass__section-title">{t('rounds.assignment.title')}</span>
            <PassNote short={hasAssignment ? t('rounds.assignment.ready') : t('rounds.assignment.explain')} />
            {/* The table changed after the roulette (a step back, a new
                guest): said here, where the fix is, not only as a refusal
                when the host tries to move on. */}
            {assignmentState?.stale && (
              <p className="error" style={{ margin: 0 }}>{t('rounds.assignment.stale')}</p>
            )}
            {/* Re-rolling replaces everyone's pairing, so it asks first —
                here, beside the button, not in a dialog over the page. With
                recipes already started it says how many it deletes. */}
            {rerollAsk ? (
              <InlineConfirm
                title={t('rounds.assignment.reroll')}
                confirmLabel={
                  (assignmentState?.written ?? 0) > 0
                    ? t('rounds.assignment.rerollDiscard')
                    : t('rounds.assignment.reroll')
                }
                busy={generating}
                onConfirm={() => {
                  setRerollAsk(false)
                  onGenerateAssignment((assignmentState?.written ?? 0) > 0)
                }}
                onCancel={() => setRerollAsk(false)}
              >
                <p className="confirmbox__why">
                  {(assignmentState?.written ?? 0) > 0
                    ? t('rounds.assignment.rerollLoses', {
                        written: assignmentState?.written,
                        senders: assignmentState?.senders,
                      })
                    : t('rounds.assignment.rerollConfirm')}
                </p>
              </InlineConfirm>
            ) : (
            <button
              type="button"
              onClick={() => (hasAssignment ? setRerollAsk(true) : onGenerateAssignment())}
              disabled={generating}
            >
              {hasAssignment ? t('rounds.assignment.reroll') : t('rounds.assignment.generate')}
            </button>
            )}

            {/* Only while there is something to undo, and only worth offering
                because clearing is what unfreezes the menu. */}
            {hasAssignment && !rerollAsk && (
              <button type="button" className="secondary" onClick={onClearAssignment} disabled={generating}>
                {t('rounds.assignment.clear')}
              </button>
            )}
          </div>
        )}

        {/* Nothing is up right now — said rather than left blank, so an
            empty pass reads as calm instead of broken. */}
        {!passWaiting && round.status !== 'DRAFT' && round.status !== 'OPEN' &&
          round.status !== 'LOCKED' && round.status !== 'DINNER' && round.status !== 'VOTING' &&
          !(resultsOpen && !round.results_published_at && round.voting_mode === 'LIVE') && (
          <p className="muted" style={{ margin: 0 }}>{t('rounds.pass.nothing')}</p>
        )}

        {/* MOVING THE DINNER ON, at the foot of the pass rather than at the
            foot of the page.
            It used to sit under the last envelope — past the roster, the
            recipes, the messages, the vote, the allergies and the address —
            which put the single most consequential control the Executive Chef
            has at the end of a scroll everybody else's drawers were in the
            middle of. Worse, it was outside the one place this app says every
            host action lives: the pass only ever carried half the job, and the
            other half was somewhere you had to remember.
            So it closes the pass. Everything the Executive Chef is asked to do
            for this phase is read on the way down, and the last thing under it
            is the button that ends the phase. */}
        {nextPhase && (
          <div className="stack pass__advance">
            <hr className="pass__rule" />
            {nextBlockedReason && <p className="muted" style={{ margin: 0 }}>{nextBlockedReason}</p>}
            {advanceError && <div className="error">{advanceError}</div>}
            <button type="button" onClick={onAdvance} disabled={!!nextBlockedReason}>
              {/* What pressing it does, not which phase comes next: the phase
                  names are the app's vocabulary, the action is the host's. */}
              {shared && round.status === 'LOCKED'
                ? t('sharedMenu.startDinner')
                : shared && round.status === 'OPEN'
                  ? t('sharedMenu.closeDoor')
                  : // No vote to open: the next thing is the end of the evening.
                    round.status === 'DINNER' && nextPhase === 'RESULTS'
                    ? t('rounds.pass.endDinner')
                : t(`rounds.pass.go.${round.status}`, {
                    defaultValue: `${t('actions.next')} → ${t(`rounds.phase.${nextPhase}`)}`,
                  })}
            </button>
          </div>
        )}

          </HostPass>
        )}

        {!isHost && round.status === 'LOCKED' && !shared && (
          <div className="paper">
            <p className="muted" style={{ margin: 0 }}>{t('rounds.assignment.waitingForHost')}</p>
          </div>
        )}

        {/* The date is set and you had not said you could make it (0113). */}
        {!isHost && myMembership?.status === 'ACTIVE' && round.date_poll && (
          <ChosenDateNotice round={round} onLeave={() => void onLeave()} />
        )}

        {/* WHEN? Only on a dinner whose date the table decides (0113). Before
            the chefs, because until it is settled it is the one question the
            whole table is being asked. */}
        {round.date_poll && (
          <Envelope
            icon={<span className="env-emoji" aria-hidden="true">📅</span>}
            name={t('datePoll.drawer')}
            meta={
              round.date_chosen_day
                ? new Date(`${round.date_chosen_day}T12:00:00`).toLocaleDateString(profile?.locale ?? 'en', {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                  })
                : t('datePoll.drawerMeta')
            }
            badge={dateOpen ? '!' : undefined}
            tilt={2}
            onOpen={() => toggle('when')}
          >
            {open === 'when' && <DatePollPanel round={round} isHost={isHost} seated={activeApprovedCount} />}
          </Envelope>
        )}

        {/* The menu cooked together (0114): what we could cook, what we will,
            and who brings what. Takes the place of the two recipe envelopes. */}
        {shared && roundId && (
          <Envelope
            icon={<Icon name="menu" />}
            name={t('sharedMenu.drawer')}
            meta={t('sharedMenu.drawerMeta')}
            tilt={3}
            onOpen={() => toggle('sharedMenu')}
          >
            {open === 'sharedMenu' && (
              <SharedMenuPanel
                roundId={roundId}
                isHost={isHost}
                editable={!frozen && ['DRAFT', 'OPEN', 'LOCKED', 'DINNER'].includes(round.status)}
              />
            )}
          </Envelope>
        )}

        {/* ---- Chefs: the roster, and where the host runs the door ---- */}
        <Envelope
          icon={<Icon name="chefs" />}
          name={t('rounds.drawers.chefs')}
          meta={rosterMeta}
          badge={isHost && pendingCount > 0 ? pendingCount : undefined}
          tilt={1}
          onOpen={() => toggle('chefs')}
        >
          {open === 'chefs' && (
            <div className="stack">
              {(rosterCovered || canBeGuest || isHost) && (
                <InfoCorner
                  label={t('rounds.chefsInfo')}
                  // Said beside the mark, so somebody who would rather come as
                  // a guest sees that the choice is there without opening it.
                  caption={canBeGuest ? t('rounds.guest.word') : undefined}
                  onOpenChange={setRemoveMode}
                >
                  {/* The Executive Chef always has the mark: it is where the
                      bananas are switched on, so a removal is never one stray
                      tap away. Alone at the table there is nobody to remove,
                      so it says what to do instead. */}
                  {isHost && (
                    <p className="muted" style={{ margin: 0 }}>
                      {activeMembers.length > 1 ? t('rounds.removeHint') : t('rounds.removeHintAlone')}
                    </p>
                  )}
                  {rosterCovered && <p className="muted" style={{ margin: 0 }}>{t('rounds.rosterCovered')}</p>}
                  {/* The guest option, deliberately plain: a question in the
                      corner, not a banner. Only while sign-ups are open; after
                      the roulette the role is fixed. */}
                  {canBeGuest && (
                    <label className="row guest-toggle">
                      <input
                        type="checkbox"
                        style={{ width: 'auto' }}
                        checked={!!myMembership?.is_guest}
                        onChange={async (e) => {
                          if (!roundId) return
                          setError(null)
                          try {
                            await setMyGuest(roundId, e.target.checked)
                            await queryClient.invalidateQueries({ queryKey: ['rounds', roundId, 'members'] })
                          } catch (err) {
                            setError(err instanceof Error ? err.message : t('errors.generic'))
                          }
                        }}
                      />
                      <span>{t('rounds.guest.toggle')}</span>
                    </label>
                  )}
                </InfoCorner>
              )}
              {activeMembers.map((m) => {
                // Pending members show their real name — approving a
                // pseudonym is approving nobody (0015). Once approved they
                // are their secret name to everyone, host too.
                // Real name first wherever the server sent one — an OPEN
                // round, a SPY round read by its host, or a dinner that is
                // over (0073). A pseudonym printed beside a name you already
                // know is a second name to learn for nothing.
                const shown =
                  pendingById.get(m.id)?.real_name ?? m.display_name ?? m.secret_name
                // A guest is named the way a chef is, with "Guest" where
                // "Chef" would be (Chef Saffron → Guest Saffron; Mario →
                // Guest Mario): one list, one way of reading it, no label.
                const name =
                  shown && m.is_guest
                    ? `${t('rounds.guest.word')} ${shown.replace(/^Chef\s+/, '')}`
                    : shown
                return (
                <div key={m.id} className="row" style={{ flexWrap: 'wrap' }}>
                  {isHost && removeMode && m.approved && m.role !== 'HOST' && (
                    <RemoveChef assigned={assigned} onRemove={(mode) => onRemove(m.id, mode)} />
                  )}
                  <span style={{ flex: 1 }}>
                    {/* Everyone in the list is a pseudonym, including you —
                        so without a mark there is no way to tell which
                        stranger you are. A wine ring, the same trace the
                        cloth picks up as the evening goes on. */}
                    {/* A request to be let out, marked where the host is
                        already looking at who is in the room. */}
                    {isHost && m.removal_requested_at && (
                      <span className="chef-leaving">{t('rounds.leave.requested')}</span>
                    )}
                    {!name && m.is_guest && <span>{t('rounds.guest.word')} </span>}
                    {name ? (
                      <span className={m.profile_id === profile?.id ? 'chef-you' : undefined}>
                        {name}
                      </span>
                    ) : (
                      /* Nothing to uncover: the name never left the server.
                         The bar covers a placeholder, as .redact requires. */
                      <span className="redact">{t('rounds.chefCovered')}</span>
                    )}
                    {!m.approved && <span className="badge"> {t('rounds.pendingApproval')}</span>}                  </span>
                  {isHost && !m.approved && (
                    <div className="row">
                      <button type="button" onClick={() => onApprove(m.id)}>
                        {t('actions.approve')}
                      </button>
                      <button type="button" className="secondary" onClick={() => onReject(m.id)}>
                        {t('actions.reject')}
                      </button>
                    </div>
                  )}
                </div>
                )
              })}

              {/* The real names, for the Executive Chef only, once the info mark
                  is open — and only where the list above does not already
                  show them. In random order: a set of people, not a key. */}
              {isHost && removeMode && shuffledPeople.length > 0 &&
                activeMembers.some((m) => m.approved && !m.display_name) && (
                  <div className="stack" style={{ gap: 4 }}>
                    <hr style={{ width: '100%', margin: '4px 0' }} />
                    <p className="muted" style={{ margin: 0 }}>{t('rounds.whoIsIn')}</p>
                    <p style={{ margin: 0 }}>{shuffledPeople.join(', ')}</p>
                  </div>
                )}

              {/* Says when the bars come off, so a covered list reads as a
                  rule of the game rather than something still loading. */}
              {/* Removing a chef when both dishes are already submitted throws
                  one of them away, so the question is asked in the roster
                  itself rather than over it. */}
              {removeAsk && (
                <InlineConfirm
                  title={t('rounds.remove')}
                  confirmLabel={t('rounds.remove')}
                  onConfirm={() => {
                    const ask = removeAsk
                    setRemoveAsk(null)
                    onRemove(ask.memberId, ask.mode, true)
                  }}
                  onCancel={() => setRemoveAsk(null)}
                >
                  <p className="confirmbox__why">{t('rounds.removeDishConfirm')}</p>
                </InlineConfirm>
              )}

              {/* Your own way out, at the bottom of the roster because that is
                  where you are looking at who is in the room. What it does
                  depends entirely on when you press it, and the words change
                  with it rather than staying vague: while the door is open you
                  simply go; once the lottery has run, three other people's
                  evening is built on your pairing, so it becomes a request the
                  Executive Chef answers. */}
              {!isHost && myMembership?.status === 'ACTIVE' && !isFinished && (
                <div className="stack leave-seat">
                  {leaveAsked ? (
                    <>
                      <p className="muted" style={{ margin: 0 }}>{t('rounds.leave.asked')}</p>
                      <button type="button" className="secondary" disabled={leaveBusy} onClick={onCancelLeave}>
                        {t('rounds.leave.stayAfterAll')}
                      </button>
                    </>
                  ) : leaveConfirm ? (
                    <InlineConfirm
                      title={t(leaveIsFree ? 'rounds.leave.confirmNow' : 'rounds.leave.confirmAsk')}
                      confirmLabel={t(leaveIsFree ? 'rounds.leave.now' : 'rounds.leave.ask')}
                      busy={leaveBusy}
                      onConfirm={onLeave}
                      onCancel={() => setLeaveConfirm(false)}
                    >
                      <p className="confirmbox__why">
                        {t(leaveIsFree ? 'rounds.leave.whyNow' : 'rounds.leave.whyAsk')}
                      </p>
                    </InlineConfirm>
                  ) : (
                    <button type="button" className="secondary" onClick={() => setLeaveConfirm(true)}>
                      {t(leaveIsFree ? 'rounds.leave.now' : 'rounds.leave.ask')}
                    </button>
                  )}
                </div>
              )}




            </div>
          )}
        </Envelope>

        {/* The dishes already sent, by name and never by who. Only on a dinner
            that shows its menu — to everybody (NAMES) or to the Executive Chef
            alone (HOST, drawn in the pass's colour) — and only while there is a menu being written: before
            the roulette there are no dishes, after the dinner the results page
            has the whole menu. A hidden menu has no envelope at all. */}
        {menuShown && !shared && (
          <Envelope
            icon={<Icon name="menu" />}
            name={t('rounds.drawers.menu')}
            meta={t('rounds.drawers.menuMeta')}
            // The Executive Chef's count of dishes sent, where a notification
            // would sit: "1/7" (0117).
            badge={isHost && progress ? `${progress.briefs_submitted}/${progress.total_players}` : undefined}
            tilt={3}
            hostOnly={round.menu_visibility === 'HOST'}
            onOpen={() => toggle('menu')}
          >
            {open === 'menu' && (
              <SharedMenu
                roundId={roundId}
                shared
                onlyYou={round.menu_visibility === 'HOST'}
                // One dish per chef, and a guest's once it is sent (0117).
                expected={progress?.total_players ?? activeApprovedCount - guestCount}
              />
            )}
          </Envelope>
        )}

        {/* ---- The two heavy screens: these take over rather than expand ---- */}
        {!shared && (
        <Envelope
          icon={<Icon name="myRecipe" />}
          name={t('rounds.drawers.myRecipe')}
          // Before the roulette, what this drawer IS; after it, how far you
          // have got. The name alone was carrying both jobs and doing the
          // first one badly — "My order" says the direction but not that the
          // order is yours to write.
          meta={assigned ? t(`briefs.state.${briefState}`) : t('rounds.drawers.myRecipeMeta')}
          waitingFor={waitBrief}
          done={briefState === 'sent'}
          to={`/rounds/${roundId}/brief`}
          tilt={2}
        />
        )}

        {!myMembership?.is_guest && !shared && (
        <Envelope
          icon={<Icon name="received" />}
          name={t('rounds.drawers.received')}
          meta={t('rounds.drawers.receivedMeta')}
          waitingFor={waitRecipe}
          to={`/rounds/${roundId}/recipe`}
          tilt={3}
        />
        )}

        <Envelope
          icon={<Icon name="messages" />}
          name={t('rounds.drawers.messages')}
          meta={t(shared ? 'rounds.drawers.messagesMetaShared' : 'rounds.drawers.messagesMeta')}
          badge={messageMark}
          waitingFor={waitMessages}
          to={`/rounds/${roundId}/messages`}
          tilt={4}
        />

        {/* The shared menu's vote: there only once it has been opened. */}
        {roundId && shared && menuPoll && (menuPoll.cook || menuPoll.dish) && (
          <Envelope
            icon={<Icon name={menuPoll.closed ? 'winner' : 'ballot'} />}
            name={t(menuPoll.closed ? 'menuPoll.results' : 'menuPoll.title')}
            meta={[menuPoll.cook && t('menuPoll.question.COOK'), menuPoll.dish && t('menuPoll.question.DISH')]
              .filter(Boolean)
              .join(' · ')}
            badge={
              !menuPoll.closed && ((menuPoll.cook && !menuPoll.mine.COOK) || (menuPoll.dish && !menuPoll.mine.DISH))
                ? '!'
                : undefined
            }
            tilt={1}
            onOpen={() => toggle('menuPoll')}
          >
            {open === 'menuPoll' && <MenuPollPanel roundId={roundId} />}
          </Envelope>
        )}

        {/* Hidden entirely, not dimmed, when this round will never vote.
            Where it leads depends on how this dinner votes: a hand-counted
            round has no online ballot at all, so sending everybody to one was
            the envelope contradicting the choice the host had just made. */}
        {round.voting_mode !== 'DISABLED' && (!shared || resultsOpen) && (
          <Envelope
            icon={<Icon name={resultsOpen ? 'winner' : round.voting_mode === 'MANUAL' ? 'hands' : 'ballot'} />}
            name={t(resultsOpen ? 'rounds.drawers.results' : 'rounds.drawers.vote')}
            waitingFor={
              waitVote ??
              // Members of a hand-counted round have nothing to open: they
              // raise a hand at the table. Only the host has a screen.
              (round.voting_mode === 'MANUAL' && !isHost && !resultsOpen
                ? t('vote.manual.atTheTable')
                : undefined)
            }
            soon={!!waitVote}
            to={
              resultsOpen
                ? `/rounds/${roundId}/results`
                : round.voting_mode === 'MANUAL'
                  ? `/rounds/${roundId}/tally`
                  : `/rounds/${roundId}/ballot`
            }
            tilt={1}
          />
        )}
        {round.voting_mode === 'DISABLED' && resultsOpen && (
          <Envelope icon={<Icon name="winner" />} name={t('rounds.drawers.results')} to={`/rounds/${roundId}/results`} tilt={1} />
        )}

        {/* The count on the flap, and nothing at all when it is zero: a badge
            reading 0 is a thing to check, and there is nothing to check. It is
            the one envelope where knowing there is something inside changes
            whether you open it before you start cooking. */}
        <Envelope
          icon={<Icon name="allergies" />}
          name={t('rounds.drawers.allergies')}
          meta={t('dietary.panelTitle')}
          badge={dietaryPanel && dietaryPanel.length > 0 ? dietaryPanel.length : undefined}
          tilt={2}
          onOpen={() => toggle('allergies')}
        >
          {open === 'allergies' && <DietaryPanelGrid entries={dietaryPanel} />}
        </Envelope>

        {/* Only where something was agreed about money: shared costs, or a
            ceiling on its own (0125). An envelope that says "nothing here" is
            an envelope people open once and resent. */}
        {costChoiceOf(round) !== 'NONE' && (
          <Envelope
            icon={<Icon name="costs" />}
            name={t('rounds.drawers.costs')}
            meta={[
              t(`costs.mode.${costChoiceOf(round)}`),
              round.budget_per_head !== null &&
                t('costs.perHead', {
                  amount: fromCents(round.budget_per_head, profile?.locale ?? 'en', round.currency),
                }),
            ]
              .filter(Boolean)
              .join(' · ')}
            tilt={2}
            onOpen={() => toggle('costs')}
          >
            {open === 'costs' && (
              <CostsPanel
                roundId={roundId as string}
                status={round.status}
                shared={round.cost_mode === 'SHARED'}
                budgetPerHead={round.budget_per_head}
                currency={round.currency}
                isHost={isHost}
              />
            )}
          </Envelope>
        )}

        <Envelope
          icon={<Icon name="where" />}
          name={t('rounds.drawers.info')}
          meta={round.city ?? round.location ?? undefined}
          tilt={3}
          onOpen={() => toggle('info')}
        >
          {open === 'info' && (
            <div className="stack">
              {/* Everything a guest needs in order to turn up, each thing on
                  its own line. One free-text box used to carry all of it, so
                  the envelope could only show one line and it was usually the
                  wrong one (0034). Blank fields are omitted, not printed
                  empty. */}
              <dl className="info">
                <dt>{t('rounds.info.title')}</dt>
                <dd>{round.name}</dd>

                {round.city && (
                  <>
                    <dt>{t('rounds.info.city')}</dt>
                    <dd>{round.city}</dd>
                  </>
                )}

                {round.location && (
                  <>
                    <dt>{t('rounds.info.address')}</dt>
                    <dd>{round.location}</dd>
                  </>
                )}

                <dt>{t('rounds.info.date')}</dt>
                <dd>{when?.date ?? t('rounds.info.noDate')}</dd>

                {when && (
                  <>
                    <dt>{t('rounds.info.time')}</dt>
                    <dd>{when.time}</dd>
                  </>
                )}

                <dt>{t('rounds.settings.timezone')}</dt>
                <dd>{round.timezone}</dd>

                {round.notes && (
                  <>
                    <dt>{t('rounds.info.notes')}</dt>
                    <dd>{round.notes}</dd>
                  </>
                )}
              </dl>
              {/* Was a bare "Dinner settings" link, which reads as a place
                  rather than as an answer to the question the reader actually
                  has, which is "can I still change this?". The sentence says
                  yes, and the link lands on the venue fields instead of the
                  top of a long page. */}
              {isHost && (
                <p className="muted editable-note">
                  <em>
                    {t('rounds.settings.venueEditable')} —{' '}
                    <Link to={`/rounds/${roundId}/settings#location`}>
                      {t('rounds.settings.venueHere')}
                    </Link>
                  </em>
                </p>
              )}
              {isHost && assigned && <Link to={`/rounds/${roundId}/alerts`}>{t('alerts.title')}</Link>}
            </div>
          )}
        </Envelope>

      </div>
    </div>
  )
}
