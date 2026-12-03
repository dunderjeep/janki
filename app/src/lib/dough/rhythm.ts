/**
 * The daily Dough rhythm: close today by teeing up tomorrow's steps, and the
 * next day those steps are what the home badge counts.
 *
 * A teed-up step is a step with a SCHEDULED day, the same field Next's snooze
 * sets: until that day it is out of "can do now"; on the day it is due. So
 * teeing up is snoozing to tomorrow, and nothing new goes in the org file.
 *
 * A front needs a move when
 *   - it has a step teed up for today or earlier, not done ("teed up for today"), or
 *   - nothing is teed up for a later day, and it has had no move for over
 *     STALL_DAYS ("stalled 20 days"), as before.
 * A step teed up for a later day keeps a stalled front off the badge until
 * that day: it is planned. Parked, someday and done fronts never count.
 *
 * Pure, so the server, the page and the agent agree.
 */
import { nextIn, type ChainNode } from '@/lib/chains/tree'
import { stallReason } from './money'

export type StepRef = { id: string; title: string }

export type NeedsMove = {
  frontId: string
  title: string
  kind: 'teed' | 'stalled'
  /** "teed up for today", "teed up for yesterday", "stalled 20 days", "no moves yet". */
  reason: string
  /** The step that would clear it: the teed-up one, or the front's next step. Null when it needs a step written. */
  step: StepRef | null
}

const DAY = 86_400_000
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY)

/** A step that can be done: a TODO, not done, someday or waiting on someone. */
const doable = (n: ChainNode) => Boolean(n.todo) && !n.done && !n.someday && !n.waiting

/** Every step under a front still in play, in outline order (done and someday branches are skipped whole). */
function openSteps(front: ChainNode): { node: ChainNode; path: string[] }[] {
  const out: { node: ChainNode; path: string[] }[] = []
  const walk = (n: ChainNode, path: string[]) => {
    for (const c of n.children) {
      if (c.done || c.someday) continue
      if (doable(c)) out.push({ node: c, path })
      walk(c, [...path, c.title])
    }
  }
  walk(front, [])
  return out
}

/** Steps teed up for `today` or earlier and not done, earliest first. */
export function teedUp(front: ChainNode, today: string): ChainNode[] {
  return openSteps(front).map((s) => s.node)
    .filter((n) => n.snoozeDate && n.snoozeDate <= today)
    .sort((a, b) => a.snoozeDate!.localeCompare(b.snoozeDate!))
}

/** The first step teed up for a later day, if any. */
export function teedLater(front: ChainNode, today: string): ChainNode | null {
  return openSteps(front).map((s) => s.node).filter((n) => n.snoozeDate && n.snoozeDate > today)
    .sort((a, b) => a.snoozeDate!.localeCompare(b.snoozeDate!))[0] ?? null
}

function teedReason(day: string, today: string): string {
  const late = daysBetween(day, today)
  return late <= 0 ? 'teed up for today' : late === 1 ? 'teed up for yesterday' : `teed up ${late} days ago`
}

/**
 * The front's next step as Next would offer it, ignoring dates (a stalled
 * front has nothing teed up); else, when that is a WAIT, its first open step.
 */
function nextStep(front: ChainNode): StepRef | null {
  const n = nextIn(front).find((h) => !h.needsStep && doable(h.node))?.node ?? openSteps(front)[0]?.node
  return n ? { id: n.id, title: n.title } : null
}

/** Why one front is on the badge, or null. `now` is for the stall clock. */
export function needsMove(front: ChainNode, lastMoved: string | null, today: string, now = Date.now()): NeedsMove | null {
  if (front.parked || front.done || front.someday) return null
  const due = teedUp(front, today)
  if (due.length) {
    return { frontId: front.id, title: front.title, kind: 'teed', reason: teedReason(due[0].snoozeDate!, today), step: { id: due[0].id, title: due[0].title } }
  }
  if (teedLater(front, today)) return null
  const stalled = stallReason(front, lastMoved, now)
  return stalled ? { frontId: front.id, title: front.title, kind: 'stalled', reason: stalled, step: nextStep(front) } : null
}

