import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addMenuExtra,
  addMenuIngredient,
  addMenuProposal,
  claimMenuIngredient,
  deleteMenuExtra,
  deleteMenuIngredient,
  deleteMenuProposal,
  getSharedMenu,
  setMenuChosen,
  toggleMenuVote,
  type SharedMenuIngredient,
  type SharedMenuProposal,
} from '../../lib/rpc'

/**
 * THE MENU, DECIDED TOGETHER (0114).
 *
 * Three things on one sheet, in the order an evening like this is planned:
 * what we could cook (proposals, with a vote each), what we will cook (the
 * ones the Executive Chef kept, each with its shopping list for people to
 * claim), and what else is coming (drinks, bread, a snack).
 *
 * Nothing is secret in this kind of dinner, so every line carries a name.
 */
export function SharedMenuPanel({
  roundId,
  isHost,
  editable,
}: {
  roundId: string
  isHost: boolean
  /** False once the dinner is over: the sheet is still readable. */
  editable: boolean
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const key = ['rounds', roundId, 'shared-menu']
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => getSharedMenu(roundId),
    refetchInterval: 30_000,
  })

  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [proposing, setProposing] = useState(false)
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  // One field per ingredient: a list typed as one block came back with
  // "salt pepper" as a single ingredient more often than not.
  const [ingRows, setIngRows] = useState<string[]>([''])
  const [extra, setExtra] = useState('')
  const [newIngredient, setNewIngredient] = useState<Record<string, string>>({})
  // Notes on what I claimed, while being typed.
  const [claimNotes, setClaimNotes] = useState<Record<string, string>>({})

  async function run(action: () => Promise<unknown>) {
    setError(null)
    setBusy(true)
    try {
      await action()
      await queryClient.invalidateQueries({ queryKey: key })
      return true
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(t(`sharedMenu.errors.${raw}`, { defaultValue: '' }) || raw || t('errors.generic'))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function onPropose(e: React.FormEvent) {
    e.preventDefault()
    const list = ingRows.map((s) => s.trim()).filter(Boolean)
    const ok = await run(() => addMenuProposal(roundId, title.trim(), notes.trim(), list))
    if (ok) {
      setTitle('')
      setNotes('')
      setIngRows([''])
      setProposing(false)
    }
  }

  async function onExtra(e: React.FormEvent) {
    e.preventDefault()
    if (!extra.trim()) return
    if (await run(() => addMenuExtra(roundId, extra.trim()))) setExtra('')
  }

  const proposals = data?.proposals ?? []
  const chosen = proposals.filter((p) => p.chosen)
  const open = proposals.filter((p) => !p.chosen)
  // THE TURN OF THE EVENING. Before the Executive Chef sets the menu, the
  // table proposes, votes and adds ingredients. After it, proposals and votes
  // close and the only question left is who brings what (0114 enforces it).
  const menuSet = chosen.length > 0
  const myClaims = chosen.flatMap((p) =>
    p.ingredients.filter((i) => i.mine).map((i) => (i.note ? `${i.name} (${i.note})` : i.name)),
  )
  const myExtras = (data?.extras ?? []).filter((x) => x.mine).map((x) => x.what)
  const unclaimed = chosen.reduce((n, p) => n + p.ingredients.filter((i) => !i.claimed_by).length, 0)

  function row(p: SharedMenuProposal, i: SharedMenuIngredient) {
    const canDelete = editable && !i.claimed_by && (isHost || (!menuSet && (p.mine || i.added_by_me)))
    const draft = claimNotes[i.id] ?? i.note ?? ''
    const saveNote = () => {
      if (draft.trim() === (i.note ?? '')) return
      void run(() => claimMenuIngredient(i.id, true, draft.trim() || null))
    }
    return (
      <li key={i.id} className={i.claimed_by ? (i.mine ? 'is-mine' : 'is-taken') : ''}>
        <div className="smenu__line">
          {p.chosen && editable ? (
            <label className="smenu__claim">
              <input
                type="checkbox"
                checked={!!i.claimed_by}
                disabled={busy || (!!i.claimed_by && !i.mine)}
                onChange={(e) => run(() => claimMenuIngredient(i.id, e.target.checked, e.target.checked ? draft || null : null))}
              />
              <span>{i.name}</span>
            </label>
          ) : (
            <span className="smenu__name">{i.name}</span>
          )}
          {i.claimed_by && <span className="smenu__who">{i.mine ? t('sharedMenu.you') : i.claimed_by}</span>}
          {canDelete && (
            <button
              type="button"
              className="chat-act"
              aria-label={t('sharedMenu.removeIngredient')}
              title={t('sharedMenu.removeIngredient')}
              disabled={busy}
              onClick={() => run(() => deleteMenuIngredient(i.id))}
            >
              ×
            </button>
          )}
        </div>
        {/* How it is brought: yours to write on what you claimed, everybody
            else's to read. */}
        {i.mine && editable ? (
          <input
            className="smenu__note"
            maxLength={80}
            placeholder={t('sharedMenu.notePlaceholder')}
            aria-label={t('sharedMenu.notePlaceholder')}
            value={draft}
            onChange={(e) => setClaimNotes((m) => ({ ...m, [i.id]: e.target.value }))}
            onBlur={saveNote}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
          />
        ) : (
          i.note && <span className="smenu__notetext">“{i.note}”</span>
        )}
        {i.added_by && (
          <span className="smenu__addedby">
            {i.added_by_me ? t('sharedMenu.addedByYou') : t('sharedMenu.addedBy', { name: i.added_by })}
          </span>
        )}
      </li>
    )
  }

  function ingredientList(p: SharedMenuProposal) {
    // The recipe as its author wrote it, then what the table added to it.
    const base = p.ingredients.filter((i) => !i.added_by)
    const added = p.ingredients.filter((i) => i.added_by)
    return (
      <div className="stack smenu__lists">
        <ul className="smenu__ingredients">{base.map((i) => row(p, i))}</ul>
        {added.length > 0 && (
          <div className="smenu__added">
            <span className="smenu__subh">{t('sharedMenu.addedByOthers')}</span>
            <ul className="smenu__ingredients">
              {added.map((i) => row(p, i))}
            </ul>
          </div>
        )}
        {editable && (isHost || !menuSet) && (
          <form
            className="row smenu__add"
            onSubmit={async (e) => {
              e.preventDefault()
              const name = (newIngredient[p.id] ?? '').trim()
              if (!name) return
              if (await run(() => addMenuIngredient(p.id, name))) setNewIngredient((m) => ({ ...m, [p.id]: '' }))
            }}
          >
            <input
              maxLength={80}
              placeholder={p.mine ? t('sharedMenu.addIngredient') : t('sharedMenu.suggestIngredient')}
              aria-label={p.mine ? t('sharedMenu.addIngredient') : t('sharedMenu.suggestIngredient')}
              value={newIngredient[p.id] ?? ''}
              onChange={(e) => setNewIngredient((m) => ({ ...m, [p.id]: e.target.value }))}
            />
            <button type="submit" className="secondary" disabled={busy}>
              +
            </button>
          </form>
        )}
      </div>
    )
  }

  function card(p: SharedMenuProposal) {
    return (
      <article key={p.id} className={`smenu__card${p.chosen ? ' is-chosen' : ''}`}>
        <header className="smenu__cardhead">
          <div>
            <strong className="smenu__title">{p.title}</strong>
            <span className="muted smenu__by">{t('sharedMenu.by', { name: p.mine ? t('sharedMenu.you') : p.author })}</span>
          </div>
          {!p.chosen && (
            <button
              type="button"
              className={`smenu__vote${p.voted ? ' is-on' : ''}`}
              aria-pressed={p.voted}
              disabled={busy || !editable || menuSet}
              onClick={() => run(() => toggleMenuVote(p.id))}
              title={p.voters.join(', ')}
            >
              👍 {p.votes}
            </button>
          )}
        </header>
        {p.notes && <p className="smenu__notes">{p.notes}</p>}
        {ingredientList(p)}
        {editable && (
          <div className="row smenu__actions">
            {isHost && (
              <button
                type="button"
                className={p.chosen ? 'secondary' : ''}
                disabled={busy}
                onClick={() => run(() => setMenuChosen(p.id, !p.chosen))}
              >
                {p.chosen ? t('sharedMenu.unchoose') : t('sharedMenu.choose')}
              </button>
            )}
            {(isHost || (p.mine && !p.chosen)) && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => run(() => deleteMenuProposal(p.id))}
              >
                {t('sharedMenu.delete')}
              </button>
            )}
          </div>
        )}
      </article>
    )
  }

  return (
    <div className="stack smenu">
      {error && <div className="error">{error}</div>}

      {/* What I'm bringing, first: it is the one thing each person needs to
          remember on the day. */}
      {(myClaims.length > 0 || myExtras.length > 0) && (
        <div className="smenu__mine">
          <strong>{t('sharedMenu.iBring')}</strong> {[...myClaims, ...myExtras].join(', ')}
        </div>
      )}

      <section className="stack">
        <h3 className="smenu__h">{t('sharedMenu.onTheMenu')}</h3>
        {!menuSet ? (
          <p className="muted" style={{ margin: 0 }}>
            {isHost ? t('sharedMenu.noneChosenHost') : t('sharedMenu.noneChosen')}
          </p>
        ) : (
          <>
            {unclaimed > 0 && (
              <p className="muted" style={{ margin: 0 }}>{t('sharedMenu.stillNeeded', { count: unclaimed })}</p>
            )}
            {chosen.map(card)}
          </>
        )}
      </section>

      {/* Before the menu is set: everything is a proposal. After: only the
          Executive Chef still sees the ones left out, to swap one in. */}
      {(!menuSet || (isHost && open.length > 0)) && (
      <section className="stack">
        <h3 className="smenu__h">{menuSet ? t('sharedMenu.otherProposals') : t('sharedMenu.proposals')}</h3>
        {!menuSet && <p className="muted" style={{ margin: 0 }}>{t('sharedMenu.howItGoes')}</p>}
        {open.length === 0 && <p className="muted" style={{ margin: 0 }}>{t('sharedMenu.noProposals')}</p>}
        {open.map(card)}

        {editable && !menuSet &&
          (proposing ? (
            <form className="stack smenu__form" onSubmit={onPropose}>
              <label htmlFor="smenu-title">{t('sharedMenu.recipeTitle')}</label>
              <input
                id="smenu-title"
                required
                maxLength={80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <label htmlFor="smenu-notes">{t('sharedMenu.recipeNotes')}</label>
              <textarea
                id="smenu-notes"
                rows={3}
                maxLength={1000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <span className="smenu__label">{t('sharedMenu.recipeIngredients')}</span>
              <ol className="smenu__rows">
                {ingRows.map((v, idx) => (
                  <li key={idx} className="row">
                    <input
                      maxLength={80}
                      data-ing-row={idx}
                      aria-label={t('sharedMenu.ingredientN', { n: idx + 1 })}
                      placeholder={t('sharedMenu.ingredientN', { n: idx + 1 })}
                      value={v}
                      onChange={(e) => setIngRows((rows) => rows.map((r, j) => (j === idx ? e.target.value : r)))}
                      onKeyDown={(e) => {
                        // Enter is "next ingredient", not "send the form".
                        if (e.key !== 'Enter') return
                        e.preventDefault()
                        if (idx === ingRows.length - 1 && v.trim()) setIngRows((rows) => [...rows, ''])
                        requestAnimationFrame(() =>
                          document.querySelector<HTMLInputElement>(`[data-ing-row="${idx + 1}"]`)?.focus(),
                        )
                      }}
                    />
                    {ingRows.length > 1 && (
                      <button
                        type="button"
                        className="chat-act"
                        aria-label={t('sharedMenu.removeIngredient')}
                        title={t('sharedMenu.removeIngredient')}
                        onClick={() => setIngRows((rows) => rows.filter((_, j) => j !== idx))}
                      >
                        ×
                      </button>
                    )}
                  </li>
                ))}
              </ol>
              <button
                type="button"
                className="secondary smenu__addrow"
                onClick={() => {
                  const next = ingRows.length
                  setIngRows((rows) => [...rows, ''])
                  requestAnimationFrame(() =>
                    document.querySelector<HTMLInputElement>(`[data-ing-row="${next}"]`)?.focus(),
                  )
                }}
              >
                + {t('sharedMenu.anotherIngredient')}
              </button>
              <div className="row">
                <button type="submit" disabled={busy || !title.trim()}>
                  {t('sharedMenu.propose')}
                </button>
                <button type="button" className="secondary" onClick={() => setProposing(false)}>
                  {t('actions.cancel')}
                </button>
              </div>
            </form>
          ) : (
            <button type="button" className="secondary" onClick={() => setProposing(true)}>
              + {t('sharedMenu.proposeRecipe')}
            </button>
          ))}
      </section>
      )}

      {/* "I'm also bringing" belongs to a menu that exists. */}
      {menuSet && (
      <section className="stack">
        <h3 className="smenu__h">{t('sharedMenu.extras')}</h3>
        <p className="muted" style={{ margin: 0 }}>{t('sharedMenu.extrasHint')}</p>
        {(data?.extras ?? []).length > 0 && (
          <ul className="smenu__extras">
            {(data?.extras ?? []).map((x) => (
              <li key={x.id}>
                <span>{x.what}</span>
                <span className="smenu__who">{x.mine ? t('sharedMenu.you') : x.who}</span>
                {editable && (x.mine || isHost) && (
                  <button
                    type="button"
                    className="chat-act"
                    aria-label={t('sharedMenu.delete')}
                    title={t('sharedMenu.delete')}
                    disabled={busy}
                    onClick={() => run(() => deleteMenuExtra(x.id))}
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {editable && (
          <form className="row" onSubmit={onExtra}>
            <input
              maxLength={80}
              placeholder={t('sharedMenu.extraPlaceholder')}
              aria-label={t('sharedMenu.extraPlaceholder')}
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
            />
            <button type="submit" disabled={busy || !extra.trim()}>
              {t('sharedMenu.add')}
            </button>
          </form>
        )}
      </section>
      )}
    </div>
  )
}
