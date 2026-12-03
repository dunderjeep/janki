/**
 * The routine as org text. Pure: text in, text out, so it can be tested and
 * so the notes store only ever sees whole edits.
 *
 * routine.org holds the habits, one top-level heading each:
 *
 *   #+title: Rutine
 *   * [[id:…][stå opp]] kl. 5
 *   * [[id:…][Side project]] pomodoros
 *   :PROPERTIES:
 *   :COUNT:    3
 *   :DAYS:     Mon Tue Wed Thu Fri
 *   :POMODORO: t
 *   :END:
 *   * drikk vann før kaffe
 *   :PROPERTIES:
 *   :REMIND:   06:00
 *   :END:
 *
 * COUNT makes a habit something done several times a day; DAYS limits it to
 * some weekdays; POMODORO means a finished pomodoro focus session counts
 * towards it; REMIND is a time of day (HH:MM, your own clock) when janki
 * sends a push notification if the habit is not done yet. Anything else under a heading (notes about the habit) is kept.
 *
 * The day's ticks stay where they have always been: a checklist under the
 * daily's "Rutine" heading, which is what three years of history are read
 * from. A habit with a COUNT is one checkbox carrying an org cookie:
 * `- [-] Side project pomodoros [1/3]`.
 */
import { normaliseItem } from '@/lib/orgDailies'
import { CHECKBOX } from '@/lib/orgChecklist'

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

export type Habit = {
  /** Identity across days: the normalised text, as the history matches it. */
  key: string
  /** The heading's text, links and all. */
  raw: string
  /** Times a day; 1 for a plain tick. */
  count: number
  /** Weekdays it is on (0 = Sunday), or null for every day. */
  days: number[] | null
  pomodoro: boolean
  /** HH:MM to be reminded at if not done by then, or null. */
  remind: string | null
}

