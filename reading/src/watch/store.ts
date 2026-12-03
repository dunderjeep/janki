/**
 * Watching, for one owner: what each title is, and each time through it.
 *
 * A title's shelf is its latest watch's status: Want to watch, Watching,
 * Watched or Dropped. Its latest watch is the one with the latest date
 * (finished, else started, else when it was put down), so a rewatch moves
 * it back to Watching. The list is read whole and the browser sorts it.
 */
import { and, desc, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { AppError } from '@janki/app-kit/api'
import { db } from '../host'
import { watches, watchTitles, type TitleRow, type WatchRow } from './schema'
import { enrich, fetchPoster, KINDS, MAX_POSTER, POSTER_TYPES, type Candidate, type Kind } from './lookup'

export type Status = 'want' | 'watching' | 'watched' | 'dropped'
export const STATUSES: Status[] = ['want', 'watching', 'watched', 'dropped']
export type Precision = 'day' | 'month' | 'year'
export type { Kind }

export type WatchView = {
  id: string; status: Status; season: number | null; venue: string
  startedOn: string | null; finishedOn: string | null; precision: Precision
  rating: number | null; notes: string; addedAt: string
}

export type TitleSummary = {
  id: string; title: string; kind: Kind; year: number | null; endYear: number | null; people: string[]
  runtime: number | null; seasons: number | null; genres: string[]; imdbId: string | null
  source: string; link: string | null; recommendedBy: string; tags: string[]; addedAt: string
  /** Changes when the poster does: put on the poster's URL so a new one is not cached as the old. */
  poster: number | null
  latest: WatchView | null
  watches: WatchView[]
}

export type TitleView = TitleSummary & { description: string; sourceRef: string | null; orgId: string | null }

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const intOr = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null)
const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? [...new Set(v.map((x) => clean(x, max)).filter(Boolean))].slice(0, n) : [])

const watchView = (r: WatchRow): WatchView => ({
  id: r.id, status: r.status as Status, season: r.season, venue: r.venue,
  startedOn: r.startedOn, finishedOn: r.finishedOn, precision: r.finishedPrecision as Precision,
  rating: r.rating, notes: r.notes, addedAt: r.addedAt.toISOString(),
})

const whenOf = (r: WatchView) => r.finishedOn ?? r.startedOn ?? r.addedAt.slice(0, 10)
const byLatest = (a: WatchView, b: WatchView) => whenOf(b).localeCompare(whenOf(a)) || b.addedAt.localeCompare(a.addedAt)

type TitleCols = Omit<TitleRow, 'poster' | 'ownerUid'> & { hasPoster: boolean }

function summaryOf(t: TitleCols, ws: WatchView[]): TitleSummary {
  const sorted = [...ws].sort(byLatest)
  return {
    id: t.id, title: t.title, kind: t.kind as Kind, year: t.year, endYear: t.endYear, people: t.people, runtime: t.runtime,
    seasons: t.seasons, genres: t.genres, imdbId: t.imdbId, source: t.source, link: t.link, recommendedBy: t.recommendedBy,
    tags: t.tags, addedAt: t.addedAt.toISOString(), poster: t.hasPoster ? t.updatedAt.getTime() : null,
    latest: sorted[0] ?? null, watches: sorted,
  }
}

const cols = {
  id: watchTitles.id, title: watchTitles.title, kind: watchTitles.kind, year: watchTitles.year, endYear: watchTitles.endYear,
  people: watchTitles.people, runtime: watchTitles.runtime, seasons: watchTitles.seasons, genres: watchTitles.genres,
  description: watchTitles.description, imdbId: watchTitles.imdbId, source: watchTitles.source, sourceRef: watchTitles.sourceRef,
  link: watchTitles.link, recommendedBy: watchTitles.recommendedBy, tags: watchTitles.tags, posterType: watchTitles.posterType,
  posterFrom: watchTitles.posterFrom, orgId: watchTitles.orgId, addedAt: watchTitles.addedAt, updatedAt: watchTitles.updatedAt,
  hasPoster: sql<boolean>`${watchTitles.poster} is not null`,
}

