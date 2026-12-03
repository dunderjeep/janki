/**
 * Contacts, kept as org in contacts.org so Emacs's agenda and Next's calendar
 * see the same people and dates. Nothing is stored anywhere else.
 *
 *   * Sam                                   :family:
 *   :PROPERTIES:
 *   :ID:       …            a contact is an org node, so notes can link to it
 *   :RELATION: son
 *   :JOB_TITLE: …
 *   :COMPANY:  …            where they work (vCard's ORG)
 *   :BLOOD_TYPE: O+
 *   :ALLERGIES: peanuts, penicillin   split by commas
 *   :LINKS:    https://linkedin.com/in/… https://bsky.app/profile/…   what each is, read from its address
 *   :PHONE:    +47 900 00 000 (mobile); 22 33 44 55 (work)   numbers split by ";", a label in brackets
 *   :EMAIL:    sam@school.no sam@gmail.com                   split by spaces, the primary first (as org-contacts)
 *   :PHOTO:    bafkrei…     their picture: a blob in the notes' store, by content ID
 *   :ADDRESS:  …            where they live, linked to the map (org-contacts' name for it)
 *   :END:
 *   %%(org-anniversary 2015 3 12) Sam's birthday (%d)
 *   About text…
 *   ** Adventure day                          an event: an org appointment
 *   :PROPERTIES:
 *   :ITEM_ID:  …
 *   :END:
 *   <2026-11-26 Thu +1w>
 *   ** Christmas party
 *   <2026-12-18 Fri 17:00>
 *   *** TODO Get his costume together         a reminder: a TODO scheduled LEAD before
 *   SCHEDULED: <2026-12-17 Thu>
 *   :PROPERTIES:
 *   :LEAD:     1d
 *   :END:
 *   ** Said he wants a bike                   :note:
 *   [2026-11-26 Thu 10:00]
 *   …
 *
 * Birthdays and anniversaries are org's diary lines, which the calendar reads.
 * A reminder's day follows its event: when an event is moved anywhere (here,
 * the calendar, the org editor) a write hook moves its reminders with it.
 */
import { randomUUID } from 'node:crypto'
import {
  applyTodo, blobCid, CID, getProperty, notesHost, noteAt, nowStamp, occurrences, onNoteWrite, parseTimestamp, rangeAgenda, setProperty, subtreeEnd,
  timestampText, updateNoteAt, NOTE, type CalEntry, type Heading, type NoteRecord, type Timestamp,
} from 'notes/server'
import { ChainError } from './chains/errors'
import { linksOf, normalizeLink, type ContactLink } from './contactLinks'

export const CONTACTS_NOTE = process.env.NOTES_CONTACTS ?? 'contacts.org'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const HM = /^([01]\d|2[0-3]):[0-5]\d$/
const REPEAT = /^\+\d+[dwmy]$/
const LEAD = /^(\d{1,3})([hdw])$/
const ACTIVE = /<\d{4}-\d{2}-\d{2}[^>\n]*>/
const ANNIVERSARY = /^%%\(org-anniversary\s+(\d{4})\s+(\d{1,2})\s+(\d{1,2})\)\s*(.*)$/
const DAY = 86_400_000
/** The year written for a date whose year is not known (org-anniversary needs one). */
const UNKNOWN_YEAR = 1900

