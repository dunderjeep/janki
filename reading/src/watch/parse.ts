/**
 * A watch list written by hand, read into titles to import. The host's
 * language model does it, since such lists are written every which way
 * ("Robot Jox", "* TODO scarpetta - nicole kidman is a medical examiner",
 * "Real Life - Albert Brooks Bill hader recommend", an org link to a review,
 * a heading of horror films with the films under it). Without a model, each
 * line is one title.
 */
import { AppError } from '@janki/app-kit/api'
import { readingHost } from '../host'
import type { Kind } from './lookup'
import type { Status } from './store'

export type ParsedEntry = {
  /** What to search for: the title, and a year or a name when that tells it apart. */
  query: string
  title: string
  kind: Kind
  year: number | null
  /** Names written with it: the director, the cast. */
  people: string[]
  status: Status
  finishedYear: number | null
  finishedMonth: number | null
  finishedDay: number | null
  rating: number | null
  /** What the person wrote about it, word for word. */
  notes: string
  recommendedBy: string
  /** The heading it sits under, or a list it is part of: "Halloween/horror movies", "Video Nasties". */
  tags: string[]
  /** A link written with it: a review, a trailer, the film itself. */
  link: string | null
  orgId: string | null
  /** False for what is not one thing to watch (a link to a list of films, "danzig movies", a note): left out unless ticked. */
  isTitle: boolean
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
        required: ['query', 'title', 'kind', 'year', 'people', 'status', 'finishedYear', 'finishedMonth', 'finishedDay', 'rating', 'notes', 'recommendedBy', 'tags', 'link', 'orgId', 'isTitle'],
        properties: {
          query: { type: 'string' },
          title: { type: 'string' },
          kind: { type: 'string', enum: ['movie', 'series', 'mini', 'special', 'short', 'video'] },
          year: nullable('integer'),
          people: { type: 'array', items: { type: 'string' } },
          status: { type: 'string', enum: ['want', 'watching', 'watched', 'dropped'] },
          finishedYear: nullable('integer'),
          finishedMonth: nullable('integer'),
          finishedDay: nullable('integer'),
          rating: nullable('number'),
          notes: { type: 'string' },
          recommendedBy: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          link: nullable('string'),
          orgId: nullable('string'),
          isTitle: { type: 'boolean' },
        },
      },
    },
  },
}

const SYSTEM = `You read a person's own watch list (movies, TV series, stand-up specials, documentaries), written by hand in an org-mode or plain text file, and list every entry in it as structured data so it can be imported into a watch tracker. You extract; you never invent.

For each entry, in the order they appear:
- title: the film or show's title as IMDb would have it, with spelling and capitals fixed only when the mistake is obvious ("ponty pool" -> "Pontypool", "the bird with the crystal plummage" -> "The Bird with the Crystal Plumage", "seletive outrage" -> "Selective Outrage"). Drop org markup ([[url][Title]] links keep the Title; TODO/DONE keywords; numbering like "1.").
- kind: "series" for TV and streaming series and kids' shows; "mini" for a limited series; "special" for a stand-up or comedy special; "short" for a short film; "video" for a YouTube video that is not a film; else "movie" (documentaries are movies).
- year: only when written, like "the fly (1958)". Null otherwise.
- people: directors and actors the entry names ("Joe Dante", "Sophie Turner"), in natural order. Not the person who recommended it.
- status: "watched" for DONE, or when the entry says it was seen ("watched?" with a question mark is still "want"); "dropped" when it says it was given up; "watching" when in progress; otherwise "want".
- finishedYear, finishedMonth, finishedDay: from a CLOSED: [2026-05-24 Sun 14:05] line under a DONE entry. Null when not known.
- rating: a score written as "3/5", as a number out of 5. Null when none.
- notes: everything else the person wrote about it (descriptions, who is in it, where it is streaming, opinions), word for word, keeping their wording. Empty string if none.
- recommendedBy: who said to watch it, from words like "kostanski rec", "bill hader pick", "times recommendation", "(fave of John Wilson)". The name as written, capitalised ("Kostanski", "Bill Hader", "The Times"). Empty if none.
- tags: the heading an entry sits under when that heading is a group ("Halloween/horror movies" -> ["Horror"]; a "Video Nasties" section -> ["Video Nasties"]), and a group named in the line itself ("Bill Hader recommendations"). Short, Title Case. Empty if none.
- link: the URL in the entry ([[https://...][Title]] or a bare URL), else null.
- orgId: the id from an [[id:...][...]] link in the entry, without "id:". Null if none.
- isTitle: false for a link to a list or article of many films ("Letterboxd top 50 Horror Films of 2022", "Criterion Owen Kline's Top 10"), a box set or a director's whole work ("Fellini box set", "danzig movies", "Maysles brothers documentaries"), and anything with no title ("dr ", an empty TODO). True otherwise. Still list them.
- query: the title, plus the year or a name when that tells it apart from others of the same name ("Waves 2019", "The Fly 1958", "Real Life Albert Brooks").

A long passage of prose that lists films (an essay pasted in) yields one entry per film it recommends, with the section it is in as a tag, and the prose itself is not copied into notes beyond a one-line description of that film. An entry's name is written once even when the list has it twice: list each time it appears; duplicates are handled later. Ignore #+ lines, :PROPERTIES: drawers and blank headings.`

