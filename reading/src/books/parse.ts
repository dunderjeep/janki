/**
 * A reading list written by hand, read into books to import: the host's
 * language model does it, since such lists are written every which way
 * ("Ito, Junji. (2020) Remina. notes", "Salem's Lot, Stephen King. 3/5",
 * "Jan 11. Stella Maris, /Cormac McCarthy/"), under headings that give the
 * year and month they were read. Without a model, each line is one book.
 */
import { AppError } from '@janki/app-kit/api'
import { readingHost } from '../host'
import { naturalName } from './lookup'
import type { Format, Status } from './store'

export type ParsedEntry = {
  /** What to search the catalogues for: title and main author. */
  query: string
  title: string
  authors: string[]
  year: number | null
  series: string
  seriesNo: number | null
  status: Status
  format: Format
  finishedYear: number | null
  finishedMonth: number | null
  finishedDay: number | null
  rating: number | null
  notes: string
  /** An org link's id in the entry ([[id:…][Title]]): the book's notes in Org. */
  orgId: string | null
  /** False for what is not a book (a podcast, a magazine, a link to an article): left out unless ticked. */
  isBook: boolean
}

const nullable = (type: string) => ({ type: [type, 'null'] })

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['entries'],
  properties: {
    entries: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['query', 'title', 'authors', 'year', 'series', 'seriesNo', 'status', 'format', 'finishedYear', 'finishedMonth', 'finishedDay', 'rating', 'notes', 'orgId', 'isBook'],
        properties: {
          query: { type: 'string' },
          title: { type: 'string' },
          authors: { type: 'array', items: { type: 'string' } },
          year: nullable('integer'),
          series: { type: 'string' },
          seriesNo: nullable('number'),
          status: { type: 'string', enum: ['want', 'reading', 'read', 'dropped'] },
          format: { type: 'string', enum: ['book', 'graphic', 'audio', 'ebook'] },
          finishedYear: nullable('integer'),
          finishedMonth: nullable('integer'),
          finishedDay: nullable('integer'),
          rating: nullable('number'),
          notes: { type: 'string' },
          orgId: nullable('string'),
          isBook: { type: 'boolean' },
        },
      },
    },
  },
}

const SYSTEM = `You read a person's own reading log, written by hand in an org-mode or plain text file, and list every entry in it as structured data so it can be imported into a reading tracker. You extract; you never invent.

For each entry, in the order they appear:
- title: the book's title as a catalogue would have it, with spelling fixed only when the mistake is obvious ("Twiglight" -> "Twilight"). Drop org markup: /italics/, [[id:...][Title]] links (keep the Title), numbering like "16)" or "1.", and day prefixes like "Jan 11.".
- authors: people in natural order ("Ito, Junji" -> "Junji Ito"; "Palahniuk, C." -> "C. Palahniuk"; "Vaughan, Brian K." -> "Brian K. Vaughan"). Writer first, then artists. Empty if not given; do not guess an author who is not written.
- year: the publication year if the entry gives one, like "(2019)". Null for "()", "(20??)", "(196x)" or none.
- series and seriesNo: "Paper Girls 3" -> series "Paper Girls", seriesNo 3; "The Department of Truth Vol 6" -> "The Department of Truth", 6. Title stays the whole title ("Paper Girls 3"). Empty and null when not part of a series.
- status: "read" under a Read heading or a dated month; "want" under Want to Read; "reading" under Reading/Listening or when the entry says it is in progress ("midway", "half done"); "dropped" when it says it was given up.
- format: "audio" for audiobooks and radio plays; "graphic" for graphic novels, comics and manga (yes for Junji Ito, Moebius, Paper Girls and the like, also when the entry does not say so but the work is plainly a comic); "ebook" only when said; else "book".
- finishedYear, finishedMonth, finishedDay: from the headings it sits under ("** 2026" then "*** October" -> 2026, 10) and a day if one is written ("Jan 11." -> 11). Months as numbers 1-12. Null when not known.
- rating: a score written as "3/5" or "2.5/5", as a number out of 5. Null when none.
- notes: everything else the person wrote about it (summaries, opinions, asides), word for word, keeping their own wording, spelling and line breaks. Leave out only what you moved into the other fields, such as the rating or "Audiobook". Empty string if none.
- orgId: the id from an [[id:...][...]] link in the entry, without "id:". Null if none.
- isBook: false for podcasts, magazines, courses, links to articles or papers, and vague items with no title ("bunch of history podcasts", "Bookkeeping"); true otherwise. Still list them.
- query: the title and the main author's surname, for searching a library catalogue ("Remina Ito", "The Hallmarked Man Galbraith"). For a series volume include the number.

Ignore headings, tags, and lines that are not entries. An indented continuation belongs to the entry above it.`