const weekday = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const localToday = () => {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

// ── What the app sees ─────────────────────────────────────────────────────────

export type ContactDate = { label: string; year: number | null; month: number; day: number }
export type ContactReminder = { id: string; title: string; lead: string; on: string | null; time: string | null; done: boolean }
export type ContactEvent = {
  id: string
  title: string
  date: string
  time: string | null
  endTime: string | null
  repeat: string | null
  /** The next time it happens, today or later (null if it is over). */
  next: string | null
  reminders: ContactReminder[]
}
export type ContactPhone = { number: string; label: string | null }
export type ContactNote = { id: string; title: string; text: string; at: string | null }
export type Upcoming = { kind: 'event' | 'anniversary' | 'reminder'; date: string; time: string | null; title: string; done?: boolean }
export type Contact = {
  id: string
  name: string
  relation: string | null
  jobTitle: string | null
  company: string | null
  bloodType: string | null
  allergies: string[]
  /** Their profiles and sites: LinkedIn, Instagram, Bluesky, a website… */
  links: ContactLink[]
  /** Their picture's content ID (served by /api/gtd/blob/<cid>), or null. */
  photo: string | null
  /** The first number. */
  phone: string | null
  phones: ContactPhone[]
  /** The primary email: the first. */
  email: string | null
  emails: string[]
  address: string | null
  tags: string[]
  about: string
  dates: ContactDate[]
  events: ContactEvent[]
  notes: ContactNote[]
  /** The next 60 days: events, birthdays and reminders, soonest first. */
  upcoming: Upcoming[]
  /** When anything about them last changed ("YYYY-MM-DD HH:MM"). */
  touched: string | null
}

// ── Reading ───────────────────────────────────────────────────────────────────

/** The first active timestamp in a heading's title or body (an event's time). */
function eventStamp(h: Heading): Timestamp | null {
  const m = ACTIVE.exec(h.body ?? '') ?? ACTIVE.exec(h.title)
  return m ? parseTimestamp(m[0]) : null
}

const isNote = (h: Heading) => (h.tags ?? []).includes('note')

function datesOf(body: string): ContactDate[] {
  const out: ContactDate[] = []
  for (const line of body.split('\n')) {
    const m = ANNIVERSARY.exec(line.trim())
    if (!m) continue
    // A year is known when the age is shown ("(%d)"), or when it is not the placeholder
    // (a line typed in Emacs may give the year and leave the age out).
    const known = /\(%d\)\s*$/.test(m[4]) || Number(m[1]) !== UNKNOWN_YEAR
    out.push({ label: m[4].replace(/\s*\(%d\)\s*$/, '').trim(), year: known ? Number(m[1]) : null, month: Number(m[2]), day: Number(m[3]) })
  }
  return out
}

/** EMAIL: addresses split by spaces or commas, the primary first. */
const emailsOf = (v: string | null) => (v ?? '').split(/[\s,;]+/).map((e) => e.replace(/^mailto:/i, '')).filter(Boolean)

/** PHONE: numbers split by ";", each with an optional label in brackets: "+47 900 00 000 (mobile)". */
function phonesOf(v: string | null): ContactPhone[] {
  return (v ?? '').split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
    const m = /^(.*?)\s*\(([^()]*)\)$/.exec(p)
    return m && m[1] ? { number: m[1].trim(), label: m[2].trim() || null } : { number: p, label: null }
  })
}

/** A contact's body without its diary lines: the "about" text. */
const aboutOf = (body: string) => body.split('\n').filter((l) => !ANNIVERSARY.test(l.trim())).join('\n').trim()

/** Where each contact starts and ends in the note: [start, end) heading indexes. */
function contactRanges(note: NoteRecord): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []
  note.headings.forEach((h, i) => {
    if (h.level !== 1) return
    out.push({ start: i, end: subtreeEnd(note.headings, i) })
  })
  return out
}

