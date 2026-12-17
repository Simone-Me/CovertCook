import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../lib/auth'
import { Popup } from '../../components/Popup'
import {
  getMessageTemplates,
  getMyBriefDrafts,
  getThread,
  reportMessage,
  markThreadRead,
  sendMessage,
  type MessageCategory,
  type MessageTemplate,
} from '../../lib/rpc'
import { decodeIngredients, encodeIngredient, ingredientNames } from '../../lib/ingredients'
import { useFullScreen } from '../../lib/useFullScreen'
import { FullScreenBar } from './FullScreenBar'
import { IngredientField } from './IngredientField'

/** The second blank of the phrase that swaps two ingredients (0122). */
const INSTEAD_OF = '{instead_of}'
const isSwap = (tpl: MessageTemplate | undefined) => !!tpl?.body.includes(INSTEAD_OF)

// Shared by the Brief editor (Sender <-> Cook) and Cook view (Cook <->
// Sender) pages, and by Results (both threads, now unmasked) — one
// pairing_id is always exactly one conversation. Canned-template-only by
// design (docs/PRODUCT.md, "Anonymity"): no free text beyond the name of an
// ingredient, so writing style can't out someone before the reveal.
export function ChatThread({
  pairingId,
  roundId,
  side,
  otherName,
}: {
  pairingId: string
  roundId?: string
  /** 'order': I wrote the recipe. 'dish': I am cooking it. */
  side: 'order' | 'dish'
  /** The other chef, when this reader may know the name. */
  otherName?: string | null
}) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const queryClient = useQueryClient()
  const locale = profile?.locale ?? 'en'

  const [category, setCategory] = useState<MessageCategory | ''>('')
  const [templateId, setTemplateId] = useState('')
  const [slotValue, setSlotValue] = useState('')
  const [insteadOf, setInsteadOf] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [limited, setLimited] = useState(false)
  // What arrived since this person last looked. Remembered for the whole
  // visit: opening the thread marks everything read at once, and the next
  // refetch would otherwise wipe the marks before anybody saw them.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())
  // As tall as its messages up to a point, then it scrolls inside; or the
  // whole window, like the fridge.
  const [full, setFull] = useFullScreen()
  const boxRef = useRef<HTMLDivElement>(null)

  const { data: templates } = useQuery({
    queryKey: ['message-templates', locale],
    queryFn: () => getMessageTemplates(locale),
  })

  const { data: thread } = useQuery({
    queryKey: ['thread', pairingId],
    queryFn: () => getThread(pairingId),
    refetchInterval: 15000,
  })

  // The recipe this thread is about, for "in place of ...": only its author
  // swaps ingredients, and only their own recipe is read.
  const { data: drafts } = useQuery({
    queryKey: ['rounds', roundId, 'my-brief-draft'],
    enabled: side === 'order' && !!roundId,
    queryFn: () => getMyBriefDrafts(roundId as string),
  })
  const recipeNames = [
    ...new Set((drafts ?? []).flatMap((d) => d.ingredients.map((i) => i.name.trim())).filter(Boolean)),
  ]
  const baseNames = useMemo(() => ingredientNames(i18n.language), [i18n.language])
  // What the cook asked about last is most likely what is being replaced.
  const askedAbout = [...(thread ?? [])].reverse().find((m) => !m.is_mine && m.slot_value)?.slot_value

  // Clear the unread badge by opening the thread, not on a timer — a
  // badge that fades by itself stops meaning anything (0022).
  useEffect(() => {
    const unread = (thread ?? []).filter((m) => !m.is_mine && !m.read_at).map((m) => m.message_id)
    if (unread.length > 0) setFresh((prev) => new Set([...prev, ...unread]))
    markThreadRead(pairingId).catch(() => {})
  }, [pairingId, thread])

  // Opens on the first message not seen yet, or on the last one. A closed fold
  // has no height to scroll, so opening it settles the box again.
  const firstFresh = thread?.find((m) => fresh.has(m.message_id))?.message_id
  const settle = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    const el = firstFresh ? box.querySelector(`[data-mid="${firstFresh}"]`) : null
    if (el) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - 8
    else box.scrollTop = box.scrollHeight
  }, [firstFresh])

  useEffect(() => {
    const id = requestAnimationFrame(settle)
    return () => cancelAnimationFrame(id)
  }, [settle, full])

  // Afterwards it follows the conversation only for somebody already reading
  // the end of it, or who has just written.
  const atEnd = useRef(true)
  const count = thread?.length
  const lastIsMine = thread?.[thread.length - 1]?.is_mine
  useEffect(() => {
    const box = boxRef.current
    if (box && (lastIsMine || atEnd.current)) box.scrollTop = box.scrollHeight
  }, [count, lastIsMine])

  useEffect(() => {
    const fold = boxRef.current?.closest('details')
    const onToggle = () => settle()
    fold?.addEventListener('toggle', onToggle)
    return () => fold?.removeEventListener('toggle', onToggle)
  }, [settle])

  // BOARD phrases belong to the whole table and are posted through
  // post_to_board, so they must not appear in a private thread's picker.
  const categories = Array.from(
    new Set(templates?.filter((tpl) => tpl.category !== 'BOARD').map((tpl) => tpl.category) ?? []),
  )
  const templatesInCategory =
    templates?.filter((tpl) => tpl.category === category && (side === 'order' || !isSwap(tpl))) ?? []
  const selectedTemplate = templates?.find((tpl) => tpl.id === templateId)

  function renderBody(body: string, value: string | null, second?: string | null) {
    // Split and functions, not replacement strings: "$&" typed by a person
    // must stay text.
    const [before, after] = body.split(INSTEAD_OF)
    const filled = value ? before.replace(/\{[^}]+\}/, () => value) : before
    return decodeIngredients(after === undefined ? filled : filled + (second ?? '…') + after, i18n.language)
  }

  function pickTemplate(id: string) {
    setTemplateId(id)
    setSlotValue('')
    const swap = isSwap(templates?.find((tpl) => tpl.id === id))
    setInsteadOf(swap && askedAbout ? decodeIngredients(askedAbout, i18n.language) : '')
  }

  async function onSend(e: React.FormEvent) {
    e.preventDefault()
    if (!templateId) return
    const swap = isSwap(selectedTemplate)
    if ((selectedTemplate?.slot_type !== 'NONE' && !slotValue.trim()) || (swap && !insteadOf.trim())) {
      setError(t('chat.slotValueRequired'))
      return
    }
    setError(null)
    setSending(true)
    try {
      await sendMessage({
        pairingId,
        templateId,
        slotValue: selectedTemplate?.slot_type !== 'NONE' ? encodeIngredient(slotValue, i18n.language) : null,
        slotValue2: swap ? encodeIngredient(insteadOf, i18n.language) : null,
      })
      setCategory('')
      setTemplateId('')
      setSlotValue('')
      setInsteadOf('')
      await queryClient.invalidateQueries({ queryKey: ['thread', pairingId] })
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      if (raw === 'RATE_LIMIT') {
        setLimited(true)
        setError(t('board.rateLimit'))
      } else {
        setError(raw || t('errors.generic'))
      }
    } finally {
      setSending(false)
    }
  }

  async function onReport(messageId: string) {
    // The round travels with the report so the host can be told there is
    // something waiting (0059). Optional, because a thread rendered without it
    // still reports perfectly well — it just leaves the alert to be found.
    await reportMessage(messageId, roundId)
    queryClient.invalidateQueries({ queryKey: ['thread', pairingId] })
  }

  return (
    <div
      className={`stack fridge-room thread-room thread-room--${side}${full ? ' is-full' : ''}`}
      role={full ? 'dialog' : undefined}
      aria-modal={full || undefined}
      aria-label={full ? t(side === 'order' ? 'board.myOrder' : 'board.myDish') : undefined}
    >
      <FullScreenBar
        full={full}
        onToggle={() => setFull((v) => !v)}
        title={[t(side === 'order' ? 'board.myOrder' : 'board.myDish'), otherName].filter(Boolean).join(' · ')}
      />
      {error && <div className="error">{error}</div>}
      <Popup open={limited} title={t('chat.limitTitle')} onClose={() => setLimited(false)}>
        <p>{t('chat.limitBody')}</p>
      </Popup>

      {/* Your words on the right, theirs on the left, each stopping short of the
          other side. The colour says which of the two conversations this is:
          blue for the order, orange for the dish. */}
      <div
        className={`thread thread--${side}`}
        ref={boxRef}
        tabIndex={0}
        onScroll={(e) => {
          const box = e.currentTarget
          atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24
        }}
      >
        {fresh.size > 0 && (
          <p>
            <span className="newcount">{t('chat.newCount', { count: fresh.size })}</span>
          </p>
        )}
        {thread?.length === 0 && <p className="muted">{t('chat.empty')}</p>}

        <ol className="thread__list">
          {thread?.map((m) => {
            const name = m.other_party_display_name ?? m.other_party_secret_name ?? otherName
            return (
              <li
                key={m.message_id}
                data-mid={m.message_id}
                className={`bubble${m.is_mine ? ' is-mine' : ''}${fresh.has(m.message_id) ? ' is-new' : ''}`}
              >
                <span className="bubble__who">
                  {fresh.has(m.message_id) && <span className="newdot" role="img" aria-label={t('chat.new')} />}
                  {m.is_mine ? (
                    t('chat.you')
                  ) : name ? (
                    name
                  ) : (
                    // Only a name the reader may not know yet is covered, and
                    // the bar covers a placeholder, never the name itself.
                    <span className="redact">{t('rounds.chefCovered')}</span>
                  )}
                </span>
                <span className="bubble__said">{renderBody(m.body, m.slot_value, m.slot_value_2)}</span>
                <span className="bubble__foot">
                  {m.created_day.slice(5)}
                  {!m.is_mine && !m.reported && (
                    <button
                      type="button"
                      className="chat-act"
                      title={t('chat.report')}
                      aria-label={t('chat.report')}
                      onClick={() => onReport(m.message_id)}
                    >
                      ⚑
                    </button>
                  )}
                  {m.reported && <span>{t('chat.reported')}</span>}
                </span>
              </li>
            )
          })}
        </ol>
      </div>

      <form onSubmit={onSend} className="stack">
        <div>
          <label htmlFor="chat-category">{t('chat.categoryLabel')}</label>
          <select
            id="chat-category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as MessageCategory)
              setTemplateId('')
            }}
          >
            <option value="">{t('chat.pickCategory')}</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {t(`chat.category.${c}`)}
              </option>
            ))}
          </select>
        </div>

        {category && (
          <div>
            <label htmlFor="chat-template">{t('chat.message')}</label>
            <select id="chat-template" value={templateId} onChange={(e) => pickTemplate(e.target.value)}>
              <option value="">{t('chat.pickMessage')}</option>
              {templatesInCategory.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.body.replace(/\{[^}]+\}/g, '…')}
                </option>
              ))}
            </select>
          </div>
        )}

        {selectedTemplate?.slot_type === 'INGREDIENT' && (
          <IngredientField
            key={`${templateId}-1`}
            label={t(isSwap(selectedTemplate) ? 'chat.ingredient.use' : 'chat.ingredient.which')}
            value={slotValue}
            onChange={setSlotValue}
            names={isSwap(selectedTemplate) ? baseNames : [...new Set([...recipeNames, ...baseNames])]}
          />
        )}
        {isSwap(selectedTemplate) && (
          <IngredientField
            key={`${templateId}-2`}
            label={t('chat.ingredient.insteadOf')}
            value={insteadOf}
            onChange={setInsteadOf}
            names={recipeNames.length > 0 ? recipeNames : baseNames}
          />
        )}
        {selectedTemplate?.slot_type === 'SHORT_TEXT' && (
          <div>
            <label htmlFor="chat-slot-value">{t('chat.slotValue')}</label>
            <input
              id="chat-slot-value"
              value={slotValue}
              maxLength={60}
              onChange={(e) => setSlotValue(e.target.value)}
            />
          </div>
        )}

        {templateId && (
          <button type="submit" disabled={sending}>
            {t('chat.send')}
          </button>
        )}
      </form>
    </div>
  )
}
