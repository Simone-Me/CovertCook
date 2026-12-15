import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { plain, searchNames } from '../../lib/ingredients'

/**
 * One ingredient: type to narrow the list, tap to take one. When nothing on
 * the list matches, what was typed is offered as it is.
 */
export function IngredientField({
  label,
  value,
  onChange,
  names,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  names: string[]
}) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  // Coming back to a filled field shows the whole list again, so the answer
  // can be changed; typing is what narrows it.
  const [typed, setTyped] = useState('')
  const found = searchNames(names, typed)
  const exact = !!typed && names.some((n) => plain(n) === plain(typed))

  function take(name: string) {
    onChange(name)
    setOpen(false)
  }

  return (
    <div
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false)
      }}
    >
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={value}
        maxLength={60}
        autoComplete="off"
        placeholder={t('chat.ingredient.search')}
        onFocus={() => {
          setTyped('')
          setOpen(true)
        }}
        onChange={(e) => {
          onChange(e.target.value)
          setTyped(e.target.value)
          setOpen(true)
        }}
      />
      {open && !exact && (
        <ul className="inglist">
          {found.map((name) => (
            <li key={name}>
              <button type="button" onClick={() => take(name)}>
                {name}
              </button>
            </li>
          ))}
          {found.length === 0 && typed.trim() && (
            <li>
              <button type="button" className="inglist__own" onClick={() => take(typed.trim())}>
                {t('chat.ingredient.writeOwn', { text: typed.trim() })}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