function readContact(note: NoteRecord, start: number, end: number, entries: CalEntry[], today: string): Contact {
  const hs = note.headings
  const h = hs[start]
  const events: ContactEvent[] = []
  const notes: ContactNote[] = []
  for (let i = start + 1; i < end; i++) {
    const x = hs[i]
    if (x.level !== 2) continue
    const id = getProperty(x, 'ITEM_ID') ?? `pos:${i + 1}`
    if (isNote(x)) {
      const lines = (x.body ?? '').split('\n')
      const at = /^\[(\d{4}-\d{2}-\d{2})[^\]]*?(\d{1,2}:\d{2})?\]$/.exec(lines[0]?.trim() ?? '')
      notes.push({
        id, title: x.title,
        text: (at ? lines.slice(1) : lines).join('\n').trim(),
        at: at ? `${at[1]}${at[2] ? ` ${at[2].padStart(5, '0')}` : ''}` : null,
      })
      continue
    }
    const ts = eventStamp(x)
    if (!ts) continue
    const reminders: ContactReminder[] = []
    for (let j = i + 1; j < end && hs[j].level > 2; j++) {
      const r = hs[j]
      const lead = getProperty(r, 'LEAD')
      if (!r.todo || !lead) continue
      reminders.push({
        id: getProperty(r, 'ITEM_ID') ?? `pos:${j + 1}`, title: r.title, lead,
        on: r.scheduled?.date ?? null, time: r.scheduled?.time ?? null, done: r.todo === 'DONE' || r.todo === 'CANCELLED',
      })
    }
    const next = occurrences(ts.date, ts.repeat, today, addDays(today, 3660))[0] ?? null
    events.push({
      id, title: x.title.replace(ACTIVE, '').trim(), date: ts.date, time: ts.time ?? null, endTime: ts.endTime ?? null,
      repeat: ts.repeat ?? null, next, reminders,
    })
  }

  // Everything the calendar puts on the next 60 days for this contact, by where it sits in the note.
  const dates = datesOf(h.body ?? '')
  const upcoming: Upcoming[] = []
  const seen = new Set<string>()
  for (const e of entries) {
    if (e.pos < start + 1 || e.pos > end) continue
    const kind = e.kind === 'anniversary' ? 'anniversary' : e.kind === 'event' ? 'event' : e.todo ? 'reminder' : null
    if (!kind || (kind === 'reminder' && e.done)) continue
    // A weekly event shows once, at its next time.
    const once = `${e.pos}#${e.kind}#${kind === 'anniversary' ? e.heading : ''}`
    if (seen.has(once)) continue
    seen.add(once)
    // A line with a known year but no "(%d)" gets its age here.
    const date = kind === 'anniversary' && !/\(\d+\)$/.test(e.heading) ? dates.find((d) => d.year && d.label === e.heading) : undefined
    const title = date ? `${e.heading} (${Number(e.date.slice(0, 4)) - date.year!})` : e.heading
    upcoming.push({ kind, date: e.date, time: e.time, title })
  }

  const phones = phonesOf(getProperty(h, 'PHONE'))
  const emails = emailsOf(getProperty(h, 'EMAIL'))
  const touched = getProperty(h, 'TOUCHED')
  const t = touched && /(\d{4}-\d{2}-\d{2})[^\]]*?(\d{1,2}:\d{2})?\]/.exec(touched)
  return {
    id: getProperty(h, 'ID') ?? `pos:${start + 1}`,
    name: h.title,
    relation: getProperty(h, 'RELATION'),
    jobTitle: getProperty(h, 'JOB_TITLE'),
    company: getProperty(h, 'COMPANY'),
    bloodType: getProperty(h, 'BLOOD_TYPE'),
    allergies: (getProperty(h, 'ALLERGIES') ?? '').split(',').map((a) => a.trim()).filter(Boolean),
    links: linksOf(getProperty(h, 'LINKS')),
    photo: CID.test(getProperty(h, 'PHOTO') ?? '') ? getProperty(h, 'PHOTO') : null,
    phone: phones[0]?.number ?? null,
    phones,
    email: emails[0] ?? null,
    emails,
    address: getProperty(h, 'ADDRESS'),
    tags: h.tags ?? [],
    about: aboutOf(h.body ?? ''),
    dates,
    events: events.sort((a, b) => (a.next ?? '9999').localeCompare(b.next ?? '9999')),
    notes: notes.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? '')),
    upcoming: upcoming.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99')),
    touched: t ? `${t[1]}${t[2] ? ` ${t[2].padStart(5, '0')}` : ''}` : null,
  }
}

export async function listContacts(did: string): Promise<{ contacts: Contact[]; today: string; file: string }> {
  const today = localToday()
  const found = await noteAt(did, CONTACTS_NOTE)
  if (!found) return { contacts: [], today, file: CONTACTS_NOTE }
  const entries = await rangeAgenda(did, [CONTACTS_NOTE], today, addDays(today, 60))
  const contacts = contactRanges(found.note).map(({ start, end }) => readContact(found.note, start, end, entries, today))
  return { contacts: contacts.sort((a, b) => a.name.localeCompare(b.name)), today, file: CONTACTS_NOTE }
}

