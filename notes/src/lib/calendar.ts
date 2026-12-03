/**
 * Everything dated in some notes over a span of days, for a calendar: what
 * org-agenda's week or month view shows, but as data. Each repeat is its own
 * occurrence; nothing is gathered onto "today" (that is dayAgenda's job).
 *
 *   appointments  plain active timestamps in a heading or its text, ranges
 *                 included: <2026-11-25 Wed 14:00-15:00>, <…>--<…>
 *   scheduled     SCHEDULED: on a heading
 *   deadline      DEADLINE: on a heading
 *   anniversary   %%(org-anniversary 1990 6 30) Lily is %d
 */
import { sql } from 'drizzle-orm'
import { AppError } from '@janki/app-kit/api'
import { db } from '../host'
import { DAY, fromDay, toDay } from './dates'
import { parseTimestamp } from './org'
import type { Timestamp } from './types'

export type CalEntry = {
  /** Unique within a range: the place, the kind and the day. */
  key: string
  kind: 'event' | 'scheduled' | 'deadline' | 'anniversary'
  /** The day this occurrence starts. */
  date: string
  /** The last day of a range (<a>--<b>), inclusive; null for one day. */
  endDate: string | null
  time: string | null
  endTime: string | null
  heading: string
  todo: string | null
  done: boolean
  priority: string | null
  tags: string[]
  /** The repeater (+1w), so a calendar can say a move moves the series. */
  repeat: string | null
  file: string
  /** The heading's position in the note (1-based), for edits. */
  pos: number
  /** The heading's own org id, or the nearest linkable one above it. */
  node: string | null
  /** Properties a calendar cares about. */
  location: string | null
  /** Its :REMIND: property: when to send a reminder ("1h 15m", "08:30"). */
  remind: string | null
  chainId: string | null
  /** Titles above it, from the note down. */
  olp: string[]
  /** Its text without timestamps, short. */
  notes: string
  /**
   * Whether `notes` is all of its text bar the timestamps, so an editor can
   * write it back without losing anything (drawers, clock lines, a long body).
   */
  notesEditable: boolean
}

type Row = {
  path: string; idx: number; title: string; todo: string | null; done: boolean; priority: string | null
  scheduled_ts: Timestamp | null; deadline_ts: Timestamp | null; body: string; all_tags: string[]
  node_org_id: string | null; properties: Record<string, string>; olp: string[]
}

const ISO = /^\d{4}-\d{2}-\d{2}$/
const RANGE = /<(\d{4}-\d{2}-\d{2})[^>\n]*>--<(\d{4}-\d{2}-\d{2})[^>\n]*>/g
const ACTIVE = /<\d{4}-\d{2}-\d{2}[^>\n]*>/g
const ANNIVERSARY = /^%%\(org-anniversary\s+(\d{4})\s+(\d{1,2})\s+(\d{1,2})\)\s*(.*)$/

/**
 * Every day a timestamp lands on within [from, to]. Days and weeks jump
 * straight to the span, so a daily habit started years ago costs nothing.
 */
export function occurrences(start: string, repeat: string | null | undefined, from: string, to: string): string[] {
  const m = repeat && /(\d+)([dwmy])/.exec(repeat)
  const n = m ? Number(m[1]) : 0
  if (!m || !n) return start >= from && start <= to ? [start] : []
  const out: string[] = []
  if (m[2] === 'd' || m[2] === 'w') {
    const step = n * (m[2] === 'w' ? 7 : 1) * DAY
    const s = toDay(start)
    const k = Math.max(0, Math.ceil((toDay(from) - s) / step))
    for (let t = s + k * step; t <= toDay(to); t += step) out.push(fromDay(t))
    return out
  }
  const d = new Date(toDay(start))
  const day = d.getUTCDate()
  for (let i = 0; i < 5000; i++) {
    const iso = fromDay(d.getTime())
    if (iso > to) break
    if (iso >= from) out.push(iso)
    // Months as org counts them: from the original day, clamped to the month's end.
    if (m[2] === 'm') d.setUTCMonth(d.getUTCMonth() + n, 1)
    else d.setUTCFullYear(d.getUTCFullYear() + n, d.getUTCMonth(), 1)
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
    d.setUTCDate(Math.min(day, last))
  }
  return out
}

