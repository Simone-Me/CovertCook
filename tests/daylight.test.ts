import { describe, expect, it } from 'vitest'
import { lightAt, stillToCome, untilNextLight } from '../src/lib/daylight'

const at = (h: number, m = 0) => new Date(2026, 11, 16, h, m)

describe('lightAt', () => {
  it('follows the clock round the day', () => {
    expect([0, 5, 6, 8, 16, 17, 19, 20, 23].map((h) => lightAt(at(h)))).toEqual([
      'evening', 'evening', 'dawn', 'day', 'day', 'sunset', 'sunset', 'evening', 'evening',
    ])
  })
  it('waits until the next change, across midnight too', () => {
    expect(untilNextLight(at(16, 30))).toBe(30 * 60_000)
    expect(untilNextLight(at(3))).toBe(3 * 3_600_000)
    expect(untilNextLight(at(23))).toBe(7 * 3_600_000)
  })
})

describe('stillToCome', () => {
  it('drops past days and the parts of today already over', () => {
    expect(stillToCome('2026-12-15', 4, '2026-12-16', 9)).toBe(false)
    expect(stillToCome('2026-12-16', 1, '2026-12-16', 13)).toBe(false)
    expect(stillToCome('2026-12-16', 4, '2026-12-16', 13)).toBe(true)
    expect(stillToCome('2026-12-17', 1, '2026-12-16', 23)).toBe(true)
  })
})