const MAX_TEXT = 120_000

/** One title per line: what is left without a model. "Title - note" or "Title, Director"; DONE with CLOSED gives the date; a heading with entries under it is their tag. */
function byLine(text: string): ParsedEntry[] {
  const out: ParsedEntry[] = []
  let tag: string | null = null
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    if (/^\s*(:|#\+)/.test(raw) || !raw.trim()) continue
    const closed = /^\s*CLOSED:\s*\[(\d{4})-(\d{2})-(\d{2})/.exec(raw)
    if (closed) {
      const last = out[out.length - 1]
      if (last && last.status === 'watched') { last.finishedYear = Number(closed[1]); last.finishedMonth = Number(closed[2]); last.finishedDay = Number(closed[3]) }
      continue
    }
    const heading = /^(\*+)\s+(.*)$/.exec(raw)
    const depth = heading ? heading[1].length : 0
    let line = (heading ? heading[2] : raw).replace(/\s+:[\w:]+:\s*$/, '').trim()
    const done = /^DONE\b/.test(line)
    line = line.replace(/^(TODO|DONE)\b\s*/, '').trim()
    if (!line) continue
    // A top heading with children under it is a group of them, not a title.
    if (depth === 1 && /^\*\*\s/.test(lines[i + 1] ?? '')) { tag = line.replace(/\s*(movies|films|list)$/i, '').trim(); continue }
    if (depth === 1) tag = null
    const link = /\[\[(https?:[^\]]+)\]/.exec(line)?.[1] ?? (/^https?:\/\/\S+$/.test(line) ? line : null)
    const orgId = /\[\[id:([^\]]+)\]/.exec(line)?.[1] ?? null
    // "[[url][Title]] what it is": the link's words are the title, the rest is notes.
    const labelled = /^\[\[[^\]]*\]\[([^\]]*)\]\]\s*[-–,]?\s*(.*)$/.exec(line)
    line = line.replace(/\[\[[^\]]*\]\[([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1').trim()
    const [name, ...rest] = labelled ? [labelled[1], labelled[2]].filter(Boolean) : line.split(/\s+-\s+|\s+–\s+|,\s+|\s{2,}/)
    const title = (name ?? line).replace(/[\s?]+$/, '').trim()
    const notes = rest.join(' - ').trim()
    const rec = /(?:^|\s)([A-Z][\w.]+(?:\s[A-Z][\w.]+)?)\s+(?:rec|recommend|recommendation|pick)\b/i.exec(notes)?.[1] ?? ''
    out.push({
      query: link && title === line ? link : title.slice(0, 120), title: title.slice(0, 300), kind: /\b(show|series|netflix|hulu)\b/i.test(notes) ? 'series' : 'movie',
      year: Number(/\((\d{4})\)/.exec(title)?.[1]) || null, people: [], status: done ? 'watched' : 'want',
      finishedYear: null, finishedMonth: null, finishedDay: null, rating: null, notes, recommendedBy: rec,
      tags: tag ? [tag] : [], link, orgId, isTitle: title.length > 2 && !/letterboxd\.com\/.*\/list\//.test(link ?? ''),
    })
    if (out.length >= 1000) break
  }
  return out
}

const okNum = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null)

export async function parseList(text: string, o: { byLine?: boolean } = {}): Promise<{ entries: ParsedEntry[]; by: 'model' | 'line' }> {
  const t = text.trim()
  if (!t) throw new AppError('Paste the list to import')
  if (t.length > MAX_TEXT) throw new AppError('That is too long to read at once: import it in parts')
  const complete = readingHost().complete
  if (!complete || o.byLine) return { entries: byLine(t), by: 'line' }
  const today = new Date().toISOString().slice(0, 10)
  let out: { entries?: ParsedEntry[] }
  try {
    out = await complete({ system: SYSTEM, prompt: `Today is ${today}.\n\n<watch_list>\n${t}\n</watch_list>`, schema: SCHEMA }) as { entries?: ParsedEntry[] }
  } catch (e) {
    console.error('[watch] reading the list', e)
    throw new AppError(`Claude could not read the list: ${e instanceof Error ? e.message : 'no answer'}. You can take it a title per line instead.`, 502)
  }
  const entries = (out.entries ?? []).filter((e) => e && typeof e.title === 'string' && e.title.trim()).map((e) => ({
    ...e,
    year: okNum(e.year, 1870, 2200),
    finishedYear: okNum(e.finishedYear, 1900, 2200),
    finishedMonth: okNum(e.finishedMonth, 1, 12),
    finishedDay: okNum(e.finishedDay, 1, 31),
    rating: okNum(e.rating, 0, 5),
    tags: Array.isArray(e.tags) ? e.tags : [],
    people: Array.isArray(e.people) ? e.people : [],
  }))
  return { entries, by: 'model' }
}
