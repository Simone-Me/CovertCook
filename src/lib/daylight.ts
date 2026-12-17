// The light on the table follows the phone's own clock. Nothing is asked and
// nothing is sent: the hour is read here, written as data-light on <html>, and
// the stylesheet does the rest with flat gradients (table.css).

export type Light = 'dawn' | 'day' | 'sunset' | 'evening'

/** The hour each light starts at; the evening lasts until dawn. */
const STARTS: [number, Light][] = [
  [6, 'dawn'],
  [8, 'day'],
  [17, 'sunset'],
  [20, 'evening'],
]

export function lightAt(now: Date): Light {
  const h = now.getHours()
  return [...STARTS].reverse().find(([from]) => h >= from)?.[1] ?? 'evening'
}

/** Milliseconds until the next change of light. */
export function untilNextLight(now: Date): number {
  const next = new Date(now)
  const hour = STARTS.find(([from]) => from > now.getHours())?.[0]
  if (hour === undefined) next.setDate(next.getDate() + 1)
  next.setHours(hour ?? STARTS[0][0], 0, 0, 0)
  return next.getTime() - now.getTime()
}

/** One timer per change of light, four a day — not a clock ticking. A phone
 *  pauses timers while the app is away, so the light is also read on return. */
export function startDaylight() {
  let timer: ReturnType<typeof setTimeout>
  const apply = () => {
    const now = new Date()
    document.documentElement.dataset.light = lightAt(now)
    clearTimeout(timer)
    timer = setTimeout(apply, untilNextLight(now) + 1000)
  }
  apply()
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) apply()
  })
}

/** Morning, afternoon and evening end at these hours (the bits of DAY_PARTS). */
const PART_ENDS: Record<number, number> = { 1: 12, 2: 18, 4: 24 }

/** Whether a part of a day is still ahead: a date poll never recommends a
 *  moment that has gone. `day` and `today` are yyyy-mm-dd. */
export function stillToCome(day: string, part: number, today: string, hour: number): boolean {
  return day > today || (day === today && hour < (PART_ENDS[part] ?? 24))
}
