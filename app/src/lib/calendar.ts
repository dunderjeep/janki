/**
 * Next's calendar, over your notes. Nothing is kept anywhere else: an event is
 * an org heading with an active timestamp (org's "appointment"), in
 * schedule.org unless it already lives somewhere; a task shows on its
 * SCHEDULED and DEADLINE days; anniversaries are org's diary lines. So Emacs's
 * agenda and this calendar always show the same thing.
 *
 * Edits find a heading by its position and check its title, as the agenda
 * panels do, so a note changed elsewhere in between is refused, not mangled.
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import {
  NOTE, deleteSubtree, noteAt, occurrences, parseTimestamp, rangeAgenda, setProperty, setTodo, timestampText, updateNoteAt,
  type CalEntry, type Heading, type Timestamp,
} from 'notes/server'
import { db } from '@/db'
import { AGENDA_NOTES } from './orgAgenda'
import { DOMAINS } from './chains/domains'
import { ChainError } from './chains/errors'
import { checkRemind } from './remind'

export type { CalEntry }

/** Where a new event goes. */
export const EVENTS_NOTE = process.env.NOTES_EVENTS ?? 'schedule.org'
/** Every note the calendar reads: the agenda files and Next's own lists. */
export const CAL_NOTES = [...new Set([EVENTS_NOTE, ...AGENDA_NOTES, ...DOMAINS.map((d) => d.file)])]

/** Next's place (life, money) for a note, so a task can be snoozed or found in Next. */
export const placeOf = (file: string) => DOMAINS.find((d) => d.file === file)?.key ?? null

const ISO = /^\d{4}-\d{2}-\d{2}$/
const HM = /^([01]\d|2[0-3]):[0-5]\d$/
const REPEAT = /^\.?\+{1,2}\d+[dwmy]$/
const RANGE = /<(\d{4}-\d{2}-\d{2})[^>\n]*>--<(\d{4}-\d{2}-\d{2})[^>\n]*>/
const ACTIVE = /<\d{4}-\d{2}-\d{2}[^>\n]*>/g

const DAY = 86_400_000
const toDay = (s: string) => Date.parse(`${s}T00:00:00Z`)
const fromDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const addDays = (d: string, n: number) => fromDay(toDay(d) + n * DAY)
const weekday = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })

export async function calendarRange(did: string, from: string, to: string) {
  const entries = (await rangeAgenda(did, CAL_NOTES, from, to)).map((e) => ({ ...e, place: placeOf(e.file) }))
  // Which days have a daily, so each day can lead to it.
  const { rows } = await db.execute<{ path: string }>(sql`
    SELECT value->>'path' AS path FROM notes.records
     WHERE did = ${did} AND collection = ${NOTE}
       AND value->>'path' BETWEEN ${`daily/${from}.org`} AND ${`daily/${to}.org`}`)
  const dailies = rows.map((r) => r.path.slice(6, 16)).filter((d) => ISO.test(d))
  return { entries, dailies, eventsNote: EVENTS_NOTE }
}

/** What the editor sends for an event: one day (with times or not), or a range of whole days. */
export type EventInput = {
  title: string
  date: string
  endDate?: string | null
  time?: string | null
  endTime?: string | null
  repeat?: string | null
  location?: string | null
  /** When to send a reminder: "1h 15m", "08:30"; left out keeps what it has. */
  remind?: string | null
  notes?: string | null
  tags?: string[]
}

