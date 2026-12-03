/**
 * Quick add: an event from one line, the way you would say it.
 *
 *   Dentist fri 14-15 @clinic #health
 *   Standup every weekday 9:30 for 15m      (weekday → every day; org has no weekdays-only repeat)
 *   Trip to Bergen 3/12 - 6/12
 *   Call mum tomorrow 7pm
 *   Rent 1 dec every month
 *
 * Dates: today, tomorrow, mon…sun (the next one, today included), next fri,
 * 25/11, 25.11.2026, 2026-11-25, 25 nov, nov 25, in 3 days. A second date
 * after "-" or "to" makes a range of whole days.
 * Times: 14, 14:30, 2pm, 14-15, 14:00-15:30, 2-3pm, at 9, for 2h / for 30m.
 * @place is the location (@"two words" too); #tag a tag; every day/week/2 weeks/month/year repeats.
 */
import { addDays, dateOf, isoOf } from './dates'

export type Quick = {
  title: string
  date: string
  endDate: string | null
  time: string | null
  endTime: string | null
  repeat: string | null
  location: string | null
  tags: string[]
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: number) => String(n).padStart(2, '0')

function hm(h: number, m: number, ampm?: string): string | null {
  if (ampm) {
    const pm = ampm.toLowerCase() === 'pm'
    if (h < 1 || h > 12) return null
    h = (h % 12) + (pm ? 12 : 0)
  }
  return h >= 0 && h < 24 && m >= 0 && m < 60 ? `${pad(h)}:${pad(m)}` : null
}

function ymd(y: number, mo: number, d: number): string | null {
  const dt = new Date(y, mo - 1, d, 12)
  return dt.getMonth() === mo - 1 && dt.getDate() === d ? isoOf(dt) : null
}

/** A day and month without a year: the next one on or after today. */
function upcoming(mo: number, d: number, today: string): string | null {
  const y = Number(today.slice(0, 4))
  const a = ymd(y, mo, d)
  return a && a >= today ? a : ymd(y + 1, mo, d)
}

