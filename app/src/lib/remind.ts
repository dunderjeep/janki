/**
 * When to be reminded of an event, as its org :REMIND: property says: amounts
 * before it starts ("1h 15m", "1d") and times on its day ("08:30"), any mix.
 * A routine habit's :REMIND: is a time alone, which is the same thing.
 * "leave" reminds you when to leave home to get there by transit (Entur),
 * for an entry with a time and a place.
 *
 * An event without a time counts from 09:00 on its day, so "1d" before an
 * all-day thing is 09:00 the day before, not midnight.
 */
export type RemindAt =
  | { kind: 'before'; minutes: number; token: string }
  | { kind: 'at'; time: string; token: string }
  | { kind: 'leave'; token: 'leave' }

const BEFORE = /^(\d{1,3})(m|h|d|w)$/
const AT = /^([01]?\d|2[0-3]):([0-5]\d)$/
const UNIT = { m: 1, h: 60, d: 1440, w: 10080 } as const

/** The reminders in a :REMIND: value; anything it can't read is left out. */
export function parseRemind(text: string | null | undefined): RemindAt[] {
  const out: RemindAt[] = []
  for (const raw of (text ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean)) {
    if (raw === 'leave') { out.push({ kind: 'leave', token: 'leave' }); continue }
    const b = BEFORE.exec(raw)
    if (b) { out.push({ kind: 'before', minutes: Number(b[1]) * UNIT[b[2] as keyof typeof UNIT], token: raw }); continue }
    const a = AT.exec(raw)
    if (a) { const time = `${a[1].padStart(2, '0')}:${a[2]}`; out.push({ kind: 'at', time, token: time }) }
  }
  return out
}

/** A :REMIND: value cleaned up for saving, or an error naming what it could not read. */
export function checkRemind(text: string | null | undefined): { value: string | null; bad: string | null } {
  const tokens = (text ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean)
  const ok = parseRemind(text)
  const bad = tokens.find((t) => !ok.some((r) => r.token === t || r.token === t.padStart(5, '0'))) ?? null
  const value = [...new Set(ok.map((r) => r.token))].join(' ')
  return { value: value || null, bad }
}

/** "1 h before", "at 08:30": how a reminder reads. */
export function remindLabel(r: RemindAt): string {
  if (r.kind === 'at') return `at ${r.time}`
  if (r.kind === 'leave') return 'when to leave'
  const m = r.minutes
  const [n, u] = m % 10080 === 0 ? [m / 10080, 'w'] : m % 1440 === 0 ? [m / 1440, 'd'] : m % 60 === 0 ? [m / 60, 'h'] : [m, 'min']
  return `${n} ${u} before`
}
