/**
 * Books, for one owner: what each book is, and each time through it.
 *
 * A book's shelf is its latest read's status: Want to read, Reading, Read or
 * Dropped. Its latest read is the one with the latest date (finished, else
 * started, else when it was put down), so a re-read moves it back to Reading.
 * A personal library is a few thousand books at most, so the list is read
 * whole and the browser sorts and filters it.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { AppError } from '@janki/app-kit/api'
import { db } from '../host'
import { bookReads, books, type BookRow, type ReadRow } from './schema'
import { COVER_TYPES, fetchCover, MAX_COVER, openLibraryDescription, type Candidate } from './lookup'

export type Status = 'want' | 'reading' | 'read' | 'dropped'
export const STATUSES: Status[] = ['want', 'reading', 'read', 'dropped']
export type Format = 'book' | 'graphic' | 'audio' | 'ebook'
export const FORMATS: Format[] = ['book', 'graphic', 'audio', 'ebook']
export type Precision = 'day' | 'month' | 'year'

export type ReadView = {
  id: string; status: Status; format: Format
  startedOn: string | null; finishedOn: string | null; precision: Precision
  rating: number | null; notes: string; addedAt: string
}

export type BookSummary = {
  id: string; title: string; subtitle: string; authors: string[]; year: number | null
  isbn: string | null; pages: number | null; publisher: string; series: string; seriesNo: number | null
  source: string; orgId: string | null; addedAt: string
  /** Changes when the cover does: put on the cover's URL so a new one is not cached as the old. */
  cover: number | null
  /** The latest read, which sets its shelf. */
  latest: ReadView | null
  /** Every read, latest first. */
  reads: ReadView[]
}

export type BookView = BookSummary & { description: string; language: string; subjects: string[]; sourceRef: string | null }

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const intOr = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null)

const readView = (r: ReadRow): ReadView => ({
  id: r.id, status: r.status as Status, format: r.format as Format,
  startedOn: r.startedOn, finishedOn: r.finishedOn, precision: r.finishedPrecision as Precision,
  rating: r.rating, notes: r.notes, addedAt: r.addedAt.toISOString(),
})

/** Latest first: by its date (finished, started, else added), then when it was added. */
const whenOf = (r: ReadView) => r.finishedOn ?? r.startedOn ?? r.addedAt.slice(0, 10)
const byLatest = (a: ReadView, b: ReadView) => whenOf(b).localeCompare(whenOf(a)) || b.addedAt.localeCompare(a.addedAt)

type BookCols = Omit<BookRow, 'cover' | 'ownerUid'> & { hasCover: boolean }

function summaryOf(b: BookCols, reads: ReadView[]): BookSummary {
  const sorted = [...reads].sort(byLatest)
  return {
    id: b.id, title: b.title, subtitle: b.subtitle, authors: b.authors, year: b.year, isbn: b.isbn, pages: b.pages,
    publisher: b.publisher, series: b.series, seriesNo: b.seriesNo, source: b.source, orgId: b.orgId, addedAt: b.addedAt.toISOString(),
    cover: b.hasCover ? b.updatedAt.getTime() : null, latest: sorted[0] ?? null, reads: sorted,
  }
}

const cols = {
  id: books.id, title: books.title, subtitle: books.subtitle, authors: books.authors, year: books.year, isbn: books.isbn,
  pages: books.pages, publisher: books.publisher, description: books.description, language: books.language,
  series: books.series, seriesNo: books.seriesNo, subjects: books.subjects, source: books.source, sourceRef: books.sourceRef,
  coverType: books.coverType, coverFrom: books.coverFrom, orgId: books.orgId, addedAt: books.addedAt, updatedAt: books.updatedAt,
  hasCover: sql<boolean>`${books.cover} is not null`,
}

/** Every book, each with its reads. */
export async function listBooks(uid: string): Promise<BookSummary[]> {
  const [rows, reads] = await Promise.all([
    db.select(cols).from(books).where(eq(books.ownerUid, uid)),
    db.select().from(bookReads).where(eq(bookReads.ownerUid, uid)),
  ])
  const by = new Map<string, ReadView[]>()
  for (const r of reads) {
    const list = by.get(r.bookId) ?? []
    list.push(readView(r))
    by.set(r.bookId, list)
  }
  return rows.map((b) => summaryOf(b, by.get(b.id) ?? []))
}

