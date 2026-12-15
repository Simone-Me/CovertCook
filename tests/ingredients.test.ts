import { describe, expect, it } from 'vitest'
import { decodeIngredients, encodeIngredient, ingredientNames, plain, searchNames } from '../src/lib/ingredients'
import { findProfanity } from '../src/lib/profanity'

describe('base ingredients', () => {
  for (const l of ['en', 'fr', 'it', 'es']) {
    const names = ingredientNames(l)
    it(`${l}: every name is there, unique, short and clean`, () => {
      expect(names.length).toBeGreaterThan(200)
      expect(names.filter((n) => !n || n.length > 60)).toEqual([])
      expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
      expect(names.filter((n) => findProfanity(n, { locale: l }))).toEqual([])
    })
    it(`${l}: a name survives the trip through its code`, () => {
      expect(names.filter((n) => plain(decodeIngredients(encodeIngredient(n, l), l)) !== plain(n))).toEqual([])
    })
  }

  it('is read in the language of the reader', () => {
    expect(decodeIngredients(encodeIngredient('Burro', 'it'), 'es')).toBe('mantequilla')
  })

  it('keeps what is not on the list as typed', () => {
    expect(encodeIngredient(' nduja ', 'it')).toBe('nduja')
    expect(decodeIngredients('nduja', 'en')).toBe('nduja')
  })

  it('finds without accents, and beginnings first', () => {
    expect(searchNames(ingredientNames('fr'), 'echa')).toEqual(['échalote'])
    expect(searchNames(ingredientNames('it'), 'lat')[0]).toMatch(/^lat/)
    expect(searchNames(ingredientNames('it'), 'xyz')).toEqual([])
  })
})
