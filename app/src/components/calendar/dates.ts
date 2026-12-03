/** Day arithmetic for the calendar, on YYYY-MM-DD strings, in local time. Weeks start on Monday. */

const pad = (n: number) => String(n).padStart(2, '0')

export const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const dateOf = (iso: string) => new Date(`${iso}T12:00:00`)
export const todayIso = () => isoOf(new Date())

export function addDays(iso: string, n: number): string {
  const d = dateOf(iso)
  d.setDate(d.getDate() + n)
  return isoOf(d)
}

export function addMonths(iso: string, n: number): string {
  const d = dateOf(iso)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + n)
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  return isoOf(d)
}

export const mondayOf = (iso: string) => addDays(iso, -((dateOf(iso).getDay() + 6) % 7))

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** The 6 weeks a month grid shows, Monday first. */
export function monthGrid(iso: string): string[] {
  const first = `${iso.slice(0, 8)}01`
  const start = mondayOf(first)
  return Array.from({ length: 42 }, (_, i) => addDays(start, i))
}

/** ISO 8601 week number. */
export function weekNumber(iso: string): number {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil(((d.getTime() - jan1.getTime()) / 86_400_000 + 1) / 7)
}

export const minutesOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))
export const hmOf = (m: number) => `${pad(Math.floor(Math.max(0, Math.min(m, 1439)) / 60))}:${pad(Math.max(0, Math.min(m, 1439)) % 60)}`

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => dateOf(iso).toLocaleDateString('en-GB', o)
export const weekdayShort = (iso: string) => fmt(iso, { weekday: 'short' })
export const longDate = (iso: string) => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
export const shortDate = (iso: string) => fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' })
export const monthTitle = (iso: string) => fmt(iso, { month: 'long', year: 'numeric' })

/** "23 – 29 Nov 2026", or across months "30 Nov – 6 Dec 2026". */
export function weekTitle(monday: string): string {
  const sunday = addDays(monday, 6)
  const a = dateOf(monday), b = dateOf(sunday)
  const end = fmt(sunday, { day: 'numeric', month: 'short', year: 'numeric' })
  if (a.getMonth() === b.getMonth()) return `${a.getDate()} – ${end}`
  if (a.getFullYear() === b.getFullYear()) return `${fmt(monday, { day: 'numeric', month: 'short' })} – ${end}`
  return `${fmt(monday, { day: 'numeric', month: 'short', year: 'numeric' })} – ${end}`
}

export const REPEATS: [string, string][] = [
  ['', 'Does not repeat'], ['+1d', 'Every day'], ['+1w', 'Every week'], ['+2w', 'Every two weeks'],
  ['+1m', 'Every month'], ['+1y', 'Every year'],
]
export const repeatLabel = (r: string | null) =>
  !r ? '' : REPEATS.find(([v]) => v === r)?.[1] ?? `Repeats ${r}`