async function owned(uid: string, id: string): Promise<BookCols> {
  const [b] = await db.select(cols).from(books).where(and(eq(books.id, id), eq(books.ownerUid, uid)))
  if (!b) throw new AppError('That book is no longer here', 404)
  return b
}

export async function getBook(uid: string, id: string): Promise<BookView> {
  const b = await owned(uid, id)
  const reads = await db.select().from(bookReads).where(eq(bookReads.bookId, id))
  return { ...summaryOf(b, reads.map(readView)), description: b.description, language: b.language, subjects: b.subjects, sourceRef: b.sourceRef }
}

// ── Reads ─────────────────────────────────────────────────────────────────────

const DATE = /^\d{4}-\d{2}-\d{2}$/
const dateOr = (v: unknown): string | null | undefined => {
  if (v === null || v === '') return null
  if (typeof v !== 'string') return undefined
  if (!DATE.test(v) || Number.isNaN(Date.parse(v))) throw new AppError('Dates are written 2026-10-31')
  return v
}

export type ReadInput = {
  status?: Status; format?: Format; startedOn?: string | null; finishedOn?: string | null
  precision?: Precision; rating?: number | null; notes?: string
}

/** The fields of a read that were given and are sound. */
function readFields(b: Record<string, unknown>): Partial<ReadRow> {
  const set: Partial<ReadRow> = {}
  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status as Status)) throw new AppError('A read is wanted, reading, read or dropped')
    set.status = b.status as Status
  }
  if (b.format !== undefined) {
    if (!FORMATS.includes(b.format as Format)) throw new AppError('A format is book, graphic, audio or ebook')
    set.format = b.format as Format
  }
  const started = dateOr(b.startedOn)
  if (started !== undefined) set.startedOn = started
  const finished = dateOr(b.finishedOn)
  if (finished !== undefined) set.finishedOn = finished
  if (b.precision !== undefined) {
    if (!['day', 'month', 'year'].includes(b.precision as string)) throw new AppError('How well the date is known: day, month or year')
    set.finishedPrecision = b.precision as Precision
  }
  if (b.rating === null) set.rating = null
  else if (b.rating !== undefined) {
    const r = Number(b.rating)
    if (!Number.isFinite(r) || r < 0 || r > 5) throw new AppError('A rating is 0 to 5')
    set.rating = Math.round(r * 2) / 2
  }
  if (typeof b.notes === 'string') set.notes = b.notes.slice(0, 20000)
  return set
}

/** The book was touched: it comes first as the one you were last on (the dashboard's cover). */
const touch = (bookId: string) => db.update(books).set({ updatedAt: new Date() }).where(eq(books.id, bookId))

export async function addRead(uid: string, bookId: string, b: Record<string, unknown>): Promise<BookView> {
  await owned(uid, bookId)
  const set = readFields(b)
  const status = set.status ?? 'read'
  // Finishing today unless told when; starting today when it is begun.
  const today = new Date().toISOString().slice(0, 10)
  await db.insert(bookReads).values({
    format: 'book', notes: '', ...set, id: nanoid(), bookId, ownerUid: uid, status,
    finishedOn: set.finishedOn !== undefined ? set.finishedOn : status === 'read' ? today : null,
    startedOn: set.startedOn !== undefined ? set.startedOn : status === 'reading' ? today : null,
  })
  await touch(bookId)
  return getBook(uid, bookId)
}

async function ownedRead(uid: string, readId: string): Promise<ReadRow> {
  const [r] = await db.select().from(bookReads).where(and(eq(bookReads.id, readId), eq(bookReads.ownerUid, uid)))
  if (!r) throw new AppError('That read is no longer here', 404)
  return r
}

/** Changes a read. Marking it read gives it today as the day it was finished, unless it has one. */
export async function updateRead(uid: string, readId: string, b: Record<string, unknown>): Promise<BookView> {
  const r = await ownedRead(uid, readId)
  const set = readFields(b)
  const today = new Date().toISOString().slice(0, 10)
  if (set.status === 'read' && r.status !== 'read' && set.finishedOn === undefined && !r.finishedOn) { set.finishedOn = today; set.finishedPrecision = 'day' }
  if (set.status === 'reading' && r.status === 'want' && set.startedOn === undefined && !r.startedOn) set.startedOn = today
  if (Object.keys(set).length) { await db.update(bookReads).set(set).where(eq(bookReads.id, readId)); await touch(r.bookId) }
  return getBook(uid, r.bookId)
}

