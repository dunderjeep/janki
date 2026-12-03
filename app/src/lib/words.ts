/**
 * A random word a day, for creativity: fetched from randomword.com (the
 * source that gave the most interesting nouns) and kept in random.org,
 * the note the words were already being collected in by hand:
 *
 *   * [[https://randomword.com/][random word]]
 *   ** isotac
 *   line joining points where the ice melts at the same time of year
 *   ** bricole
 *   [2026-11-18 Wed]
 *   harness for humans to pull heavy loads
 *
 * A word fetched here carries its day as an inactive timestamp on the line
 * under it. The words collected before have none, and stay in the pool for
 * juxtaposing all the same.
 */
import { AppError } from '@janki/app-kit/api'
import { createNote, editText, noteAt, orgText } from 'notes/server'

export const WORDS_PATH = 'random.org'
const SOURCE = 'https://randomword.com/'
const LIST = /^\* .*random word/i

export type Word = { word: string; definition: string; date: string | null }

const STAMP = /^\[(\d{4}-\d{2}-\d{2})(?: [A-Za-z]{2,3})?[^\]]*\]\s*$/

/** The words under the "random word" heading, in the note's order. */
export function wordsIn(text: string): Word[] {
  const lines = text.split('\n')
  const at = lines.findIndex((l) => LIST.test(l))
  if (at < 0) return []
  const out: Word[] = []
  let cur: { word: string; date: string | null; def: string[] } | null = null
  const flush = () => { if (cur) out.push({ word: cur.word, date: cur.date, definition: cur.def.join(' ').replace(/\s+/g, ' ').trim() }) }
  for (let i = at + 1; i < lines.length && !/^\* /.test(lines[i]); i++) {
    const h = /^\*\* +(.+?)\s*$/.exec(lines[i])
    if (h) { flush(); cur = { word: h[1], date: null, def: [] }; continue }
    if (!cur) continue
    const s = STAMP.exec(lines[i].trim())
    if (s && !cur.date && !cur.def.length) { cur.date = s[1]; continue }
    if (/^\s*:/.test(lines[i])) continue // a property drawer
    if (lines[i].trim()) cur.def.push(lines[i].trim())
  }
  flush()
  return out
}

const weekday = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })

/** Adds a word at the end of the list, making the list if the note has none. */
export function addWord(text: string, w: Word): string {
  const lines = text.replace(/\n+$/, '').split('\n')
  let at = lines.findIndex((l) => LIST.test(l))
  if (at < 0) {
    lines.push(`* [[${SOURCE}][random word]]`)
    at = lines.length - 1
  }
  let end = at + 1
  while (end < lines.length && !/^\* /.test(lines[end])) end++
  const block = [`** ${w.word}`, ...(w.date ? [`[${w.date} ${weekday(w.date)}]`] : []), ...(w.definition ? [w.definition] : [])]
  lines.splice(end, 0, ...block)
  return lines.join('\n') + '\n'
}

const decode = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** One word and its definition from randomword.com. */
export async function fetchWord(): Promise<{ word: string; definition: string }> {
  const res = await fetch(SOURCE, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; janki word of the day)' }, signal: AbortSignal.timeout(8000), cache: 'no-store' })
  if (!res.ok) throw new AppError(`randomword.com answered ${res.status}`, 502)
  const html = await res.text()
  const word = /<div id="random_word">([^<]+)<\/div>/.exec(html)?.[1]
  const definition = /<div id="random_word_definition">([^<]*)<\/div>/.exec(html)?.[1]
  if (!word) throw new AppError('randomword.com has changed its page: no word found', 502)
  return { word: decode(word).trim(), definition: decode(definition ?? '').trim() }
}

export type Words = {
  date: string
  /** The words fetched on `date`, oldest first. */
  today: Word[]
  /** Every word, newest dated first, then the undated ones as written. */
  all: Word[]
  /** Set when the day's word could not be fetched; the rest still reads. */
  error: string | null
}

