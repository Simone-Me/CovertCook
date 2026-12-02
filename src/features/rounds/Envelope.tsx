import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'

// A drawer, drawn as an envelope. Two ways of opening, both of which the
// visual direction treats as the same gesture (docs/DESIGN.md, "Drawer
// behaviour"):
//
//   - `to`     — the heavy ones. Navigates: the envelope lifts off the
//                cloth and the letter inside fills the screen. The route
//                change IS the takeover, not an alternative to it.
//   - `onOpen` — the light ones. Expands in place, one at a time.
//
// `waitingFor` renders it dimmed, with the reason showing at full strength.
// It can't be opened, but pressing it enlarges the reason like an info note,
// and pressing again shrinks it. A drawer that will never open in this round is not rendered at all —
// dimmed means "not yet", never "not at all".
export function Envelope({
  icon,
  name,
  meta,
  badge,
  waitingFor,
  to,
  onOpen,
  tilt = 1,
  hostOnly = false,
  children,
}: {
  icon: ReactNode
  name: string
  meta?: string
  badge?: ReactNode
  waitingFor?: string
  to?: string
  onOpen?: () => void
  tilt?: 1 | 2 | 3 | 4
  /** Addressed to the Executive Chef alone: drawn in the colour of the pass. */
  hostOnly?: boolean
  children?: ReactNode
}) {
  const navigate = useNavigate()
  const disabled = !!waitingFor
  const [explained, setExplained] = useState(false)

  return (
    <div>
      <button
        type="button"
        className={`env tilt-${tilt}${hostOnly ? ' env--hostonly' : ''}${disabled ? ' env--waiting' : ''}${
          disabled && explained ? ' is-explained' : ''
        }`}
        aria-disabled={disabled || undefined}
        aria-expanded={disabled ? explained : children ? true : undefined}
        onClick={() => {
          if (disabled) {
            setExplained((v) => !v)
            return
          }
          if (to) navigate(to)
          else onOpen?.()
        }}
      >
        <span className="env__ico" aria-hidden="true">
          {icon}
        </span>
        <span className="env__txt">
          <span className="env__name">{name}</span>
          {(waitingFor || meta) && <span className="env__meta">{waitingFor ?? meta}</span>}
        </span>
        {/* A dimmed envelope never carries a badge — it can't be acted on,
            so flagging it for attention would be a lie. */}
        {badge !== undefined && !disabled && <span className="env__pip">{badge}</span>}
      </button>
      {children && <div className="letter" style={{ marginTop: 8 }}>{children}</div>}
    </div>
  )
}