export function needsMoves(fronts: ChainNode[], lastMoved: (id: string) => string | null, today: string, now = Date.now()): NeedsMove[] {
  return fronts.flatMap((f) => needsMove(f, lastMoved(f.id), today, now) ?? [])
}

// ── closing the day ─────────────────────────────────────────────────────────

export type StepOption = { id: string; title: string; path: string[]; scheduled: string | null }

export type CloseFront = {
  id: string
  title: string
  /** Why it is on today's badge, if it is. */
  reason: string | null
  /** The step proposed for tomorrow, or null when the front has no open step. */
  proposal: string | null
  /** Every step it could be swapped for, in outline order. */
  options: StepOption[]
  /** A step already teed up past tomorrow, which keeps the front planned. */
  later: { title: string; day: string } | null
}

export type ClosePlan = {
  today: string
  tomorrow: string
  done: { front: string; title: string }[]
  fronts: CloseFront[]
}

/** The day a heading's CLOSED stamp is on: "[2026-12-01 Tue 14:03]". */
const closedOn = (n: ChainNode) => (n.closed && /(\d{4}-\d{2}-\d{2})/.exec(n.closed)?.[1]) || null

/** What was ticked off today, across the fronts. */
export function doneToday(fronts: ChainNode[], today: string): ClosePlan['done'] {
  const out: ClosePlan['done'] = []
  const walk = (n: ChainNode, front: ChainNode) => {
    if (n !== front && n.todo === 'DONE' && closedOn(n) === today) out.push({ front: front.title, title: n.title })
    n.children.forEach((c) => walk(c, front))
  }
  fronts.forEach((f) => walk(f, f))
  return out
}

/**
 * For each active front, the step to tee up for tomorrow: one already teed up
 * for tomorrow, else the step Next would offer, else the first open step.
 * Steps dated after tomorrow are left alone (they may be appointments).
 */
export function closePlan(fronts: ChainNode[], lastMoved: (id: string) => string | null, today: string, now = Date.now()): ClosePlan {
  const tomorrow = addDays(today, 1)
  const out: CloseFront[] = []
  for (const front of fronts) {
    if (front.parked || front.done || front.someday) continue
    const steps = openSteps(front)
    const options = steps.filter((s) => !s.node.snoozeDate || s.node.snoozeDate <= tomorrow).slice(0, 60)
      .map((s) => ({ id: s.node.id, title: s.node.title, path: s.path, scheduled: s.node.snoozeDate }))
    const ids = new Set(options.map((o) => o.id))
    const already = options.find((o) => o.scheduled === tomorrow)
    const offered = nextIn(front).find((h) => !h.needsStep && ids.has(h.node.id))
    const later = teedLater(front, tomorrow)
    out.push({
      id: front.id,
      title: front.title,
      reason: needsMove(front, lastMoved(front.id), today, now)?.reason ?? null,
      proposal: already?.id ?? offered?.node.id ?? options[0]?.id ?? null,
      options,
      later: later ? { title: later.title, day: later.snoozeDate! } : null,
    })
  }
  return { today, tomorrow, done: doneToday(fronts, today), fronts: out }
}

/**
 * Other teed-up steps in a front to clear once its pick for tomorrow is set:
 * date-only SCHEDULEDs for today or earlier, without a repeater or a time, so
 * an appointment or a habit is never touched. Yesterday's promise is replaced
 * by tomorrow's, not left on the badge.
 */
export function staleTeeUps(front: ChainNode, keep: string, today: string): string[] {
  return teedUp(front, today)
    .filter((n) => n.id !== keep && !n.snoozeTime && !/\s[.+]?\+\d+[hdwmy]/.test(n.scheduled ?? ''))
    .map((n) => n.id)
}
