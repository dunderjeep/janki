/**
 * Bills: the TODOs under "* Bills" in tasks.org (Next's Life list), so Emacs,
 * the calendar and this tab all see the same thing. Nothing is kept anywhere
 * else.
 *
 *   ** TODO Brønnøysundregistrene — ENK registration fee NOK 2 181,00
 *   SCHEDULED: <2026-12-05 Sat>          ← the day you mean to pay (optional)
 *   DEADLINE: <2026-12-13 Sun -7d>       ← when it is due; +1m on a repeating bill
 *   :PROPERTIES:
 *   :PAYEE: / :AMOUNT: / :CURRENCY: / :ACCOUNT: / :KID: / :INVOICE: / :BOOKS:
 *   :END:
 *
 * BOOKS is "bokki <account>" (the ENK's books), "banki" or "personal". Paying
 * marks it DONE the org way: a repeating bill moves to its next due date and
 * notes LAST_REPEAT; a one-off is closed and gets :PAID:.
 */
import { randomUUID } from 'node:crypto'
import {
  applyTodo, getProperty, NOTE, noteAt, setProperty, subtreeEnd, timestampText, updateNoteAt,
  type Heading, type Timestamp,
} from 'notes/server'
import { DEFAULT_CHART } from './bokki/chart'
import { osloToday } from './bokki/reports'
import { ChainError } from './chains/errors'

export const BILLS_NOTE = 'tasks.org'
export const BILLS_HEADING = 'Bills'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const DONE = new Set(['DONE', 'CANCELLED', 'CANCELED'])
const REPEATS = ['', '+1w', '+2w', '+1m', '+3m', '+6m', '+1y'] as const
/** How long a paid one-off stays in the "Paid" list. */
const PAID_DAYS = 90

export type Bill = {
  pos: number
  title: string
  done: boolean
  payee: string
  what: string | null
  amount: string | null
  currency: string | null
  due: string | null
  repeat: string | null
  warnDays: number | null
  payOn: string | null
  kid: string | null
  account: string | null
  invoice: string | null
  books: string | null
  /** The day it was last paid: PAID on a one-off, LAST_REPEAT on a repeating bill. */
  paidOn: string | null
  notes: string | null
}

export type BillInput = {
  payee: string
  what?: string | null
  amount?: string | null
  currency?: string | null
  due: string
  repeat?: string | null
  payOn?: string | null
  kid?: string | null
  account?: string | null
  invoice?: string | null
  books?: string | null
  notes?: string | null
}

export type BillRef = { pos: number; title: string }

const weekday = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
const dayStamp = (date: string, extra: Partial<Timestamp> = {}): Timestamp => ({ active: true, date, day: weekday(date), ...extra })
const dateIn = (s: string | null) => s?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null
const daysBefore = (w?: string) => { const m = /^-(\d+)d$/.exec(w ?? ''); return m ? Number(m[1]) : null }

/** "2181.00" from "2 181,00", "2181", "94.58"; null if it isn't a sum. */
export function cleanAmount(s: string | null | undefined): string | null {
  const t = (s ?? '').replace(/[\s  ]/g, '')
  if (!t) return null
  // A comma is the decimal mark when it is last and has 1–2 digits after it.
  const norm = /,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(norm)) throw new ChainError('An amount is like 2181,00')
  return Number(norm).toFixed(2)
}