function checked(e: EventInput): EventInput {
  const title = (e.title ?? '').replace(/[\r\n]+/g, ' ').trim()
  if (!title) throw new ChainError('An event needs a name')
  if (title.length > 300) throw new ChainError('That name is too long')
  if (!ISO.test(e.date)) throw new ChainError('A day is YYYY-MM-DD')
  if (e.endDate && (!ISO.test(e.endDate) || e.endDate < e.date)) throw new ChainError('It cannot end before it starts')
  if (e.time && !HM.test(e.time)) throw new ChainError('A time is HH:MM')
  if (e.endTime && (!HM.test(e.endTime) || !e.time)) throw new ChainError('An end time needs a start time')
  if (e.time && e.endTime && e.endTime <= e.time && !(e.endDate && e.endDate > e.date)) throw new ChainError('It cannot end before it starts')
  if (e.repeat && !REPEAT.test(e.repeat)) throw new ChainError('A repeat is like +1w')
  const tags = (e.tags ?? []).map((t) => t.replace(/[^\p{L}\p{N}_@#%]/gu, '')).filter(Boolean).slice(0, 8)
  let remind = e.remind
  if (remind !== undefined) {
    const r = checkRemind(remind)
    if (r.bad) throw new ChainError(`A reminder is like 1h, 15m, 1d or 08:30, not "${r.bad}"`)
    remind = r.value
  }
  return { ...e, title, tags, remind, location: e.location?.trim().slice(0, 200) || null, notes: e.notes?.trim().slice(0, 5000) || null }
}

const stamp = (date: string, time?: string | null, endTime?: string | null, repeat?: string | null): Timestamp => ({
  active: true, date, day: weekday(date), ...(time ? { time } : {}), ...(time && endTime ? { endTime } : {}), ...(repeat ? { repeat } : {}),
})

/** The org timestamp for an event: <2026-11-25 Wed 14:00-15:00 +1w>, or a range <a>--<b> across days. */
export function whenText(e: EventInput): string {
  if (e.endDate && e.endDate > e.date) {
    return `${timestampText(stamp(e.date, e.time))}--${timestampText(stamp(e.endDate, e.endTime ?? (e.time ? e.time : null)))}`
  }
  return timestampText(stamp(e.date, e.time, e.endTime, e.repeat))
}

export async function createEvent(did: string, input: EventInput): Promise<{ file: string }> {
  const e = checked(input)
  await updateNoteAt(did, EVENTS_NOTE, (note) => {
    const h: Heading = {
      level: 1,
      title: e.title,
      ...(e.tags?.length ? { tags: e.tags } : {}),
      properties: [{ key: 'ID', value: randomUUID() }, ...(e.location ? [{ key: 'LOCATION', value: e.location }] : []), ...(e.remind ? [{ key: 'REMIND', value: e.remind }] : [])],
      body: [whenText(e), e.notes].filter(Boolean).join('\n'),
    }
    note.headings.push(h)
  }, { create: () => ({ $type: NOTE, title: 'Schedule', path: EVENTS_NOTE, headings: [], createdAt: new Date().toISOString() }) })
  return { file: EVENTS_NOTE }
}

/** Which entry: where it is, what it was called (checked), what kind, and which day's occurrence. */
export type EntryRef = { file: string; pos: number; title: string; kind: CalEntry['kind']; date: string }

function checkRef(r: EntryRef): EntryRef {
  if (!CAL_NOTES.includes(r.file)) throw new ChainError('The calendar does not edit that note')
  if (!Number.isInteger(r.pos) || r.pos < 1) throw new ChainError('Which heading?')
  if (!ISO.test(r.date)) throw new ChainError('A day is YYYY-MM-DD')
  if (!['event', 'scheduled', 'deadline', 'anniversary'].includes(r.kind)) throw new ChainError('What kind of entry?')
  if (r.kind === 'anniversary') throw new ChainError('Anniversaries are diary lines: change them in the note')
  return r
}

/** The heading a ref means, or a refusal if it is not there any more. */
function headingOf(hs: Heading[], r: EntryRef): Heading {
  const h = hs[r.pos - 1]
  // The title as listed may include a timestamp written into the heading itself.
  if (h && (h.title === r.title || h.title.replace(ACTIVE, '').trim() === r.title.replace(ACTIVE, '').trim())) return h
  throw new ChainError('That changed since the calendar read it: reload and try again', 409)
}

/** The timestamp text in a heading that puts it on `date`, and where it is. */
function findStamp(h: Heading, date: string): { where: 'title' | 'body'; text: string; ts: Timestamp; end: string | null } | null {
  for (const where of ['body', 'title'] as const) {
    const src = (where === 'body' ? h.body : h.title) ?? ''
    const range = RANGE.exec(src)
    if (range && range[1] <= date && range[2] >= date) {
      const ts = parseTimestamp(range[0].split('--')[0])
      if (ts) return { where, text: range[0], ts, end: range[2] }
    }
    for (const m of src.replace(RANGE, '').matchAll(ACTIVE)) {
      const ts = parseTimestamp(m[0])
      if (ts && occurrences(ts.date, ts.repeat, date, date).length) return { where, text: m[0], ts, end: null }
    }
  }
  return null
}

function putStamp(h: Heading, found: { where: 'title' | 'body'; text: string } | null, text: string) {
  if (!found) {
    h.body = h.body ? `${text}\n${h.body}` : text
  } else if (found.where === 'body') {
    h.body = (h.body ?? '').replace(found.text, text)
  } else {
    h.title = h.title.replace(found.text, '').trim()
    h.body = h.body ? `${text}\n${h.body}` : text
  }
}

/** Changes an entry from the editor. A task keeps its TODO and moves its SCHEDULED or DEADLINE. */
export async function updateEntry(did: string, ref: EntryRef, input: EventInput, { notesEditable = false } = {}) {
  const r = checkRef(ref)
  const e = checked(input)
  await updateNoteAt(did, r.file, (note) => {
    const h = headingOf(note.headings, r)
    if (r.kind === 'event') {
      const found = findStamp(h, r.date)
      putStamp(h, found, whenText(e))
      if (notesEditable && r.file === EVENTS_NOTE) {
        const when = (h.body ?? '').match(RANGE)?.[0] ?? (h.body ?? '').match(ACTIVE)?.[0] ?? whenText(e)
        h.body = [when, e.notes].filter(Boolean).join('\n')
      }
    } else {
      const key = r.kind === 'scheduled' ? 'scheduled' : 'deadline'
      const old = h[key]
      h[key] = { ...(old ?? {}), ...stamp(e.date, e.time, e.endTime, e.repeat ?? null) }
      if (!e.repeat) delete h[key]!.repeat
      if (!e.time) { delete h[key]!.time; delete h[key]!.endTime }
    }
    h.title = e.title
    if (e.tags) h.tags = e.tags.length ? e.tags : undefined
    if (!h.tags) delete h.tags
    setProperty(h, 'LOCATION', e.location ?? null)
    if (e.remind !== undefined) setProperty(h, 'REMIND', e.remind)
  })
}

/**
 * Moves an occurrence to another day and time, by dragging. A repeat moves its
 * whole series by the same number of days, as org has no single-occurrence moves.
 */
export async function moveEntry(did: string, ref: EntryRef, to: { date: string; time: string | null; endTime: string | null }) {
  const r = checkRef(ref)
  if (!ISO.test(to.date)) throw new ChainError('A day is YYYY-MM-DD')
  if ((to.time && !HM.test(to.time)) || (to.endTime && !HM.test(to.endTime))) throw new ChainError('A time is HH:MM')
  const shift = Math.round((toDay(to.date) - toDay(r.date)) / DAY)
  return updateNoteAt(did, r.file, (note) => {
    const h = headingOf(note.headings, r)
    const timed = (ts: Timestamp): Timestamp => {
      const out: Timestamp = { ...ts, date: addDays(ts.date, shift), day: weekday(addDays(ts.date, shift)) }
      if (to.time) { out.time = to.time; if (to.endTime) out.endTime = to.endTime; else delete out.endTime }
      else { delete out.time; delete out.endTime }
      return out
    }
    if (r.kind === 'event') {
      const found = findStamp(h, r.date)
      if (!found) throw new ChainError('Could not find that time in the note', 409)
      if (found.end) {
        const end = parseTimestamp(found.text.split('--')[1])!
        const len = Math.round((toDay(found.end) - toDay(found.ts.date)) / DAY)
        const start = timed(found.ts)
        putStamp(h, found, `${timestampText(start)}--${timestampText({ ...end, date: addDays(start.date, len), day: weekday(addDays(start.date, len)) })}`)
      } else {
        putStamp(h, found, timestampText(timed(found.ts)))
      }
      return { series: !!found.ts.repeat }
    }
    const key = r.kind === 'scheduled' ? 'scheduled' : 'deadline'
    const old = h[key]
    if (!old) throw new ChainError('That has no date any more', 409)
    h[key] = timed(old)
    return { series: !!old.repeat }
  })
}

/**
 * Removes an entry from the calendar: an event of schedule.org is deleted
 * with its heading; an appointment elsewhere loses only its timestamp; a task
 * loses only its SCHEDULED or DEADLINE, and stays a task.
 */
export async function removeEntry(did: string, ref: EntryRef) {
  const r = checkRef(ref)
  const found = await noteAt(did, r.file)
  const h = found ? headingOf(found.note.headings, r) : null
  if (!h) throw new ChainError('That is no longer there', 404)
  // Only a plain event of schedule.org with nothing under it goes whole; anything else keeps its heading.
  const below = found!.note.headings[r.pos]
  const pure = r.kind === 'event' && r.file === EVENTS_NOTE && !h.todo && (!below || below.level <= h.level)
  if (pure) return deleteSubtree(did, r.file, r.pos, h.title)
  await updateNoteAt(did, r.file, (note) => {
    const x = headingOf(note.headings, r)
    if (r.kind === 'event') {
      const f = findStamp(x, r.date)
      if (!f) throw new ChainError('Could not find that time in the note', 409)
      if (f.where === 'body') x.body = (x.body ?? '').replace(new RegExp(`^\\s*${f.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$\\n?`, 'm'), '').replace(f.text, '')
      else x.title = x.title.replace(f.text, '').trim()
    } else {
      delete x[r.kind === 'scheduled' ? 'scheduled' : 'deadline']
    }
  })
}

/** Marks a task done (a repeating one moves on to its next date, as org does). */
export async function finishEntry(did: string, ref: EntryRef) {
  const r = checkRef(ref)
  const found = await noteAt(did, r.file)
  const h = found ? headingOf(found.note.headings, r) : null
  if (!h?.todo) throw new ChainError('Only a task can be done')
  return setTodo(did, r.file, r.pos, 'DONE')
}
