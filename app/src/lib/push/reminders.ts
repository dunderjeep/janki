/**
 * Reminders: once a minute, anything due is pushed to your devices.
 *
 * Routine habits with a REMIND time (routine.org, :REMIND: 06:00): at that
 * time on your device's clock, on a day the habit is on, if it is not ticked
 * yet, you get a notification that opens /daily. Each is sent once a day.
 *
 * Calendar entries with a REMIND (:REMIND: 1h 15m, or 08:30): that long before
 * it starts, or at that time on its day, opening the calendar. Each reminder
 * is sent once per occurrence, so a weekly event reminds every week.
 * "leave" asks Entur, in the hours before, when to leave home to get there by
 * transit, and reminds you LEAVE_WARN minutes before that.
 *
 * The Dough nudge (opt-in, Settings → Notifications): at the time you pick,
 * how many Dough projects need a move today, opening /dough. Sent once a day,
 * and only when the count is above zero.
 *
 * A reminder more than LATE minutes overdue is not sent: a deploy at noon must
 * not wake the phone about 06:00's water.
 */
import '@/lib/notesHost'
import { ROUTINE_PATH, routineDay } from '@/lib/routine'
import { rangeAgenda, type CalEntry } from 'notes/server'
import { CAL_NOTES } from '@/lib/calendar'
import { parseRemind } from '@/lib/remind'
import { tripFromHome } from '@/lib/transit'
import { claim, notify, owners, pushEnabled, unclaim } from './index'
import { prefsOf, userForDid } from './prefs'

const LATE = 90

/** The date (YYYY-MM-DD) and minutes since midnight in a time zone. */
export function clockIn(tz: string, now = new Date()): { date: string; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now).map((p) => [p.type, p.value]),
  )
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: parseInt(parts.hour, 10) * 60 + parseInt(parts.minute, 10) }
}

const minutesOf = (hhmm: string) => parseInt(hhmm.slice(0, 2), 10) * 60 + parseInt(hhmm.slice(3), 10)

/** True when a HH:MM reminder is due at this minute of the day (and not too late). */
export function isDue(remind: string, minutes: number): boolean {
  const at = minutesOf(remind)
  return minutes >= at && minutes - at <= LATE
}