export async function listTitles(uid: string): Promise<TitleSummary[]> {
  const [rows, ws] = await Promise.all([
    db.select(cols).from(watchTitles).where(eq(watchTitles.ownerUid, uid)),
    db.select().from(watches).where(eq(watches.ownerUid, uid)),
  ])
  const by = new Map<string, WatchView[]>()
  for (const w of ws) by.set(w.titleId, [...(by.get(w.titleId) ?? []), watchView(w)])
  return rows.map((t) => summaryOf(t, by.get(t.id) ?? []))
}

async function owned(uid: string, id: string): Promise<TitleCols> {
  const [t] = await db.select(cols).from(watchTitles).where(and(eq(watchTitles.id, id), eq(watchTitles.ownerUid, uid)))
  if (!t) throw new AppError('That title is no longer here', 404)
  return t
}

export async function getTitle(uid: string, id: string): Promise<TitleView> {
  const t = await owned(uid, id)
  const ws = await db.select().from(watches).where(eq(watches.titleId, id))
  return { ...summaryOf(t, ws.map(watchView)), description: t.description, sourceRef: t.sourceRef, orgId: t.orgId }
}

// ── Watches ───────────────────────────────────────────────────────────────────

const DATE = /^\d{4}-\d{2}-\d{2}$/
const dateOr = (v: unknown): string | null | undefined => {
  if (v === null || v === '') return null
  if (typeof v !== 'string') return undefined
  if (!DATE.test(v) || Number.isNaN(Date.parse(v))) throw new AppError('Dates are written 2026-10-31')
  return v
}

export type WatchInput = {
  status?: Status; season?: number | null; venue?: string; startedOn?: string | null; finishedOn?: string | null
  precision?: Precision; rating?: number | null; notes?: string
}

function watchFields(b: Record<string, unknown>): Partial<WatchRow> {
  const set: Partial<WatchRow> = {}
  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status as Status)) throw new AppError('A watch is wanted, watching, watched or dropped')
    set.status = b.status as Status
  }
  if (b.season !== undefined) set.season = b.season === null ? null : intOr(b.season, 0, 200)
  if (typeof b.venue === 'string') set.venue = clean(b.venue, 120)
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

const touch = (titleId: string) => db.update(watchTitles).set({ updatedAt: new Date() }).where(eq(watchTitles.id, titleId))
const todayIso = () => new Date().toISOString().slice(0, 10)

export async function addWatch(uid: string, titleId: string, b: Record<string, unknown>): Promise<TitleView> {
  await owned(uid, titleId)
  const set = watchFields(b)
  const status = set.status ?? 'watched'
  const today = todayIso()
  await db.insert(watches).values({
    venue: '', notes: '', ...set, id: nanoid(), titleId, ownerUid: uid, status,
    finishedOn: set.finishedOn !== undefined ? set.finishedOn : status === 'watched' ? today : null,
    startedOn: set.startedOn !== undefined ? set.startedOn : status === 'watching' ? today : null,
  })
  await touch(titleId)
  return getTitle(uid, titleId)
}

async function ownedWatch(uid: string, id: string): Promise<WatchRow> {
  const [w] = await db.select().from(watches).where(and(eq(watches.id, id), eq(watches.ownerUid, uid)))
  if (!w) throw new AppError('That watch is no longer here', 404)
  return w
}

/** Changes a watch. Marking it watched gives it today as the day, unless it has one. */
export async function updateWatch(uid: string, id: string, b: Record<string, unknown>): Promise<TitleView> {
  const w = await ownedWatch(uid, id)
  const set = watchFields(b)
  const today = todayIso()
  if (set.status === 'watched' && w.status !== 'watched' && set.finishedOn === undefined && !w.finishedOn) { set.finishedOn = today; set.finishedPrecision = 'day' }
  if (set.status === 'watching' && w.status === 'want' && set.startedOn === undefined && !w.startedOn) set.startedOn = today
  if (Object.keys(set).length) { await db.update(watches).set(set).where(eq(watches.id, id)); await touch(w.titleId) }
  return getTitle(uid, w.titleId)
}