export async function removeRead(uid: string, readId: string): Promise<BookView> {
  const r = await ownedRead(uid, readId)
  await db.delete(bookReads).where(eq(bookReads.id, readId))
  await touch(r.bookId)
  return getBook(uid, r.bookId)
}

// ── Books ─────────────────────────────────────────────────────────────────────

export type NewBook = {
  /** Picked from a catalogue: its details, and its cover fetched from there. */
  candidate?: Candidate
  /** Typed in, or changed from the candidate's. */
  title?: string; subtitle?: string; authors?: string[]; year?: number | null; isbn?: string | null; pages?: number | null
  publisher?: string; series?: string; seriesNo?: number | null; description?: string; orgId?: string | null
  /** The first read, if any: a book can be added with none. */
  read?: ReadInput | null
}

function bookFields(b: Record<string, unknown>): Partial<BookRow> {
  const set: Partial<BookRow> = {}
  if (b.title !== undefined) { const t = clean(b.title, 300); if (!t) throw new AppError('A book needs a title'); set.title = t }
  if (b.subtitle !== undefined) set.subtitle = clean(b.subtitle, 300)
  if (Array.isArray(b.authors)) set.authors = b.authors.map((a) => clean(a, 120)).filter(Boolean).slice(0, 12)
  if (b.year !== undefined) set.year = b.year === null ? null : intOr(b.year, -3000, 2200)
  if (b.isbn !== undefined) set.isbn = b.isbn === null ? null : clean(b.isbn, 20).replace(/[^0-9X]/gi, '') || null
  if (b.pages !== undefined) set.pages = b.pages === null ? null : intOr(b.pages, 1, 100000)
  if (b.publisher !== undefined) set.publisher = clean(b.publisher, 200)
  if (b.series !== undefined) set.series = clean(b.series, 200)
  if (b.seriesNo !== undefined) set.seriesNo = b.seriesNo === null ? null : typeof b.seriesNo === 'number' && Number.isFinite(b.seriesNo) ? b.seriesNo : null
  if (typeof b.description === 'string') set.description = b.description.trim().slice(0, 8000)
  if (b.orgId !== undefined) set.orgId = b.orgId === null ? null : clean(b.orgId, 80) || null
  return set
}

export type AddResult = { book: BookView; existed: boolean }

/**
 * Adds a book, fetching its cover (and, from Open Library, its description).
 * A book already here by the same ISBN or catalogue id gets the read instead:
 * no second copy.
 */
export async function addBook(uid: string, input: NewBook): Promise<AddResult> {
  // The candidate comes from the browser: only a known catalogue's, with a string id.
  const c = input.candidate && ['openlibrary', 'nb', 'google'].includes(input.candidate.source) && typeof input.candidate.ref === 'string'
    ? { ...input.candidate, ref: input.candidate.ref.slice(0, 200), coverUrl: typeof input.candidate.coverUrl === 'string' ? input.candidate.coverUrl : null,
        authors: Array.isArray(input.candidate.authors) ? input.candidate.authors : [], subjects: Array.isArray(input.candidate.subjects) ? input.candidate.subjects.map((x) => String(x).slice(0, 80)).slice(0, 12) : [],
        language: typeof input.candidate.language === 'string' ? input.candidate.language.slice(0, 20) : '' }
    : undefined
  const fromCandidate: Record<string, unknown> = c ? {
    title: c.title, subtitle: c.subtitle, authors: c.authors, year: c.year, isbn: c.isbn, pages: c.pages,
    publisher: c.publisher, series: c.series, description: c.description,
  } : {}
  const given = Object.fromEntries(Object.entries(input).filter(([k, v]) => k !== 'candidate' && k !== 'read' && v !== undefined))
  const set = bookFields({ ...fromCandidate, ...given })
  if (!set.title) throw new AppError('A book needs a title')

  const same = [
    set.isbn ? eq(books.isbn, set.isbn) : null,
    c?.ref ? and(eq(books.source, c.source), eq(books.sourceRef, c.ref)) : null,
  ].filter((x) => x !== null)
  for (const cond of same) {
    const [dup] = await db.select({ id: books.id }).from(books).where(and(eq(books.ownerUid, uid), cond))
    if (dup) {
      if (input.read) await addRead(uid, dup.id, input.read as Record<string, unknown>)
      return { book: await getBook(uid, dup.id), existed: true }
    }
  }

  const [cover, description] = await Promise.all([
    c?.coverUrl ? fetchCover(c.coverUrl).catch(() => null) : Promise.resolve(null),
    c?.source === 'openlibrary' && !set.description ? openLibraryDescription(c.ref) : Promise.resolve(''),
  ])
  const id = nanoid()
  await db.insert(books).values({
    ...set, id, ownerUid: uid, title: set.title,
    description: set.description || description,
    language: c?.language ?? '', subjects: c?.subjects ?? [],
    source: c?.source ?? 'manual', sourceRef: c?.ref ?? null,
    cover: cover?.bytes ?? null, coverType: cover?.type ?? null, coverFrom: cover ? c!.coverUrl : null,
  })
  if (input.read) await addRead(uid, id, input.read as Record<string, unknown>)
  return { book: await getBook(uid, id), existed: false }
}

