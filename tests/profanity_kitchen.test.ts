import { describe, expect, it } from 'vitest'
import { findProfanity, sentenceAround } from '../src/lib/profanity'

describe('findProfanity', () => {
  // Words a recipe needs, rude only in some other language.
  // Judged in the writer's language (0120).
  it.each([
    ['sale', 'it'],
    ['gros sel salé', 'fr'],
    ['la râpe', 'fr'],
    ['les râpes', 'fr'],
    ['cime di rape', 'it'],
    ['chili con carne', 'en'],
    ['farine', 'fr'],
    ['fagioli, cumino e shiitake', 'it'],
    ['cumin', 'fr'],
    ['arroz negro', 'es'],
  ])('lets the kitchen word through: %s (%s)', (text, locale) => {
    expect(findProfanity(text, { locale })).toBeNull()
  })

  it('still finds the plainly abusive word', () => {
    expect(findProfanity('che stronzo questo cuoco')).toBe('stronzo')
  })
})

describe('sentenceAround', () => {
  it('returns the sentence, from full stop to full stop, that holds the word', () => {
    const text = 'Préchauffer le four. Ajouter ce stronzo de sel. Cuire 20 minutes.'
    expect(sentenceAround(text, 'stronzo')).toBe('Ajouter ce stronzo de sel.')
  })

  it('falls back to the line when there is no full stop', () => {
    expect(sentenceAround('farine\nstronzo\nsucre', 'stronzo')).toBe('stronzo')
  })
})