/** NOK 2 181,00 / CAD 94.58: how an amount reads in a title. */
export function moneyText(amount: string, currency: string | null) {
  const n = Number(amount)
  const cur = currency || 'NOK'
  const text = cur === 'NOK'
    ? new Intl.NumberFormat('nb-NO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
    : new Intl.NumberFormat('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
  return `${cur} ${text.replace(/[  ]/g, ' ')}`
}

const titleOf = (b: BillInput) =>
  `${b.payee}${b.what ? ` — ${b.what}` : ''}${b.amount ? ` ${moneyText(b.amount, b.currency ?? null)}` : ''}`

/** Where the Bills section is: its index and the end of its subtree. */
function section(hs: Heading[]): { at: number; end: number } | null {
  const at = hs.findIndex((h) => h.level === 1 && h.title.trim() === BILLS_HEADING)
  return at < 0 ? null : { at, end: subtreeEnd(hs, at) }
}

function billOf(h: Heading, pos: number): Bill {
  const prop = (k: string) => getProperty(h, k)?.trim() || null
  const payee = prop('PAYEE')
  const done = !!h.todo && DONE.has(h.todo)
  return {
    pos,
    title: h.title,
    done,
    // Bills written by hand have no PAYEE: their title is the payee.
    payee: payee ?? h.title,
    what: prop('WHAT'),
    amount: prop('AMOUNT'),
    currency: prop('CURRENCY'),
    due: h.deadline?.date ?? null,
    repeat: h.deadline?.repeat ?? null,
    warnDays: daysBefore(h.deadline?.warning),
    payOn: h.scheduled?.date ?? null,
    kid: prop('KID'),
    account: prop('ACCOUNT'),
    invoice: prop('INVOICE'),
    books: prop('BOOKS'),
    paidOn: dateIn(prop('PAID')) ?? dateIn(prop('LAST_REPEAT')) ?? (done ? h.closed?.date ?? null : null),
    notes: h.body?.trim() || null,
  }
}

export async function listBills(did: string) {
  const found = await noteAt(did, BILLS_NOTE)
  const hs = found?.note.headings ?? []
  const s = section(hs)
  const today = osloToday()
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - PAID_DAYS * 86_400_000).toISOString().slice(0, 10)
  const all = s ? hs.slice(s.at + 1, s.end).map((h, i) => ({ h, pos: s.at + 2 + i })).filter(({ h }) => h.level === 2 && h.todo) : []
  const bills = all.map(({ h, pos }) => billOf(h, pos))
  const byDue = (a: Bill, b: Bill) => (a.payOn ?? a.due ?? '9999').localeCompare(b.payOn ?? b.due ?? '9999') || a.title.localeCompare(b.title)
  return {
    today,
    note: BILLS_NOTE,
    open: bills.filter((b) => !b.done).sort(byDue),
    paid: bills
      .filter((b) => b.paidOn && b.paidOn >= cutoff)
      .sort((a, b) => b.paidOn!.localeCompare(a.paidOn!)),
    bokkiAccounts: DEFAULT_CHART.filter((a) => a.type === 'expense').map((a) => ({ code: a.code, name: a.nameEn })),
  }
}

function checked(b: BillInput): BillInput {
  const one = (s: string | null | undefined, max = 200) => (s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max) || null
  const payee = one(b.payee)
  if (!payee) throw new ChainError('Who is the bill from?')
  if (!ISO.test(b.due ?? '')) throw new ChainError('When is it due? (YYYY-MM-DD)')
  if (b.payOn && !ISO.test(b.payOn)) throw new ChainError('A pay day is YYYY-MM-DD')
  const repeat = b.repeat || null
  if (repeat && !(REPEATS as readonly string[]).includes(repeat)) throw new ChainError('A repeat is like +1m')
  const currency = one(b.currency, 3)?.toUpperCase() ?? 'NOK'
  if (!/^[A-Z]{3}$/.test(currency)) throw new ChainError('A currency is three letters, like NOK')
  const kid = one(b.kid, 25)?.replace(/\s/g, '') ?? null
  if (kid && !/^\d{2,25}-?$/.test(kid)) throw new ChainError('A KID is digits only')
  const books = one(b.books, 40)
  if (books && !/^(bokki \d{4}|banki|personal)$/.test(books)) throw new ChainError('Books is "bokki 7790", "banki" or "personal"')
  return {
    payee, what: one(b.what), amount: cleanAmount(b.amount), currency, due: b.due, repeat, payOn: b.payOn || null,
    kid, account: one(b.account, 40), invoice: one(b.invoice, 60), books, notes: (b.notes ?? '').trim().slice(0, 5000) || null,
  }
}

/** Writes a bill's fields onto its heading (title, dates, drawer, notes). */
function write(h: Heading, b: BillInput) {
  h.title = titleOf(b)
  const old = h.deadline
  // A due date keeps the warning it had (or a week, by default).
  h.deadline = dayStamp(b.due, { ...(b.repeat ? { repeat: b.repeat } : {}), warning: old?.warning ?? '-7d' })
  if (b.payOn) h.scheduled = dayStamp(b.payOn)
  else delete h.scheduled
  const props: [string, string | null | undefined][] = [
    ['PAYEE', b.payee], ['WHAT', b.what], ['AMOUNT', b.amount], ['CURRENCY', b.amount ? b.currency : null],
    ['ACCOUNT', b.account], ['KID', b.kid], ['INVOICE', b.invoice], ['BOOKS', b.books],
  ]
  for (const [k, v] of props) setProperty(h, k, v ?? null)
  if (b.notes) h.body = b.notes
  else delete h.body
}

/** The heading a ref means, or a refusal if it changed since the tab read it. */
function headingOf(hs: Heading[], r: BillRef): Heading {
  const s = section(hs)
  const h = hs[r.pos - 1]
  if (!s || !h || r.pos - 1 <= s.at || r.pos - 1 >= s.end || h.title !== r.title) {
    throw new ChainError('That bill changed since this page read it: reload and try again', 409)
  }
  return h
}

const checkRef = (r: BillRef): BillRef => {
  if (!r || !Number.isInteger(r.pos) || r.pos < 1 || typeof r.title !== 'string') throw new ChainError('Which bill?')
  return r
}

export async function addBill(did: string, input: BillInput) {
  const b = checked(input)
  await updateNoteAt(did, BILLS_NOTE, (note) => {
    const hs = note.headings
    let s = section(hs)
    if (!s) {
      hs.push({ level: 1, title: BILLS_HEADING, properties: [{ key: 'CHAIN_ID', value: randomUUID() }] })
      s = { at: hs.length - 1, end: hs.length }
    }
    const h: Heading = { level: 2, todo: 'TODO', title: '', properties: [{ key: 'CHAIN_ID', value: randomUUID() }] }
    write(h, b)
    hs.splice(s.end, 0, h)
  }, { create: () => ({ $type: NOTE, title: 'tasks', path: BILLS_NOTE, headings: [], createdAt: new Date().toISOString() }) })
  return { title: titleOf(b) }
}

export async function updateBill(did: string, ref: BillRef, input: BillInput) {
  const r = checkRef(ref)
  const b = checked(input)
  await updateNoteAt(did, BILLS_NOTE, (note) => write(headingOf(note.headings, r), b))
}

/** Sets (or clears) the day you mean to pay: the bill's SCHEDULED, so it is on the calendar that day. */
export async function setPayOn(did: string, ref: BillRef, date: string | null) {
  const r = checkRef(ref)
  if (date && !ISO.test(date)) throw new ChainError('A pay day is YYYY-MM-DD')
  await updateNoteAt(did, BILLS_NOTE, (note) => {
    const h = headingOf(note.headings, r)
    if (date) h.scheduled = dayStamp(date)
    else delete h.scheduled
  })
}

/**
 * Marks a bill paid on `paidOn`. Gives back where to post it in Bokki when its
 * BOOKS say so, filled in from the bill.
 */
export async function payBill(did: string, ref: BillRef, paidOn: string) {
  const r = checkRef(ref)
  if (!ISO.test(paidOn)) throw new ChainError('A day is YYYY-MM-DD')
  const bill = await updateNoteAt(did, BILLS_NOTE, (note) => {
    const h = headingOf(note.headings, r)
    if (h.todo && DONE.has(h.todo)) throw new ChainError('That bill is already paid')
    const before = billOf(h, r.pos)
    // A pay day that doesn't repeat is used up once it's paid.
    if (h.scheduled && !h.scheduled.repeat) delete h.scheduled
    const at = new Date(`${paidOn}T12:00:00`)
    applyTodo(h, 'DONE', at)
    if (!before.repeat) setProperty(h, 'PAID', timestampText({ active: false, date: paidOn, day: weekday(paidOn) }))
    return { ...before, paidOn }
  })
  return { bokkiUrl: bill ? bokkiUrl(bill) : null }
}

function bokkiUrl(b: Bill): string | null {
  const m = /^bokki (\d{4})$/.exec(b.books ?? '')
  if (!m) return null
  const q = new URLSearchParams({ date: b.paidOn ?? osloToday(), account: m[1], counterparty: b.payee, description: b.what ?? b.payee })
  if (b.amount && (b.currency ?? 'NOK') === 'NOK') q.set('amount', b.amount.replace('.', ','))
  // Bills from the state and most fees carry no MVA; anything else is left for the form to guess.
  if (/0 ?% ?MVA|0% MVA/i.test(b.notes ?? '')) q.set('mva', '0')
  return `/bokki/ny?${q}`
}
