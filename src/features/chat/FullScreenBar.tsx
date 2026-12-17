import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** The one control above a conversation: open it full screen, or close it. */
export function FullScreenBar({ full, onToggle, title }: { full: boolean; onToggle: () => void; title: ReactNode }) {
  const { t } = useTranslation()
  const label = full ? t('board.closeFull') : t('board.openFull')
  return (
    <div className="fridge-room__bar">
      {full && <strong className="fridge-room__title">{title}</strong>}
      <button
        type="button"
        className="secondary fridge-room__toggle"
        onClick={onToggle}
        title={label}
        aria-label={label}
      >
        {full ? '×' : <>⤢ <span>{t('board.openFull')}</span></>}
      </button>
    </div>
  )
}