/** A heading's text as a calendar shows it: no timestamps, drawers or diary lines, short. */
function notesOf(body: string): string {
  return body
    .split('\n')
    .filter((l) => !/^\s*(%%\(|:[A-Z_]+:|CLOCK:|- State )/.test(l))
    .join('\n')
    .replace(RANGE, '')
    .replace(ACTIVE, '')
    .trim()
    .slice(0, 400)
}

export async function rangeAgenda(did: string, paths: string[], from: string, to: string,
  { skipDone = true }: { skipDone?: boolean } = {}): Promise<CalEntry[]> {
  if (!ISO.test(from) || !ISO.test(to) || from > to) throw new AppError('A range is two dates, YYYY-MM-DD, in order')
  if ((toDay(to) - toDay(from)) / DAY > 400) throw new AppError('That range is too long')
  if (!paths.length) return []
  const list = sql`ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(paths)}::jsonb))`
  const { rows } = await db.execute<Row>(sql`
    SELECT r.value->>'path' AS path, h.idx, h.title, h.todo, h.done, h.priority, h.scheduled_ts, h.deadline_ts, h.body,
           h.all_tags, h.node_org_id, h.properties, h.olp
      FROM notes.headings h JOIN notes.records r USING (did, collection, rkey)
     WHERE h.did = ${did} AND h.idx > 0 AND r.value->>'path' = ANY(${list})
     ORDER BY array_position(${list}, r.value->>'path'), h.idx`)

  const out: CalEntry[] = []
  for (const r of rows) {
    if (skipDone && r.done) continue
    const props = r.properties ?? {}
    const base = {
      heading: r.title, todo: r.todo, done: r.done, priority: r.priority, tags: r.all_tags ?? [], file: r.path, pos: r.idx,
      node: r.node_org_id, location: props.LOCATION ?? null, remind: props.REMIND ?? null, chainId: props.CHAIN_ID ?? null, olp: r.olp ?? [],
      notes: notesOf(r.body ?? ''),
      notesEditable: notesOf(r.body ?? '') === (r.body ?? '').replace(RANGE, '').replace(ACTIVE, '').trim(),
    }
    const add = (kind: CalEntry['kind'], ts: Timestamp, date: string, endDate: string | null = null) =>
      out.push({
        ...base, key: `${r.path}#${r.idx}#${kind}#${date}`, kind, date, endDate,
        time: ts.time ?? null, endTime: ts.endTime ?? null, repeat: ts.repeat ?? null,
      })

    if (r.scheduled_ts?.active) for (const d of occurrences(r.scheduled_ts.date, r.scheduled_ts.repeat, from, to)) add('scheduled', r.scheduled_ts, d)
    if (r.deadline_ts?.active) for (const d of occurrences(r.deadline_ts.date, r.deadline_ts.repeat, from, to)) add('deadline', r.deadline_ts, d)

    // Appointments: ranges first, then single timestamps not part of a range.
    const text = `${r.title}\n${r.body ?? ''}`
    let rest = text
    for (const m of text.matchAll(RANGE)) {
      rest = rest.replace(m[0], '')
      // The parser reads one timestamp; a range is two, joined by --.
      const start = parseTimestamp(m[0].split('--')[0])
      if (start && m[1] <= to && m[2] >= from) add('event', { ...start, repeat: undefined }, m[1], m[2])
    }
    const seen = new Set<string>()
    for (const m of rest.matchAll(ACTIVE)) {
      const ts = parseTimestamp(m[0])
      if (!ts) continue
      for (const d of occurrences(ts.date, ts.repeat, from, to)) {
        const k = `${d}${ts.time ?? ''}`
        if (seen.has(k)) continue
        seen.add(k)
        out.push({
          ...base, key: `${r.path}#${r.idx}#event#${d}#${ts.time ?? ''}`, kind: 'event', date: d, endDate: null,
          time: ts.time ?? null, endTime: ts.endTime ?? null, repeat: ts.repeat ?? null,
        })
      }
    }

    for (const l of (r.body ?? '').split('\n')) {
      const a = ANNIVERSARY.exec(l.trim())
      if (!a) continue
      const [y0, mo, dd] = [Number(a[1]), Number(a[2]), Number(a[3])]
      for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
        const d = `${y}-${String(mo).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
        if (d < from || d > to || y < y0) continue
        const text = a[4].replace(/%d/g, String(y - y0)).trim() || r.title
        out.push({
          ...base, heading: text, todo: null, key: `${r.path}#${r.idx}#anniversary#${d}#${text}`, kind: 'anniversary',
          date: d, endDate: null, time: null, endTime: null, repeat: '+1y',
        })
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99'))
}