async function routineReminders(did: string, tz: string, now: Date): Promise<void> {
  const { date, minutes } = clockIn(tz, now)
  const day = await routineDay(did, date)
  for (const h of day.habits) {
    if (!h.remind || !h.on || h.done >= h.count || !isDue(h.remind, minutes)) continue
    const key = `routine:${h.key}`
    if (!(await claim(did, key, date))) continue
    const name = h.raw.replace(/\[\[[^\]]*\]\[([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1')
    const sent = await notify(did, { title: name, body: `Rutine · ${h.remind}`, url: '/daily', tag: key })
    if (!sent) await unclaim(did, key, date)
  }
}

/** An event reminder is useful only near its time: one this late is dropped. */
const EVENT_LATE = 20
/** How far ahead a reminder can reach ("2w" before). */
const AHEAD_DAYS = 15
/** An all-day entry counts from this time on its day. */
const ALL_DAY = '09:00'

const DAY_MS = 86_400_000
const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS)
const isoOf = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10)

/** "in 1 h", "in 15 min", "tomorrow at 10:00": how far off something is, from a minute count. */
function inWords(minutes: number, time: string | null): string {
  if (minutes <= 0) return 'now'
  if (minutes < 60) return `in ${minutes} min`
  if (minutes < 24 * 60) {
    const h = Math.floor(minutes / 60), m = minutes % 60
    return `in ${h} h${m ? ` ${m} min` : ''}`
  }
  const days = Math.round(minutes / 1440)
  return days === 1 ? `tomorrow${time ? ` at ${time}` : ''}` : `in ${days} days`
}

/** One event reminder due now: what to key it by, and what to say. */
export type DueReminder = { key: string; day: string; title: string; body: string }

/** The reminders due at this minute (date, minutes since midnight, on the device's clock). */
export function dueEventReminders(entries: CalEntry[], date: string, minutes: number): DueReminder[] {
  const nowAt = dayNumber(date) * 1440 + minutes
  const out: DueReminder[] = []
  for (const e of entries) {
    if (!e.remind || e.done) continue
    const day = dayNumber(e.date)
    const start = day * 1440 + minutesOf(e.time ?? ALL_DAY)
    for (const r of parseRemind(e.remind)) {
      if (r.kind === 'leave') continue // needs a trip: leaveReminders
      const fire = r.kind === 'before' ? start - r.minutes : day * 1440 + minutesOf(r.time)
      if (nowAt < fire || nowAt - fire > EVENT_LATE) continue
      const when = e.time ? `${e.time}${e.endTime ? `–${e.endTime}` : ''}` : 'all day'
      out.push({
        key: `event:${e.node ?? `${e.file}#${e.heading}`}:${e.kind}:${r.token}`,
        day: e.date,
        title: e.heading,
        body: [`${inWords(start - nowAt, e.time)} · ${when}`, e.location].filter(Boolean).join(' · '),
      })
    }
  }
  return out
}

async function eventReminders(did: string, tz: string, now: Date): Promise<void> {
  const { date, minutes } = clockIn(tz, now)
  const today = dayNumber(date)
  const entries = await rangeAgenda(did, CAL_NOTES.filter((f) => f !== ROUTINE_PATH), isoOf(today - 1), isoOf(today + AHEAD_DAYS))
  for (const r of dueEventReminders(entries, date, minutes)) {
    if (!(await claim(did, r.key, r.day))) continue
    const sent = await notify(did, { title: r.title, body: r.body, url: '/next?tab=calendar', tag: `${r.key}:${r.day}` })
    if (!sent) await unclaim(did, r.key, r.day)
  }
}

/** The leave reminder comes this many minutes before you need to go. */
const LEAVE_WARN = 10
/** Entur is asked about a trip only this many hours ahead (and then every 15 minutes, cached). */
const LEAVE_LOOKAHEAD_H = 4

async function leaveReminders(did: string, tz: string, now: Date): Promise<void> {
  const { date, minutes } = clockIn(tz, now)
  const today = dayNumber(date)
  const nowAt = today * 1440 + minutes
  const entries = (await rangeAgenda(did, CAL_NOTES.filter((f) => f !== ROUTINE_PATH), isoOf(today), isoOf(today + 1)))
    .filter((e) => e.time && e.location && !/^https?:\/\//i.test(e.location) && !e.done && parseRemind(e.remind).some((r) => r.kind === 'leave'))
  for (const e of entries) {
    const start = dayNumber(e.date) * 1440 + minutesOf(e.time!)
    if (start <= nowAt || start - nowAt > LEAVE_LOOKAHEAD_H * 60) continue
    const { trip } = await tripFromHome(did, e.location!, e.date, e.time!, tz)
    if (!trip) continue
    const leaveAt = clockIn(tz, new Date(trip.leave))
    const leave = dayNumber(leaveAt.date) * 1440 + leaveAt.minutes
    const fire = leave - LEAVE_WARN
    if (nowAt < fire || nowAt > leave) continue
    const key = `event:${e.node ?? `${e.file}#${e.heading}`}:${e.kind}:leave`
    if (!(await claim(did, key, e.date))) continue
    const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
    const sent = await notify(did, {
      title: `Leave at ${hm(leaveAt.minutes)}: ${e.heading}`,
      body: `${trip.summary} · ${trip.minutes} min · there for ${e.time}`,
      url: '/next?tab=calendar',
      tag: `${key}:${e.date}`,
    })
    if (!sent) await unclaim(did, key, e.date)
  }
}

async function doughNudge(did: string, tz: string, now: Date): Promise<void> {
  const { dough } = await prefsOf(did)
  if (!dough.enabled) return
  const { date, minutes } = clockIn(tz, now)
  if (!isDue(dough.at, minutes)) return
  const key = 'dough:nudge'
  if (!(await claim(did, key, date))) return
  const uid = await userForDid(did)
  const { doughView } = await import('@/lib/dough/view')
  const needs = uid ? (await doughView(uid)).needs : []
  if (needs.length === 0) return // claimed: nothing to say today
  const teed = needs.filter((n) => n.kind === 'teed').length
  const sent = await notify(did, {
    title: `Dough: ${needs.length} to move today`,
    body: [teed && `${teed} teed up`, needs.length - teed && `${needs.length - teed} stalled`].filter(Boolean).join(' · ')
      + ` · first: ${needs[0].step?.title ?? needs[0].title}`,
    url: '/dough',
    tag: key,
  })
  if (!sent) await unclaim(did, key, date)
}

export async function remindersTick(now = new Date()): Promise<void> {
  for (const { did, tz } of await owners()) {
    try {
      await routineReminders(did, tz, now)
    } catch (err) {
      console.error('[push] reminders', err)
    }
    try {
      await eventReminders(did, tz, now)
    } catch (err) {
      console.error('[push] event reminders', err)
    }
    try {
      await leaveReminders(did, tz, now)
    } catch (err) {
      console.error('[push] leave reminders', err)
    }
    try {
      await doughNudge(did, tz, now)
    } catch (err) {
      console.error('[push] dough nudge', err)
    }
  }
}

/** Starts the once-a-minute tick (instrumentation.ts), if push is set up. */
export function startReminders(): void {
  if (!pushEnabled()) return
  const g = globalThis as unknown as { __pushTimer?: NodeJS.Timeout }
  if (g.__pushTimer) return
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try { await remindersTick() } catch (err) { console.error('[push] tick', err) } finally { running = false }
  }
  g.__pushTimer = setInterval(() => void tick(), 60_000)
  setTimeout(() => void tick(), 20_000)
}