/** A time of day as HH:MM, or null: "6", "6:00", "06.00" all give "06:00". */
export function parseTime(s: string | null | undefined): string | null {
  const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*$/.exec(s ?? '')
  if (!m) return null
  const h = parseInt(m[1], 10), min = parseInt(m[2] ?? '0', 10)
  if (h > 23 || min > 59) return null
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

type Block = { habit: Habit; extra: string[] }
type Parsed = { head: string[]; blocks: Block[] }

const PROP = /^\s*:([A-Za-z_-]+):\s*(.*?)\s*$/

function parse(text: string): Parsed {
  const lines = text.replace(/\n+$/, '').split('\n')
  const head: string[] = []
  const blocks: Block[] = []
  let cur: Block | null = null
  let inDrawer = false
  for (const line of lines) {
    const h = /^\* +(.*?)\s*$/.exec(line)
    if (h) {
      cur = { habit: { key: normaliseItem(h[1]), raw: h[1], count: 1, days: null, pomodoro: false, remind: null }, extra: [] }
      blocks.push(cur)
      inDrawer = false
      continue
    }
    if (!cur) { head.push(line); continue }
    if (/^\s*:PROPERTIES:\s*$/.test(line)) { inDrawer = true; continue }
    if (inDrawer) {
      if (/^\s*:END:\s*$/.test(line)) { inDrawer = false; continue }
      const p = PROP.exec(line)
      if (!p) continue
      const k = p[1].toUpperCase()
      if (k === 'COUNT') cur.habit.count = Math.max(1, Math.min(20, parseInt(p[2], 10) || 1))
      else if (k === 'DAYS') cur.habit.days = parseDays(p[2])
      else if (k === 'POMODORO') cur.habit.pomodoro = /^(t|yes|true|1)$/i.test(p[2])
      else if (k === 'REMIND' && parseTime(p[2])) cur.habit.remind = parseTime(p[2])
      else cur.extra.push(`:${p[1]}: ${p[2]}`) // kept, inside the drawer again on write
      continue
    }
    cur.extra.push(line)
  }
  return { head, blocks }
}

function parseDays(s: string): number[] | null {
  const out = new Set<number>()
  for (const w of s.split(/[\s,]+/)) {
    const i = WEEKDAYS.findIndex((d) => d.toLowerCase() === w.slice(0, 3).toLowerCase())
    if (i >= 0) out.add(i)
  }
  return out.size && out.size < 7 ? [...out].sort() : null
}

function write(p: Parsed): string {
  const out = [...p.head]
  for (const { habit: h, extra } of p.blocks) {
    out.push(`* ${h.raw}`)
    const props = extra.filter((l) => /^:[A-Za-z_-]+: /.test(l))
    const rest = extra.filter((l) => !/^:[A-Za-z_-]+: /.test(l))
    if (h.count > 1) props.unshift(`:COUNT: ${h.count}`)
    if (h.days) props.push(`:DAYS: ${h.days.map((d) => WEEKDAYS[d]).join(' ')}`)
    if (h.pomodoro) props.push(':POMODORO: t')
    if (h.remind) props.push(`:REMIND: ${h.remind}`)
    if (props.length) out.push(':PROPERTIES:', ...props, ':END:')
    out.push(...rest)
  }
  return out.join('\n').replace(/\n+$/, '') + '\n'
}

export function habitsOf(text: string): Habit[] {
  return parse(text).blocks.map((b) => b.habit)
}

export const isOn = (h: Habit, weekday: number) => !h.days || h.days.includes(weekday)

export type HabitEdit =
  | { op: 'add'; raw: string; count?: number; days?: number[] | null; pomodoro?: boolean; remind?: string | null }
  | { op: 'update'; key: string; raw?: string; count?: number; days?: number[] | null; pomodoro?: boolean; remind?: string | null }
  | { op: 'delete'; key: string }
  | { op: 'move'; key: string; by: -1 | 1 }

const clean = (raw: string) => raw.replace(/[\r\n]+/g, ' ').replace(/^\*+\s*/, '').trim()

/** Applies one edit to routine.org's text. Throws on an edit that cannot apply. */
export function editHabits(text: string, e: HabitEdit): string {
  const p = parse(text)
  const at = 'key' in e ? p.blocks.findIndex((b) => b.habit.key === e.key) : -1
  if ('key' in e && at < 0) throw new Error('That habit is no longer in the routine. Reload it.')
  const set = (h: Habit, f: { raw?: string; count?: number; days?: number[] | null; pomodoro?: boolean; remind?: string | null }) => {
    if (f.raw !== undefined) {
      const raw = clean(f.raw)
      if (!raw) throw new Error('A habit needs a name')
      h.raw = raw
      h.key = normaliseItem(raw)
    }
    if (f.count !== undefined) h.count = Math.max(1, Math.min(20, Math.round(f.count) || 1))
    if (f.days !== undefined) h.days = f.days && f.days.length && f.days.length < 7 ? [...new Set(f.days)].sort() : null
    if (f.pomodoro !== undefined) {
      // One habit takes the pomodoros, so a finished session is never counted twice.
      if (f.pomodoro) for (const b of p.blocks) b.habit.pomodoro = false
      h.pomodoro = f.pomodoro
    }
    if (f.remind !== undefined) {
      if (f.remind && !parseTime(f.remind)) throw new Error('A reminder time is HH:MM, like 06:00')
      h.remind = parseTime(f.remind)
    }
  }
  if (e.op === 'add') {
    const h: Habit = { key: '', raw: '', count: 1, days: null, pomodoro: false, remind: null }
    set(h, e)
    if (p.blocks.some((b) => b.habit.key === h.key)) throw new Error(`"${h.raw}" is already in the routine`)
    p.blocks.push({ habit: h, extra: [] })
  } else if (e.op === 'update') {
    const h = p.blocks[at].habit
    const before = h.key
    set(h, e)
    if (h.key !== before && p.blocks.some((b, i) => i !== at && b.habit.key === h.key)) throw new Error(`"${h.raw}" is already in the routine`)
  } else if (e.op === 'delete') {
    p.blocks.splice(at, 1)
  } else {
    const to = at + e.by
    if (to < 0 || to >= p.blocks.length) return text
    ;[p.blocks[at], p.blocks[to]] = [p.blocks[to], p.blocks[at]]
  }
  return write(p)
}

/** A new routine.org from a list of checklist texts, such as the template's. */
export function routineFile(title: string, habits: Pick<Habit, 'raw' | 'count' | 'days' | 'pomodoro'>[]): string {
  return write({
    head: [`#+title: ${title}`],
    blocks: habits.map((h) => ({ habit: { ...h, remind: null, key: normaliseItem(h.raw) }, extra: [] })),
  })
}

// ── The daily's Rutine section ───────────────────────────────────────────────

/** The daily's heading a list ticks under: "Rutine" for the routine. */
const sectionRe = (name: string) =>
  new RegExp(`^\\*+ +(?:(?:TODO|DONE|NEXT)\\s+)?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|\\[|$)`)
const COOKIE = /\s*\[(\d+)\/(\d+)\]\s*$/

export type Tick = { done: number; line: number; raw: string }

/** Where the Rutine section is: its heading line and the line after its last line. */
function section(lines: string[], name: string): { at: number; end: number } | null {
  const re = sectionRe(name)
  const at = lines.findIndex((l) => re.test(l))
  if (at < 0) return null
  const level = /^\*+/.exec(lines[at])![0].length
  let end = at + 1
  while (end < lines.length && !(/^\*+ /.test(lines[end]) && /^\*+/.exec(lines[end])![0].length <= level)) end++
  return { at, end }
}

/** What the daily's Rutine section says, habit key → how many times done. */
export function ticksIn(text: string, name = 'Rutine'): Map<string, Tick> {
  const lines = text.split('\n')
  const s = section(lines, name)
  const out = new Map<string, Tick>()
  if (!s) return out
  for (let i = s.at + 1; i < s.end; i++) {
    const m = CHECKBOX.exec(lines[i])
    if (!m) continue
    const c = COOKIE.exec(m[2])
    const raw = c ? m[2].slice(0, c.index) : m[2]
    const done = c ? parseInt(c[1], 10) : m[1] === 'X' || m[1] === 'x' ? 1 : 0
    out.set(normaliseItem(raw), { done, line: i, raw })
  }
  return out
}

function itemLine(h: Habit, done: number, indent = '- '): string {
  const n = Math.max(0, Math.min(h.count, done))
  const box = n >= h.count ? 'X' : n > 0 ? '-' : ' '
  return `${indent}[${box}] ${h.raw}${h.count > 1 ? ` [${n}/${h.count}]` : ''}`
}

function recount(lines: string[], s: { at: number; end: number }) {
  if (!/\[\d+\/\d+\]/.test(lines[s.at])) return
  let done = 0, total = 0
  for (let i = s.at + 1; i < s.end; i++) {
    const m = CHECKBOX.exec(lines[i])
    if (!m) continue
    total++
    if (m[1] === 'X' || m[1] === 'x') done++
  }
  lines[s.at] = lines[s.at].replace(/\[\d+\/\d+\]/, `[${done}/${total}]`)
}

/** A fresh Rutine section for a day, from the habits that are on that weekday. */
export function routineSection(habits: Habit[], weekday: number, name = 'Rutine'): string {
  const on = habits.filter((h) => isOn(h, weekday))
  return [`* TODO ${name} [0/${on.length}]`, ...on.map((h) => itemLine(h, 0))].join('\n')
}

/**
 * Sets how many times a habit is done today, in the daily's text. Adds the
 * Rutine section, or the habit's line, if the daily does not have it yet: a
 * habit added to the routine at noon can still be ticked that afternoon.
 */
export function setTick(text: string, h: Habit, done: number, name = 'Rutine'): string {
  const lines = text.split('\n')
  let s = section(lines, name)
  if (!s) {
    // Below the journal, before the review: the journal stays at the top.
    const review = lines.findIndex((l) => /^\*+ +(?:TODO\s+)?Anmeldelse\b/.test(l))
    if (review < 0 && lines[lines.length - 1]?.trim()) lines.push('')
    const at = review < 0 ? lines.length : review
    lines.splice(at, 0, `* TODO ${name} [0/0]`, '')
    s = section(lines, name)!
  }
  const t = ticksIn(lines.join('\n'), name).get(h.key)
  if (t) {
    const indent = /^([ \t]*[-+*][ \t]*)\[/.exec(lines[t.line])?.[1] ?? '- '
    lines[t.line] = itemLine(h, done, indent)
  } else {
    // After the section's last checkbox, or straight under its heading.
    let last = s.at
    for (let i = s.at + 1; i < s.end; i++) if (CHECKBOX.test(lines[i])) last = i
    lines.splice(last + 1, 0, itemLine(h, done))
    s = { at: s.at, end: s.end + 1 }
  }
  recount(lines, s)
  return lines.join('\n')
}

/** Renames a habit's line in a daily, so a rename made today keeps today's tick. */
export function renameTick(text: string, before: string, h: Habit, name = 'Rutine'): string {
  const t = ticksIn(text, name).get(before)
  if (!t) return text
  const lines = text.split('\n')
  const indent = /^([ \t]*[-+*][ \t]*)\[/.exec(lines[t.line])?.[1] ?? '- '
  lines[t.line] = itemLine(h, t.done, indent)
  return lines.join('\n')
}
