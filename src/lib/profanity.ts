// Vulgarity check for everything a person types freely: names, dinner titles,
// recipes, chat, notes.
//
// Two libraries, because neither covers enough alone. (Italian and Spanish
// were checked against @2toad/profanity and profanease and neither is safe to
// import wholesale into a cooking app: their lists are the same machine-made
// set, and carry "biga", "battere", "finocchio", "pisello", "perro", "hueso",
// "nueces". Only the plainly abusive words were taken, by hand, into EXTRA.)
//   * `obscenity` — English, and good at the evasions (f.u.c.k, fuuuck, fvck).
//   * `leo-profanity` — English, French and Russian word lists. It has no
//     Spanish despite asking for it (it silently falls back to English), and
//     no Italian, German or Portuguese; EXTRA below is our own short list of
//     the plainly abusive words in those.
//
// Matching is by whole word, never by substring. "Spaghetti alla puttanesca",
// "grape", "cocktail" and "Scunthorpe" are fine; the price is that a word glued
// into a longer one slips through. Names get the stricter substring check in
// displayName.ts on top of this.
//
// Words that are ordinary in a kitchen and only rude in another language are
// taken out of the lists (KITCHEN_OK): "chili con carne", "cul de poule",
// "butt" as in pork butt, "tit" as in the bird.
import leo from 'leo-profanity'
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from 'obscenity'

const EXTRA: Record<string, string[]> = {
  it: [
    'cazzo', 'cazzi', 'vaffanculo', 'stronzo', 'stronza', 'stronzi', 'merda', 'puttana', 'puttane',
    'troia', 'troie', 'coglione', 'coglioni', 'minchia', 'figa', 'culo', 'bastardo', 'bastarda',
    'frocio', 'finocchio', 'negro', 'porcodio', 'diocane', 'porcamadonna', 'zoccola', 'mignotta',
    'pompino', 'sborra', 'scopare', 'ricchione', 'handicappato', 'mongoloide',
    // Vetted from the @2toad/profanity and profanease lists (see below).
    'baldracca', 'bagascia', 'battona', 'bocchinara', 'cagata', 'cazzata', 'cazzone', 'chiavata',
    'culattone', 'culattina', 'fregna', 'froscio', 'leccaculo', 'merdata', 'merdoso', 'minchione',
    'nerchia', 'patonza', 'pirla', 'rincoglionire', 'rompiballe', 'rompipalle', 'sborrata',
    'sborrone', 'scopata', 'stronzata', 'terrone', 'imbecille', 'recchione', 'cretino', 'deficiente',
  ],
  es: [
    'puta', 'puto', 'putas', 'mierda', 'coño', 'joder', 'jodete', 'cabron', 'cabrona', 'pendejo',
    'pendeja', 'gilipollas', 'polla', 'verga', 'pinche', 'marica', 'maricon', 'zorra', 'chingar',
    'chingada', 'hijoputa', 'culero', 'mamon',
    'putas', 'mierdas', 'cabrones', 'pendejos', 'maricas', 'maricones', 'mamada', 'follada', 'follar',
    'jodido', 'capullo', 'capulla', 'cojones', 'cojon', 'gilipollas', 'soplapollas', 'subnormal',
    'imbecil', 'idiota', 'estupido', 'estupida', 'chupavergas', 'hdp', 'putada', 'puteria',
  ],
  de: [
    'scheisse', 'scheiße', 'arschloch', 'fotze', 'wichser', 'hurensohn', 'hure', 'schlampe',
    'fick', 'ficken', 'verpiss', 'missgeburt', 'spast', 'neger', 'kanake', 'scheissdreck',
  ],
  pt: [
    'caralho', 'foda', 'foder', 'puta', 'buceta', 'viado', 'cuzao', 'filhodaputa', 'arrombado',
    'punheta', 'porra', 'cacete',
  ],
  // Hate and violence that is worth refusing in any language.
  all: [
    'rapist', 'raper', 'rapiste', 'nazi', 'nazis', 'hitler', 'pedophile', 'pedofilo', 'pedophile',
    'pedofil', 'paedo', 'violeur', 'stupratore', 'terrorist', 'terroriste', 'terrorista', 'jihad',
  ],
}

// Rude somewhere, innocent on a menu — in every language.
const KITCHEN_OK = new Set([
  'con', 'cul', 'bite', 'butt', 'tit', 'tits', 'cock', 'pinche', 'polla', 'fick', 'finocchio',
  'cumin', 'cumino', 'shiitake', 'fagiolo', 'fagioli', 'fagiolino', 'fagiolini',
])