export function parseQuick(line: string, today: string, fallbackDate: string): Quick | null {
  let s = ` ${line.trim()} `
  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(s)
    if (m) s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)
    return m
  }

  const tags: string[] = []
  for (let m = take(/\s#([\p{L}\p{N}_]+)(?=\s)/u); m; m = take(/\s#([\p{L}\p{N}_]+)(?=\s)/u)) tags.push(m[1])
  const loc = take(/\s@"([^"]+)"(?=\s)/) ?? take(/\s@(\S+)(?=\s)/)
  const location = loc ? loc[1].replace(/_/g, ' ') : null

  let repeat: string | null = null
  const rep = take(/\s(?:every\s+(?:(\d+)\s+)?(day|days|weekday|weekdays|week|weeks|month|months|year|years)|(daily|weekly|monthly|yearly|annually|fortnightly))(?=\s)/i)
  if (rep) {
    const word = (rep[2] ?? rep[3]).toLowerCase()
    const n = rep[1] ? Number(rep[1]) : 1
    const unit = /^(day|days|weekday|weekdays|daily)$/.test(word) ? 'd' : /^(week|weeks|weekly)$/.test(word) ? 'w' : /fortnight/.test(word) ? 'w' : /^(month|months|monthly)$/.test(word) ? 'm' : 'y'
    repeat = `+${/fortnight/.test(word) ? 2 : n}${unit}`
  }

  let duration: number | null = null
  const dur = take(/\sfor\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?)(?=\s)/i)
  if (dur) duration = Math.round(Number(dur[1]) * (/^h/i.test(dur[2]) ? 60 : 1))

  // Times: a range first, then a single time ("at 9" or 9:30 or 2pm; a bare 14 only next to a date word or "at").
  let time: string | null = null
  let endTime: string | null = null
  const range = take(/\s(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?(?=\s)/i)
  if (range) {
    const endAmpm = range[6]
    const startAmpm = range[3] ?? endAmpm
    time = hm(Number(range[1]), Number(range[2] ?? 0), startAmpm)
    endTime = hm(Number(range[4]), Number(range[5] ?? 0), endAmpm)
    // "2-3pm" where 2pm would be after 3pm reads as morning: leave it to the person.
    if (!time || !endTime) { time = null; endTime = null }
  } else {
    const one = take(/\s(?:at\s+)?(\d{1,2})[:.](\d{2})\s*(am|pm)?(?=\s)/i) ?? take(/\s(?:at\s+)?(\d{1,2})\s*(am|pm)(?=\s)/i) ?? take(/\sat\s+(\d{1,2})(?=\s)/i)
    if (one) {
      const ampm = one.length > 3 ? one[3] : /am|pm/i.test(one[2] ?? '') ? one[2] : undefined
      const minutes = one[2] && /^\d+$/.test(one[2]) ? Number(one[2]) : 0
      time = hm(Number(one[1]), minutes, ampm)
    }
  }

  // Dates.
  const dates: string[] = []
  const dateRes: [RegExp, (m: RegExpExecArray) => string | null][] = [
    [/\s(today|tod)(?=\s)/i, () => today],
    [/\s(tomorrow|tmrw?|tom)(?=\s)/i, () => addDays(today, 1)],
    [/\sin\s+(\d+)\s+(days?|weeks?)(?=\s)/i, (m) => addDays(today, Number(m[1]) * (/^w/i.test(m[2]) ? 7 : 1))],
    [/\s(\d{4})-(\d{2})-(\d{2})(?=\s)/, (m) => ymd(+m[1], +m[2], +m[3])],
    [/\s(\d{1,2})[./](\d{1,2})[./](\d{2,4})(?=\s)/, (m) => ymd(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1])],
    [/\s(\d{1,2})[./](\d{1,2})(?=\s)/, (m) => upcoming(+m[2], +m[1], today)],
    [new RegExp(`\\s(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS.join('|')})[a-z]*(?=\\s)`, 'i'), (m) => upcoming(MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1], today)],
    [new RegExp(`\\s(${MONTHS.join('|')})[a-z]*\\s+(\\d{1,2})(?:st|nd|rd|th)?(?=\\s)`, 'i'), (m) => upcoming(MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2], today)],
    [new RegExp(`\\s(next\\s+)?(${DAYS.join('|')})[a-z]*(?=\\s)`, 'i'), (m) => {
      const want = DAYS.indexOf(m[2].slice(0, 3).toLowerCase())
      const now = dateOf(today).getDay()
      const ahead = (want - now + 7) % 7
      return addDays(today, ahead + (m[1] ? (ahead === 0 ? 7 : 7) : 0))
    }],
  ]
  let at = -1
  for (const [re, f] of dateRes) {
    const m = take(re)
    if (m) { const d = f(m); if (d) { dates.push(d); at = m.index }; break }
  }
  // A second date only straight after the first, joined by a range word ("3/12 - 6/12", "mon to wed").
  const joint = at >= 0 ? /^\s*(?:-|–|to|until|till)(?=\s)/i.exec(s.slice(at)) : null
  if (joint) {
    const before = s
    s = s.slice(0, at) + ' ' + s.slice(at + joint[0].length)
    let found = false
    for (const [re, f] of dateRes) {
      const m = re.exec(s)
      if (m && m.index <= at + 1) {
        const d = f(m)
        if (d) { dates.push(d); s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); found = true }
        break
      }
    }
    if (!found) s = before
  }

  if (time && !endTime && duration) {
    const [h, m] = time.split(':').map(Number)
    const end = Math.min(h * 60 + m + duration, 23 * 60 + 59)
    endTime = `${pad(Math.floor(end / 60))}:${pad(end % 60)}`
  }
  if (time && !endTime) {
    const [h, m] = time.split(':').map(Number)
    const end = Math.min(h * 60 + m + 60, 23 * 60 + 59)
    endTime = `${pad(Math.floor(end / 60))}:${pad(end % 60)}`
  }

  const title = s.replace(/\s+/g, ' ').trim()
  if (!title) return null
  const date = dates[0] ?? fallbackDate
  const endDate = dates[1] && dates[1] > date ? dates[1] : null
  return { title, date, endDate, time: endDate ? null : time, endTime: endDate ? null : endTime, repeat: endDate ? null : repeat, location, tags }
}