// ── Writing ───────────────────────────────────────────────────────────────────

const text = (v: unknown, max: number, what: string): string => {
  const t = typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ').trim() : ''
  if (t.length > max) throw new ChainError(`${what} is too long`)
  return t
}
const required = (v: unknown, max: number, what: string) => {
  const t = text(v, max, what)
  if (!t) throw new ChainError(`${what} is missing`)
  return t
}

async function edit<T>(did: string, change: (note: NoteRecord) => T): Promise<T> {
  return (await updateNoteAt(did, CONTACTS_NOTE, change, {
    create: () => ({ $type: NOTE, title: 'Contacts', path: CONTACTS_NOTE, headings: [], createdAt: new Date().toISOString() }),
  })) as T
}

/** The contact's [start, end), or a refusal. */
function locateContact(note: NoteRecord, id: string) {
  const r = contactRanges(note).find(({ start }) => (getProperty(note.headings[start], 'ID') ?? `pos:${start + 1}`) === id)
  if (!r) throw new ChainError('That contact is no longer there. Reload the page.', 404)
  return r
}

function locateItem(note: NoteRecord, contactId: string, itemId: string): number {
  const { start, end } = locateContact(note, contactId)
  for (let i = start + 1; i < end; i++) {
    if ((getProperty(note.headings[i], 'ITEM_ID') ?? `pos:${i + 1}`) === itemId) return i
  }
  throw new ChainError('That is no longer there. Reload the page.', 404)
}

export type ContactInput = {
  name?: unknown; relation?: unknown; jobTitle?: unknown; company?: unknown; bloodType?: unknown; allergies?: unknown; links?: unknown; address?: unknown; tags?: unknown; about?: unknown
  /** One number, or all of them as [{ number, label }] (the first shown first). */
  phone?: unknown; phones?: unknown
  /** One address, or all of them, the primary first. */
  email?: unknown; emails?: unknown
}

export const BLOOD_TYPES = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'] as const

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/

function phonesText(v: unknown): string {
  const list = (Array.isArray(v) ? v : []).slice(0, 10).map((p) => ({
    number: text(typeof p === 'string' ? p : p?.number, 60, 'A phone number').replace(/[;()]/g, ''),
    label: text(typeof p === 'string' ? '' : p?.label, 30, 'A phone label').replace(/[;()]/g, ''),
  })).filter((p) => p.number)
  return list.map((p) => (p.label ? `${p.number} (${p.label})` : p.number)).join('; ')
}

function emailsText(v: unknown): string {
  const list = [...new Set((Array.isArray(v) ? v : []).slice(0, 10).map((e) => text(e, 200, 'An email')).filter(Boolean))]
  for (const e of list) if (!EMAIL.test(e)) throw new ChainError(`${e} is not an email address`)
  return list.join(' ')
}