async function read(did: string): Promise<Word[]> {
  const found = await noteAt(did, WORDS_PATH)
  return found ? wordsIn(orgText(found.note)) : []
}

function view(date: string, words: Word[], error: string | null = null): Words {
  const dated = words.filter((w) => w.date).sort((a, b) => (a.date! < b.date! ? 1 : a.date! > b.date! ? -1 : 0))
  return { date, today: words.filter((w) => w.date === date), all: [...dated, ...words.filter((w) => !w.date)], error }
}

/** One fetch at a time per person, so two tabs opening at once don't both add the day's word. */
const running = new Map<string, Promise<void>>()

/** Fetches a new word for `date` and keeps it in random.org. */
export async function addWordFor(did: string, date: string, onlyIfNone = false): Promise<void> {
  const prior = running.get(did)
  if (prior) await prior.catch(() => {})
  const job = (async () => {
    // Another request may have fetched the day's word while this one waited.
    if (onlyIfNone && (await read(did)).some((w) => w.date === date)) return
    const { word, definition } = await fetchWord()
    const w = { word, definition, date }
    if (await noteAt(did, WORDS_PATH)) await editText(did, WORDS_PATH, (t) => addWord(t, w))
    else await createNote(did, WORDS_PATH, addWord('#+title: random\n', w))
  })()
  running.set(did, job)
  try { await job } finally { if (running.get(did) === job) running.delete(did) }
}

/** The words, with the day's word fetched first if the day has none yet. */
export async function wordsFor(did: string, date: string): Promise<Words> {
  const prior = running.get(did)
  if (prior) await prior.catch(() => {})
  let words = await read(did)
  if (words.some((w) => w.date === date)) return view(date, words)
  try {
    await addWordFor(did, date, true)
  } catch (err) {
    return view(date, words, (err as Error).message)
  }
  words = await read(did)
  return view(date, words)
}

// ── Into the daily ───────────────────────────────────────────────────────────

const TILFELDIG = /^\*+ .*tilfeldig/i

/**
 * A line under the daily's "tilfeldig" heading, where the day's random words
 * have always gone: one word, or a juxtaposition, `bricole × yomp × umbo`.
 * Makes the heading if the daily has none.
 */
export function addToDaily(text: string, words: Word[], wordsId: string | null = null): string {
  const line = `- ${words.map((w) => w.definition ? `*${w.word}* (${w.definition})` : `*${w.word}*`).join(' × ')}`
  const lines = text.replace(/\n+$/, '').split('\n')
  const at = lines.findIndex((l) => TILFELDIG.test(l))
  if (at < 0) {
    // Below the journal, before the review: the journal stays at the top.
    const review = lines.findIndex((l) => /^\*+ +(?:TODO\s+)?Anmeldelse\b/.test(l))
    if (review < 0 && lines[lines.length - 1]?.trim()) lines.push('')
    const at = review < 0 ? lines.length : review
    lines.splice(at, 0, wordsId ? `* [[id:${wordsId}][tilfeldig]]` : '* tilfeldig', line, '')
    return lines.join('\n') + '\n'
  }
  let last = at
  for (let i = at + 1; i < lines.length && !/^\*+ /.test(lines[i]); i++) if (lines[i].trim()) last = i
  lines.splice(last + 1, 0, line)
  return lines.join('\n') + '\n'
}

/** Puts words into a day's daily, making the daily if need be. */
export async function wordsToDaily(did: string, date: string, words: Word[]): Promise<void> {
  const { createDaily, dailyPath } = await import('./orgDailies')
  if (!(await noteAt(did, dailyPath(date)))) await createDaily(did, new Date(), date)
  const note = await noteAt(did, WORDS_PATH)
  const id = note?.note.properties?.find((p) => p.key.toUpperCase() === 'ID')?.value ?? null
  await editText(did, dailyPath(date), (t) => addToDaily(t, words, id))
}