export async function removeWatch(uid: string, id: string): Promise<TitleView> {
  const w = await ownedWatch(uid, id)
  await db.delete(watches).where(eq(watches.id, id))
  await touch(w.titleId)
  return getTitle(uid, w.titleId)
}

// ── Titles ────────────────────────────────────────────────────────────────────

export type NewTitle = {
  /** Picked from a lookup: its details, and its poster fetched from there. */
  candidate?: Candidate
  title?: string; kind?: Kind; year?: number | null; people?: string[]; description?: string
  link?: string | null; recommendedBy?: string; tags?: string[]; orgId?: string | null
  /** The first watch, if any. */
  watch?: WatchInput | null
}

const linkOr = (v: unknown): string | null => {
  if (v === null || v === '') return null
  if (typeof v !== 'string') return null
  try { const u = new URL(v.trim()); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href.slice(0, 2000) : null } catch { return null }
}

function titleFields(b: Record<string, unknown>): Partial<TitleRow> {
  const set: Partial<TitleRow> = {}
  if (b.title !== undefined) { const t = clean(b.title, 300); if (!t) throw new AppError('A title needs a name'); set.title = t }
  if (b.kind !== undefined) { if (!KINDS.includes(b.kind as Kind)) throw new AppError('A kind is movie, series, mini, special, short or video'); set.kind = b.kind as Kind }
  if (b.year !== undefined) set.year = b.year === null ? null : intOr(b.year, 1870, 2200)
  if (b.endYear !== undefined) set.endYear = b.endYear === null ? null : intOr(b.endYear, 1870, 2200)
  if (b.people !== undefined) set.people = list(b.people, 12, 120)
  if (b.runtime !== undefined) set.runtime = b.runtime === null ? null : intOr(b.runtime, 1, 2000)
  if (b.seasons !== undefined) set.seasons = b.seasons === null ? null : intOr(b.seasons, 1, 200)
  if (b.genres !== undefined) set.genres = list(b.genres, 10, 60)
  if (typeof b.description === 'string') set.description = b.description.trim().slice(0, 8000)
  if (b.imdbId !== undefined) set.imdbId = typeof b.imdbId === 'string' && /^tt\d{6,10}$/.test(b.imdbId) ? b.imdbId : null
  if (b.link !== undefined) set.link = linkOr(b.link)
  if (b.recommendedBy !== undefined) set.recommendedBy = clean(b.recommendedBy, 120)
  if (b.tags !== undefined) set.tags = list(b.tags, 12, 60)
  if (b.orgId !== undefined) set.orgId = b.orgId === null ? null : clean(b.orgId, 80) || null
  return set
}

export type AddResult = { title: TitleView; existed: boolean }

/** The candidate as sent by the browser, kept to sound values. */
function candidateOf(c: unknown): Candidate | undefined {
  if (!c || typeof c !== 'object') return undefined
  const x = c as Record<string, unknown>
  if (!['imdb', 'tvmaze', 'wikipedia', 'youtube', 'link'].includes(x.source as string) || typeof x.ref !== 'string' || typeof x.title !== 'string') return undefined
  return {
    source: x.source as Candidate['source'], ref: x.ref.slice(0, 2000), title: x.title,
    imdbId: typeof x.imdbId === 'string' && /^tt\d{6,10}$/.test(x.imdbId) ? x.imdbId : null,
    kind: KINDS.includes(x.kind as Kind) ? x.kind as Kind : 'movie',
    year: intOr(x.year, 1870, 2200), endYear: intOr(x.endYear, 1870, 2200), people: list(x.people, 12, 120),
    runtime: intOr(x.runtime, 1, 2000), seasons: intOr(x.seasons, 1, 200), genres: list(x.genres, 10, 60),
    description: typeof x.description === 'string' ? x.description.slice(0, 8000) : '',
    posterUrl: typeof x.posterUrl === 'string' ? x.posterUrl : null, link: linkOr(x.link),
  }
}