export async function updateBook(uid: string, id: string, b: Record<string, unknown>): Promise<BookView> {
  await owned(uid, id)
  const set = bookFields(b)
  if (Object.keys(set).length) await db.update(books).set({ ...set, updatedAt: new Date() }).where(eq(books.id, id))
  return getBook(uid, id)
}

/** A new cover: an uploaded picture, a catalogue's cover by its URL, or none (null). */
export async function setCover(uid: string, id: string, c: { bytes: Buffer; type: string } | { url: string } | null): Promise<BookView> {
  await owned(uid, id)
  let cover: { bytes: Buffer; type: string } | null = null
  let from: string | null = null
  if (c && 'url' in c) {
    cover = await fetchCover(c.url)
    if (!cover) throw new AppError('That catalogue has no picture for it after all')
    from = c.url
  } else if (c) {
    if (!COVER_TYPES.includes(c.type)) throw new AppError('A cover is a JPEG, PNG, WebP or GIF picture')
    if (c.bytes.length > MAX_COVER) throw new AppError('That picture is over 5 MB')
    cover = c
    from = 'upload'
  }
  await db.update(books).set({ cover: cover?.bytes ?? null, coverType: cover?.type ?? null, coverFrom: from, updatedAt: new Date() }).where(eq(books.id, id))
  return getBook(uid, id)
}

/** The cover's bytes. Its URL carries the version, so it can be kept a long time. */
export async function coverResponse(uid: string, id: string): Promise<Response> {
  const [r] = await db.select({ cover: books.cover, type: books.coverType }).from(books).where(and(eq(books.id, id), eq(books.ownerUid, uid)))
  if (!r?.cover) throw new AppError('That book has no cover', 404)
  return new Response(new Uint8Array(r.cover), {
    headers: {
      'Content-Type': r.type ?? 'image/jpeg',
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

export async function removeBook(uid: string, id: string): Promise<{ ok: true }> {
  await owned(uid, id)
  await db.delete(bookReads).where(eq(bookReads.bookId, id))
  await db.delete(books).where(eq(books.id, id))
  return { ok: true }
}

/** Which of these ISBNs and catalogue ids are already here: for the import, to mark what would be a second copy. */
export async function known(uid: string, isbns: string[]): Promise<Record<string, string>> {
  const list = isbns.filter(Boolean).slice(0, 1000)
  if (!list.length) return {}
  const rows = await db.select({ id: books.id, isbn: books.isbn }).from(books).where(and(eq(books.ownerUid, uid), inArray(books.isbn, list)))
  return Object.fromEntries(rows.map((r) => [r.isbn!, r.id]))
}

/** The book with a cover you changed last (its cover, details or a read), for the dashboard: its cover's URL and title. */
export async function lastTouched(uid: string): Promise<{ id: string; title: string; image: string } | null> {
  const [b] = await db.select({ id: books.id, title: books.title, updatedAt: books.updatedAt }).from(books)
    .where(and(eq(books.ownerUid, uid), sql`${books.cover} is not null`)).orderBy(desc(books.updatedAt)).limit(1)
  return b ? { id: b.id, title: b.title, image: `/api/books/books/${b.id}/cover?v=${b.updatedAt.getTime()}` } : null
}