const MAX_TEXT = 120_000

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const monthOf = (s: string) => { const i = MONTH_NAMES.indexOf(s.toLowerCase().slice(0, 3)); return i >= 0 ? i + 1 : null }

/**
 * One book per line: what is left without a model. Headings that are a year
 * ("** 2026"), a month ("*** October (31 books)") or a shelf ("* Want to Read")
 * set the date and status of the lines under them; any other line is a book.
 * "Surname, F. (2020). Title. notes" gives author, year, title and notes; a
 * rating like 3/5 and the word Audiobook are picked out. Rougher than Claude:
 * the review shows each one to put right.
 */
function byLine(text: string): ParsedEntry[] {
  let year: number | null = null
  let month: number | null = null
  let status: Status = 'read'
  const out: ParsedEntry[] = []
  for (const raw of text.split(/\r?\n/)) {
    const heading = /^(\*+)\s+(.*)$/.exec(raw)
    const line = (heading ? heading[2] : raw).replace(/\s+:[\w:]+:\s*$/, '').trim()
    if (!line || /^:|^#\+|^https?:\/\//.test(line)) continue
    if (heading) {
      if (/^(19|20)\d{2}$/.test(line)) { year = Number(line); month = null; continue }
      const first = /^([A-Za-z]{3,9})\b/.exec(line)?.[1]
      if (first && monthOf(first) && !/,|\.\s/.test(line)) { month = monthOf(first); continue }
      if (/^want to read/i.test(line)) { status = 'want'; year = null; month = null; continue }
      if (/^(reading|listening)\b/i.test(line)) { status = 'reading'; year = null; month = null; continue }
      if (/^read$/i.test(line)) { status = 'read'; continue }
      if (/^(tags|some ?time)\b/i.test(line)) continue
    } else if (out.length && (/^\s/.test(raw) || /^[a-z]/.test(line))) {
      // An indented or lower-case line goes on the notes of the entry above.
      out[out.length - 1].notes += `\n${line}`
      continue
    }
    let rest = line.replace(/^(\d+[.)]|[-+])\s*/, '')
    // "Jan 11. Stella Maris": the day it was finished.
    let day: number | null = null
    let dayMonth: number | null = null
    const dated = /^([A-Z][a-z]{2})\s+(\d{1,2})\.\s*/.exec(rest)
    if (dated && monthOf(dated[1])) { dayMonth = monthOf(dated[1]); day = Number(dated[2]); rest = rest.slice(dated[0].length) }
    const orgId = /\[\[id:([^\]]+)\]/.exec(rest)?.[1] ?? null
    const link = /\[\[https?:/.test(rest)
    rest = rest.replace(/\[\[[^\]]*\]\[([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1').replace(/\/+([^/]+?)\/+/g, '$1')
    if (!rest) continue
    const rating = /\b(\d(?:\.5)?)\/5\b/.exec(rest)
    const audio = /\baudio ?book\b/i.test(rest)
    const published = /\((\d{4})\)/.exec(rest)
    rest = rest.replace(/\s*\b\d(\.5)?\/5\b\.?/g, ' ').replace(/\((\d{4}|[^)]{0,6})\)\.?/g, ' ')
    const parts = rest.split(/\.\s+|\s{2,}/).map((x) => x.trim()).filter((x) => x && !/^audio ?book\.?$/i.test(x))
    // "Ito, Junji. Remina." or "Ellsworth, Theo; VanderMeer, Jeff. Secret Life.": authors first, when the
    // line is numbered, the names are initials, or a year in brackets follows. Else "Salem's Lot, Stephen King".
    const names = (parts[0] ?? '').split(/\s*;\s*/)
    const surnameFirst = names.every((n) => /^[^,]{2,40},\s*[\p{L}.' -]{0,30}$/u.test(n))
    const initials = names.every((n) => /,\s*(\p{Lu}\.?\s*){0,3}$|,.*\./u.test(n))
    const authorFirst = !!parts[1] && surnameFirst && (/^\d+[.)]/.test(line) || initials || !!published)
    let title = parts[0] ?? rest
    let authors: string[] = []
    let notesFrom = 1
    if (authorFirst) {
      authors = names.map((n) => naturalName(n.replace(/[\s.,]+$/, '')).split(' ')
        .map((w, i, all) => (i < all.length - 1 && /^\p{Lu}$/u.test(w) ? `${w}.` : w)).join(' '))
        .filter((n) => /\p{L}/u.test(n))
      title = parts[1]
      notesFrom = 2
    } else if (/,/.test(title)) {
      const [t, a] = title.split(/,\s*/, 2)
      title = t
      if (a && /^\p{Lu}/u.test(a) && a.split(' ').length <= 4) authors = [a.replace(/[.;]$/, '')]
    }
    // "13) ... (). All Tomorrow's Parties": the title after an author left as dots.
    if (!/\p{L}/u.test(title) && parts[notesFrom]) { title = parts[notesFrom]; notesFrom++ }
    title = title.replace(/\.$/, '').trim()
    const notes = parts.slice(notesFrom).join('. ').trim()
    out.push({
      query: `${title} ${authors[0]?.split(' ').pop() ?? ''}`.trim().slice(0, 120), title: title.slice(0, 300), authors,
      year: published ? Number(published[1]) : null, series: '', seriesNo: null, status, format: audio ? 'audio' : 'book',
      finishedYear: status === 'read' ? year : null, finishedMonth: status === 'read' && year ? dayMonth ?? month : null,
      finishedDay: status === 'read' && year ? day : null,
      rating: rating ? Number(rating[1]) : null, notes, orgId, isBook: !link && !/\b(podcast|magazines?)\b/i.test(line),
    })
    if (out.length >= 1000) break
  }
  return out
}

const okNum = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null)

/** The entries in a hand-written reading list. */
export async function parseList(text: string, o: { byLine?: boolean } = {}): Promise<{ entries: ParsedEntry[]; by: 'model' | 'line' }> {
  const t = text.trim()
  if (!t) throw new AppError('Paste the list to import')
  if (t.length > MAX_TEXT) throw new AppError('That is too long to read at once: import it in parts')
  const complete = readingHost().complete
  if (!complete || o.byLine) return { entries: byLine(t), by: 'line' }
  const today = new Date().toISOString().slice(0, 10)
  let out: { entries?: ParsedEntry[] }
  try {
    out = await complete({ system: SYSTEM, prompt: `Today is ${today}.\n\n<reading_log>\n${t}\n</reading_log>`, schema: SCHEMA }) as { entries?: ParsedEntry[] }
  } catch (e) {
    console.error('[books] reading the list', e)
    throw new AppError(`Claude could not read the list: ${e instanceof Error ? e.message : 'no answer'}. You can take it a book per line instead.`, 502)
  }
  const entries = (out.entries ?? []).filter((e) => e && typeof e.title === 'string' && e.title.trim()).map((e) => ({
    ...e,
    year: okNum(e.year, -3000, 2200),
    finishedYear: okNum(e.finishedYear, 1900, 2200),
    finishedMonth: okNum(e.finishedMonth, 1, 12),
    finishedDay: okNum(e.finishedDay, 1, 31),
    rating: okNum(e.rating, 0, 5),
  }))
  return { entries, by: 'model' }
}