/**
 * Adds a title, fetching its poster and (a film's from Wikipedia, a series'
 * from TVmaze) what it is about. A title already here by the same IMDb id or
 * source id gets the watch instead; a second "want" on one already wanted is
 * left out, so a list with a film on it twice imports it once.
 */
export async function addTitle(uid: string, input: NewTitle): Promise<AddResult> {
  const c = candidateOf(input.candidate)
  const fromCandidate: Record<string, unknown> = c ? {
    title: c.title, kind: c.kind, year: c.year, endYear: c.endYear, people: c.people, runtime: c.runtime, seasons: c.seasons,
    genres: c.genres, description: c.description, imdbId: c.imdbId, link: c.link,
  } : {}
  const given = Object.fromEntries(Object.entries(input).filter(([k, v]) => k !== 'candidate' && k !== 'watch' && v !== undefined && v !== ''))
  const set = titleFields({ ...fromCandidate, ...given })
  if (!set.title) throw new AppError('A title needs a name')

  const same = [
    set.imdbId ? eq(watchTitles.imdbId, set.imdbId) : null,
    c ? and(eq(watchTitles.source, c.source), eq(watchTitles.sourceRef, c.ref)) : null,
    !c ? sql`lower(${watchTitles.title}) = lower(${set.title}) and ${watchTitles.source} = 'manual'` : null,
  ].filter((x) => x !== null)
  for (const cond of same) {
    const [dup] = await db.select({ id: watchTitles.id }).from(watchTitles).where(and(eq(watchTitles.ownerUid, uid), cond))
    if (!dup) continue
    const w = input.watch
    const have = await db.select({ status: watches.status }).from(watches).where(eq(watches.titleId, dup.id))
    if (w && !(w.status === 'want' && have.length)) await addWatch(uid, dup.id, w as Record<string, unknown>)
    // Tags and a recommendation given now join the ones it has.
    if (set.tags?.length || set.recommendedBy) {
      const t = await owned(uid, dup.id)
      await db.update(watchTitles).set({
        tags: [...new Set([...t.tags, ...(set.tags ?? [])])].slice(0, 12),
        recommendedBy: t.recommendedBy || set.recommendedBy || '',
        link: t.link ?? set.link ?? null,
      }).where(eq(watchTitles.id, dup.id))
    }
    return { title: await getTitle(uid, dup.id), existed: true }
  }

  const [poster, more] = await Promise.all([
    c?.posterUrl ? fetchPoster(c.posterUrl).catch(() => null) : Promise.resolve(null),
    c ? enrich(c).catch(() => ({})) : Promise.resolve({}),
  ])
  const extra = titleFields(more as Record<string, unknown>)
  // A series' poster may come from TVmaze when IMDb has none.
  const morePoster = !poster && (more as Partial<Candidate>).posterUrl ? await fetchPoster((more as Partial<Candidate>).posterUrl!).catch(() => null) : null
  const pic = poster ?? morePoster
  const id = nanoid()
  await db.insert(watchTitles).values({
    ...extra, ...Object.fromEntries(Object.entries(set).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length))),
    id, ownerUid: uid, title: set.title, kind: set.kind ?? 'movie',
    source: c?.source ?? 'manual', sourceRef: c?.ref ?? null,
    poster: pic?.bytes ?? null, posterType: pic?.type ?? null, posterFrom: pic ? (poster ? c!.posterUrl : (more as Partial<Candidate>).posterUrl ?? null) : null,
  })
  if (input.watch) await addWatch(uid, id, input.watch as Record<string, unknown>)
  return { title: await getTitle(uid, id), existed: false }
}

export async function updateTitle(uid: string, id: string, b: Record<string, unknown>): Promise<TitleView> {
  await owned(uid, id)
  const set = titleFields(b)
  if (Object.keys(set).length) await db.update(watchTitles).set({ ...set, updatedAt: new Date() }).where(eq(watchTitles.id, id))
  return getTitle(uid, id)
}