function applyFields(h: Heading, c: ContactInput) {
  if (c.name !== undefined) h.title = required(c.name, 120, 'A name')
  for (const [key, field, max] of [['RELATION', 'relation', 80], ['JOB_TITLE', 'jobTitle', 120], ['COMPANY', 'company', 120], ['ADDRESS', 'address', 300]] as const) {
    if (c[field] !== undefined) setProperty(h, key, text(c[field], max, key.toLowerCase()) || null)
  }
  if (c.bloodType !== undefined) {
    const b = text(c.bloodType, 4, 'blood type').toUpperCase().replace('−', '-')
    if (b && !(BLOOD_TYPES as readonly string[]).includes(b)) throw new ChainError('A blood type is like O+ or AB-')
    setProperty(h, 'BLOOD_TYPE', b || null)
  }
  if (c.allergies !== undefined) {
    const raw = Array.isArray(c.allergies) ? c.allergies : String(c.allergies ?? '').split(',')
    const list = [...new Set(raw.slice(0, 30).map((a) => text(a, 60, 'An allergy').replace(/,/g, ' ').trim()).filter(Boolean))]
    setProperty(h, 'ALLERGIES', list.join(', ') || null)
  }
  if (c.links !== undefined) {
    const list = (Array.isArray(c.links) ? c.links : []).slice(0, 20).map((l) => String(l ?? '').trim()).filter(Boolean).map((l) => {
      const url = normalizeLink(l.slice(0, 500))
      if (!url) throw new ChainError(`${l.slice(0, 60)} is not a web address`)
      return url
    })
    setProperty(h, 'LINKS', [...new Set(list)].join(' ') || null)
  }
  if (c.phones !== undefined) setProperty(h, 'PHONE', phonesText(c.phones) || null)
  else if (c.phone !== undefined) setProperty(h, 'PHONE', phonesText([c.phone]) || null)
  if (c.emails !== undefined) setProperty(h, 'EMAIL', emailsText(c.emails) || null)
  else if (c.email !== undefined) setProperty(h, 'EMAIL', emailsText([c.email]) || null)
  if (c.tags !== undefined) {
    const tags = (Array.isArray(c.tags) ? c.tags : []).map((t) => String(t).replace(/[^\p{L}\p{N}_@]/gu, '')).filter(Boolean).slice(0, 8)
    if (tags.length) h.tags = tags
    else delete h.tags
  }
  if (c.about !== undefined) {
    const about = typeof c.about === 'string' ? c.about.trim().slice(0, 5000) : ''
    const diary = (h.body ?? '').split('\n').filter((l) => ANNIVERSARY.test(l.trim()))
    h.body = [...diary, about].filter(Boolean).join('\n') || undefined
    if (!h.body) delete h.body
  }
}

export async function createContact(did: string, c: ContactInput): Promise<{ id: string }> {
  const id = randomUUID()
  await edit(did, (note) => {
    const h: Heading = { level: 1, title: '', properties: [{ key: 'ID', value: id }] }
    applyFields(h, { ...c, name: c.name ?? '' })
    note.headings.push(h)
  })
  return { id }
}

export async function updateContact(did: string, id: string, c: ContactInput): Promise<void> {
  await edit(did, (note) => applyFields(note.headings[locateContact(note, id).start], c))
}

/** Largest picture accepted, in bytes (the page shrinks it first). */
const MAX_PHOTO = 4 * 1024 * 1024

/** Sets their picture: the bytes go to the notes' blob store, the contact keeps its content ID. */
export async function setPhoto(did: string, id: string, bytes: Uint8Array, mimeType: string): Promise<{ photo: string }> {
  const blobs = notesHost().blobs
  if (!blobs) throw new ChainError('This janki has nowhere to keep pictures', 501)
  if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(mimeType)) throw new ChainError('A picture is a PNG, JPEG, GIF, WebP or AVIF')
  if (bytes.length === 0) throw new ChainError('That picture is empty')
  if (bytes.length > MAX_PHOTO) throw new ChainError('Pictures up to 4 MB')
  const cid = blobCid(bytes)
  await blobs.put(did, cid, bytes, mimeType)
  await edit(did, (note) => setProperty(note.headings[locateContact(note, id).start], 'PHOTO', cid))
  return { photo: cid }
}

/** Takes their picture away. The blob stays: something else may hold the same file. */
export async function removePhoto(did: string, id: string): Promise<void> {
  await edit(did, (note) => setProperty(note.headings[locateContact(note, id).start], 'PHOTO', null))
}

export async function deleteContact(did: string, id: string): Promise<void> {
  await edit(did, (note) => {
    const { start, end } = locateContact(note, id)
    note.headings.splice(start, end - start)
  })
}

/** Sets a contact's birthdays and anniversaries: their diary lines, rewritten. */
export async function setDates(did: string, id: string, dates: unknown): Promise<void> {
  const list = (Array.isArray(dates) ? dates : []).slice(0, 12).map((d) => {
    const label = required(d?.label, 80, 'What the date is')
    const month = Number(d?.month)
    const day = Number(d?.day)
    const year = d?.year === null || d?.year === undefined || d?.year === '' ? null : Number(d.year)
    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > 31) throw new ChainError('That is not a day of the year')
    if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2200)) throw new ChainError('That year looks wrong')
    return { label, month, day, year }
  })
  await edit(did, (note) => {
    const h = note.headings[locateContact(note, id).start]
    // Year unknown: org-anniversary needs one, so 1900, and no age shown.
    const lines = list.map((d) => `%%(org-anniversary ${d.year ?? UNKNOWN_YEAR} ${d.month} ${d.day}) ${d.label}${d.year ? ' (%d)' : ''}`)
    h.body = [...lines, aboutOf(h.body ?? '')].filter(Boolean).join('\n') || undefined
    if (!h.body) delete h.body
  })
}

