import { describe, expect, it } from 'vitest'
import { dragPhoto, placePhoto, SQUARE_STYLES, type SquareChoice } from '../src/lib/photoSquare'

const centred: SquareChoice = { style: 'crop', zoom: 1, x: 0.5, y: 0.5 }

describe('a photograph made square', () => {
  it('cropping always covers the square, wherever it is dragged', () => {
    for (const [w, h] of [[400, 300], [300, 400], [300, 300]]) {
      for (const zoom of [1, 2.5]) {
        for (const d of [-9999, 0, 9999]) {
          const c = dragPhoto(w, h, 100, { ...centred, zoom }, d, d)
          const b = placePhoto(w, h, 100, c)
          expect(b.x).toBeLessThanOrEqual(0.001)
          expect(b.y).toBeLessThanOrEqual(0.001)
          expect(b.x + b.width).toBeGreaterThanOrEqual(99.999)
          expect(b.y + b.height).toBeGreaterThanOrEqual(99.999)
        }
      }
    }
  })

  it('the photograph follows the finger', () => {
    const before = placePhoto(400, 200, 100, centred)
    const after = placePhoto(400, 200, 100, dragPhoto(400, 200, 100, centred, 10, 10))
    expect(after.x - before.x).toBeCloseTo(10)
    expect(after.y).toBe(before.y)
  })

  it('every ground keeps the whole photograph, in proportion', () => {
    for (const style of SQUARE_STYLES.filter((s) => s !== 'crop')) {
      const b = placePhoto(400, 200, 100, { ...centred, style })
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.x + b.width).toBeLessThanOrEqual(100)
      expect(b.width / b.height).toBeCloseTo(2)
    }
  })
})