/**
 * Puts a lookup's match on a title already here: its details and poster,
 * keeping your tags, recommendation, link and watches. For one typed in, or
 * matched wrongly.
 */
export async function rematch(uid: string, id: string, raw: unknown): Promise<TitleView> {
  const t = await owned(uid, id)
  const c = candidateOf(raw)
  if (!c) throw new AppError('Pick a match')
  const [poster, more] = await Promise.all([
    c.posterUrl ? fetchPoster(c.posterUrl).catch(() => null) : Promise.resolve(null),
    enrich(c).catch(() => ({})),
  ])
  const set = titleFields({
    title: c.title, kind: c.kind, year: c.year, endYear: c.endYear, people: c.people, runtime: c.runtime, seasons: c.seasons,
    genres: c.genres, description: c.description, imdbId: c.imdbId, ...more,
  })
  await db.update(watchTitles).set({
    ...set, source: c.source, sourceRef: c.ref, link: t.link ?? c.link,
    ...(poster ? { poster: poster.bytes, posterType: poster.type, posterFrom: c.posterUrl } : {}),
    updatedAt: new Date(),
  }).where(eq(watchTitles.id, id))
  return getTitle(uid, id)
}

export async function setPoster(uid: string, id: string, p: { bytes: Buffer; type: string } | { url: string } | null): Promise<TitleView> {
  await owned(uid, id)
  let poster: { bytes: Buffer; type: string } | null = null
  let from: string | null = null
  if (p && 'url' in p) {
    poster = await fetchPoster(p.url)
    if (!poster) throw new AppError('That has no picture after all')
    from = p.url
  } else if (p) {
    if (!POSTER_TYPES.includes(p.type)) throw new AppError('A poster is a JPEG, PNG, WebP or GIF picture')
    if (p.bytes.length > MAX_POSTER) throw new AppError('That picture is over 5 MB')
    poster = p
    from = 'upload'
  }
  await db.update(watchTitles).set({ poster: poster?.bytes ?? null, posterType: poster?.type ?? null, posterFrom: from, updatedAt: new Date() }).where(eq(watchTitles.id, id))
  return getTitle(uid, id)
}

export async function posterResponse(uid: string, id: string): Promise<Response> {
  const [r] = await db.select({ poster: watchTitles.poster, type: watchTitles.posterType }).from(watchTitles).where(and(eq(watchTitles.id, id), eq(watchTitles.ownerUid, uid)))
  if (!r?.poster) throw new AppError('That title has no poster', 404)
  return new Response(new Uint8Array(r.poster), {
    headers: { 'Content-Type': r.type ?? 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  })
}

export async function removeTitle(uid: string, id: string): Promise<{ ok: true }> {
  await owned(uid, id)
  await db.delete(watches).where(eq(watches.titleId, id))
  await db.delete(watchTitles).where(eq(watchTitles.id, id))
  return { ok: true }
}

/** Which of these IMDb ids are already here, for the import. */
export async function known(uid: string, ids: string[]): Promise<Record<string, string>> {
  const want = new Set(ids.filter((x) => /^tt\d+$/.test(x)).slice(0, 2000))
  if (!want.size) return {}
  const rows = await db.select({ id: watchTitles.id, imdbId: watchTitles.imdbId }).from(watchTitles).where(eq(watchTitles.ownerUid, uid))
  return Object.fromEntries(rows.filter((r) => r.imdbId && want.has(r.imdbId)).map((r) => [r.imdbId!, r.id]))
}

/** The title with a poster changed last, for the dashboard. */
export async function lastTouched(uid: string): Promise<{ id: string; title: string; image: string } | null> {
  const [t] = await db.select({ id: watchTitles.id, title: watchTitles.title, updatedAt: watchTitles.updatedAt }).from(watchTitles)
    .where(and(eq(watchTitles.ownerUid, uid), sql`${watchTitles.poster} is not null`)).orderBy(desc(watchTitles.updatedAt)).limit(1)
  return t ? { id: t.id, title: t.title, image: `/api/watch/titles/${t.id}/poster?v=${t.updatedAt.getTime()}` } : null
}