export type EventInput = { title?: unknown; date?: unknown; time?: unknown; endTime?: unknown; repeat?: unknown }

function eventText(e: EventInput): { title: string; stamp: string } {
  const title = required(e.title, 200, 'What it is')
  const date = String(e.date ?? '')
  if (!ISO.test(date)) throw new ChainError('A day is YYYY-MM-DD')
  const time = e.time ? String(e.time) : null
  const endTime = e.endTime ? String(e.endTime) : null
  const repeat = e.repeat ? String(e.repeat) : null
  if (time && !HM.test(time)) throw new ChainError('A time is HH:MM')
  if (endTime && (!time || !HM.test(endTime) || endTime <= time)) throw new ChainError('It cannot end before it starts')
  if (repeat && !REPEAT.test(repeat)) throw new ChainError('A repeat is like +1w')
  const ts: Timestamp = { active: true, date, day: weekday(date), ...(time ? { time } : {}), ...(time && endTime ? { endTime } : {}), ...(repeat ? { repeat } : {}) }
  return { title, stamp: timestampText(ts) }
}

export async function addEvent(did: string, contactId: string, e: EventInput): Promise<{ id: string }> {
  const { title, stamp } = eventText(e)
  const id = randomUUID()
  await edit(did, (note) => {
    const { end } = locateContact(note, contactId)
    note.headings.splice(end, 0, { level: 2, title, properties: [{ key: 'ITEM_ID', value: id }], body: stamp })
  })
  return { id }
}

export async function updateEvent(did: string, contactId: string, itemId: string, e: EventInput): Promise<void> {
  const { title, stamp } = eventText(e)
  await edit(did, (note) => {
    const h = note.headings[locateItem(note, contactId, itemId)]
    h.title = title
    const body = (h.body ?? '').replace(new RegExp(`${ACTIVE.source}(--${ACTIVE.source})?\\n?`), '').trim()
    h.body = [stamp, body].filter(Boolean).join('\n')
  })
}

/** Removes an event, a note or a reminder, with anything under it. */
export async function removeItem(did: string, contactId: string, itemId: string): Promise<void> {
  await edit(did, (note) => {
    const i = locateItem(note, contactId, itemId)
    note.headings.splice(i, subtreeEnd(note.headings, i) - i)
  })
}

export async function addNote(did: string, contactId: string, raw: unknown): Promise<{ id: string }> {
  const all = typeof raw === 'string' ? raw.trim().slice(0, 10_000) : ''
  if (!all) throw new ChainError('Write something first')
  const [first, ...rest] = all.split('\n')
  const title = first.length > 100 ? `${first.slice(0, 97).trimEnd()}…` : first
  const textBody = (first.length > 100 ? all : rest.join('\n')).trim()
  const id = randomUUID()
  await edit(did, (note) => {
    const { end } = locateContact(note, contactId)
    note.headings.splice(end, 0, {
      level: 2, title, tags: ['note'], properties: [{ key: 'ITEM_ID', value: id }],
      body: [timestampText(nowStamp()), textBody].filter(Boolean).join('\n'),
    })
  })
  return { id }
}

// ── Reminders ─────────────────────────────────────────────────────────────────

/**
 * When a reminder for an event is due: LEAD before the event's next time.
 * "1d" a day before, "2w" two weeks, "3h" three hours (on the day, for a timed
 * event). A repeating event's reminder repeats with it.
 */
