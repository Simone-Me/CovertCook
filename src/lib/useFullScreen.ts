import { useEffect, useState } from 'react'

/** A conversation given the whole window: the fridge and the private threads.
 *  Escape closes it, and the page underneath does not scroll meanwhile. */
export function useFullScreen() {
  const [full, setFull] = useState(false)

  useEffect(() => {
    if (!full) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFull(false)
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [full])

  return [full, setFull] as const
}