// Rude in one language, ordinary in the writer's: judged in the language the
// writer's app is set to. Compared with the word folded (no accents).
//   * "râpe", "râpes", "râpez" (grater, to grate) fold to the English "rape";
//     in Italian "rape" are turnips, in Spanish monkfish.
//   * "sale" is salt in Italian, "goes out" in Spanish, a discount in English,
//     and "dirty" in French — where "salé" (salted) is still fine, below.
const LOCALE_OK: Record<string, Set<string>> = {
  en: new Set(['sale', 'sales']),
  it: new Set(['sale', 'rape']),
  // "negro" is the colour of chocolate, rice and beans.
  es: new Set(['sale', 'rape', 'negro', 'negra', 'negros', 'negras']),
  fr: new Set([
    'rape', 'rapes', 'raper', 'rapez', 'rapee', 'rapees', 'rapons', 'rapent', 'rapait', 'rapant',
  ]),
}

// Same idea, compared with the word as typed (lowercase, accents kept), for
// the one case where the accent is the whole difference.
const LOCALE_OK_ACCENTED: Record<string, Set<string>> = {
  fr: new Set(['salé', 'salée', 'salés', 'salées']),
}

/** Who is writing and what this dinner has already let through. */
export interface ProfanityContext {
  /** The writer's app language (it, en, fr, es…). Without it, the strict check. */
  locale?: string
  /** Words the Executive Chef judged fine for this dinner (0120). */
  allowed?: Iterable<string>
}

function isOk(word: string, ctx: ProfanityContext): boolean {
  const folded = plain(word)
  if (KITCHEN_OK.has(folded)) return true
  const lang = ctx.locale?.slice(0, 2).toLowerCase()
  if (lang && LOCALE_OK[lang]?.has(folded)) return true
  if (lang && LOCALE_OK_ACCENTED[lang]?.has(word.normalize('NFC').toLowerCase())) return true
  if (ctx.allowed) for (const a of ctx.allowed) if (plain(a) === folded) return true
  return false
}

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' }

/** Lowercase, accents off — so "merdé" and "merde" are one word. */
function plain(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

function unleet(s: string): string {
  return [...s].map((c) => LEET[c] ?? c).join('')
}

let words: Set<string> | null = null

function dictionary(): Set<string> {
  if (words) return words
  const set = new Set<string>()
  for (const lang of ['en', 'fr', 'ru']) {
    leo.loadDictionary(lang)
    for (const w of leo.list()) set.add(plain(unleet(w)))
  }
  for (const list of Object.values(EXTRA)) for (const w of list) set.add(plain(w))
  for (const w of KITCHEN_OK) set.delete(w)
  words = set
  return set
}

const english = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers })

/** Drops trailing ! @ $ - a loop, because the regex form backtracks badly. */
function stripTrailingMarks(token: string): string {
  let end = token.length
  while (end > 0 && '!@$'.includes(token[end - 1])) end--
  return token.slice(0, end)
}

/**
 * The first vulgar word in `text`, as typed, or null.
 * Whole words only; see the header for why.
 */
export function findProfanity(text: string, ctx: ProfanityContext = {}): string | null {
  if (!text || text.length < 3) return null

  const dict = dictionary()
  // Tokens keep @ $ ! and digits so "sh1t" and "p@ta" survive to be unleeted.
  const tokens = text.split(/[^\p{L}\p{N}@$!]+/u).filter(Boolean)
  for (const token of tokens) {
    const folded = plain(unleet(token)).replace(/[^\p{L}]/gu, '')
    if (folded.length >= 3 && dict.has(folded) && !isOk(stripTrailingMarks(token) || token, ctx)) {
      return stripTrailingMarks(token) || token
    }
  }

  // Spaced-out evasions ("f u c k") are left to obscenity, below — except
  // where what it matched is a whole word that is fine for this writer.
  for (const hit of english.getAllMatches(text, true)) {
    const found = text.slice(hit.startIndex, hit.endIndex + 1)
    const word = wordAt(text, hit.startIndex, hit.endIndex + 1)
    if (!isOk(word, ctx)) return found
  }
  return null
}

/** The whole word a match sits in, so "rapes" is judged as "rapes". */
function wordAt(text: string, start: number, end: number): string {
  let s = start
  let e = end
  while (s > 0 && /\p{L}/u.test(text[s - 1])) s--
  while (e < text.length && /\p{L}/u.test(text[e])) e++
  return text.slice(s, e)
}

/**
 * The sentence that holds `word`, from full stop to full stop, so whoever
 * judges it reads the word in its context. A line when there is no stop.
 */
export function sentenceAround(text: string, word: string): string {
  const at = text.indexOf(word)
  if (at < 0) return word
  const stops = /[.!?\n]/
  let s = at
  while (s > 0 && !stops.test(text[s - 1])) s--
  let e = at + word.length
  while (e < text.length && !stops.test(text[e])) e++
  if (e < text.length && text[e] !== '\n') e++
  return text.slice(s, e).trim().slice(0, 500)
}