export function reminderStamp(event: Timestamp, lead: string, today = localToday()): Timestamp | null {
  const m = LEAD.exec(lead)
  if (!m) return null
  const n = Number(m[1])
  // For a repeating event, the next time it happens that the reminder is not already past.
  const leadDays = m[2] === 'd' ? n : m[2] === 'w' ? n * 7 : Math.ceil(n / 24)
  const next = occurrences(event.date, event.repeat, addDays(today, leadDays), addDays(today, leadDays + 3660))[0] ?? event.date
  if (m[2] === 'h' && event.time) {
    const [hh, mm] = event.time.split(':').map(Number)
    const at = new Date(Date.parse(`${next}T00:00:00Z`) + ((hh * 60 + mm) - n * 60) * 60_000)
    const date = at.toISOString().slice(0, 10)
    const time = at.toISOString().slice(11, 16)
    return { active: true, date, day: weekday(date), time, ...(event.repeat ? { repeat: event.repeat } : {}) }
  }
  const date = addDays(next, -(m[2] === 'h' ? Math.ceil(n / 24) : leadDays))
  return { active: true, date, day: weekday(date), ...(event.repeat ? { repeat: event.repeat } : {}) }
}

export async function addReminder(did: string, contactId: string, eventId: string, r: { title?: unknown; lead?: unknown }): Promise<{ id: string }> {
  const title = required(r.title, 200, 'What to do')
  const lead = String(r.lead ?? '')
  if (!LEAD.test(lead)) throw new ChainError('How long before: like 1d, 2w or 3h')
  const id = randomUUID()
  await edit(did, (note) => {
    const i = locateItem(note, contactId, eventId)
    const ev = eventStamp(note.headings[i])
    if (!ev) throw new ChainError('That event has no day')
    const scheduled = reminderStamp(ev, lead)
    note.headings.splice(subtreeEnd(note.headings, i), 0, {
      level: 3, todo: 'TODO', title, ...(scheduled ? { scheduled } : {}),
      properties: [{ key: 'ITEM_ID', value: id }, { key: 'LEAD', value: lead }],
    })
  })
  return { id }
}

export async function finishReminder(did: string, contactId: string, itemId: string, done: boolean): Promise<void> {
  await edit(did, (note) => applyTodo(note.headings[locateItem(note, contactId, itemId)], done ? 'DONE' : 'TODO'))
}

/**
 * The write hook: after any save of contacts.org, a reminder whose event's
 * time changed (or that has no day yet) is put LEAD before the event again.
 */
export function syncReminders(before: NoteRecord | null, after: NoteRecord): void {
  const stampsBefore = new Map<string, string>()
  for (const h of before?.headings ?? []) {
    const id = getProperty(h, 'ITEM_ID')
    const ts = eventStamp(h)
    if (id && ts) stampsBefore.set(id, timestampText(ts))
  }
  const hs = after.headings
  hs.forEach((h, i) => {
    const lead = getProperty(h, 'LEAD')
    if (!h.todo || !lead || h.todo === 'DONE' || h.todo === 'CANCELLED') return
    let p = i - 1
    while (p >= 0 && hs[p].level >= h.level) p--
    const parent = hs[p]
    const ev = parent && eventStamp(parent)
    if (!ev) return
    const pid = getProperty(parent, 'ITEM_ID')
    const moved = !pid || stampsBefore.get(pid) !== timestampText(ev)
    if (h.scheduled && !moved) return
    const s = reminderStamp(ev, lead)
    if (s) h.scheduled = s
  })
}

export function registerContacts(): void {
  onNoteWrite('contacts:reminders', { wants: (path) => path === CONTACTS_NOTE, beforeWrite: syncReminders })
}

// ── The most active ───────────────────────────────────────────────────────────

/**
 * The people to keep in mind now: anyone with something in the next 7 days
 * comes first (soonest first), then the rest by when anything about them last
 * changed.
 */
export function mostActive(contacts: Contact[], today: string, n = 5): Contact[] {
  const soon = addDays(today, 7)
  const nextOf = (c: Contact) => c.upcoming.find((u) => u.date <= soon)?.date ?? null
  return [...contacts]
    .sort((a, b) => {
      const na = nextOf(a)
      const nb = nextOf(b)
      if (na || nb) return (na ?? '9999').localeCompare(nb ?? '9999')
      return (b.touched ?? '').localeCompare(a.touched ?? '')
    })
    .slice(0, n)
}
