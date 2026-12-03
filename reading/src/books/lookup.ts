/**
 * Finding a book in the public catalogues, and fetching its cover.
 *
 *   Open Library    any book, no key; the most coverage for English
 *   Nasjonalbiblioteket (api.nb.no)   every Norwegian book, no key, covers too
 *   Google Books    only with GOOGLE_BOOKS_KEY set (it refuses keyless calls now)
 *
 * All are asked at once; what comes back is merged, the closest matches to
 * what was typed first. A cover is fetched once, when the book is added, and
 * kept in the database: only from these catalogues' own image hosts.
 */
import { AppError } from '@janki/app-kit/api'

export type CatalogueSource = 'openlibrary' | 'nb' | 'google'

export type Candidate = {
  source: CatalogueSource
  /** The book's id there: an Open Library work key, an NB item id, a Google volume id. */
  ref: string
  title: string
  subtitle: string
  authors: string[]
  year: number | null
  isbn: string | null
  pages: number | null
  publisher: string
  language: string
  series: string
  subjects: string[]
  description: string
  /** Where its cover is, if it has one. */
  coverUrl: string | null
  /** How well it matches what was searched: 1 is every word, a little more with a cover and ISBN. */
  match?: number
}

const UA = { 'User-Agent': 'janki-books/0.1 (personal reading log)' }
/** Open Library can take ten seconds or more to search. */
const TIMEOUT = 15000

/** JSON from a catalogue, asked twice if the first time it is too slow or busy. */
async function getJson(url: string, headers: Record<string, string> = {}): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { ...UA, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(TIMEOUT) })
      if (res.ok) return await res.json()
      if (attempt > 0 || (res.status !== 429 && res.status < 500)) throw new Error(`${new URL(url).host} answered ${res.status}`)
    } catch (e) {
      if (attempt > 0 || !(e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError' || /fetch failed/.test(e.message)))) throw e
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null)
const yearOf = (v: unknown) => { const m = /\b(1[0-9]{3}|20[0-9]{2})\b/.exec(String(v ?? '')); return m ? Number(m[1]) : null }

/** "Kabíček, Ronald" → "Ronald Kabíček"; names already in order stay. */
export function naturalName(name: string): string {
  const m = /^([^,]+),\s*([^,]+)$/.exec(name.trim())
  return m ? `${m[2].trim()} ${m[1].trim()}` : name.trim()
}

/** An ISBN-13 if there is one, else an ISBN-10. */
function pickIsbn(list: unknown): string | null {
  const all = (Array.isArray(list) ? list : []).map((s) => String(s).replace(/[^0-9X]/gi, '')).filter((s) => s.length === 13 || s.length === 10)
  return all.find((s) => s.length === 13) ?? all[0] ?? null
}

export const isIsbn = (q: string) => /^(97[89])?\d{9}[\dX]$/i.test(q.replace(/[\s-]/g, ''))

// ── Open Library ──────────────────────────────────────────────────────────────

const OL_FIELDS = 'key,title,subtitle,author_name,first_publish_year,isbn,cover_i,number_of_pages_median,publisher,subject,language'

async function openLibrary(q: string): Promise<Candidate[]> {
  const isbn = isIsbn(q) ? q.replace(/[\s-]/g, '') : null
  const params = new URLSearchParams({ fields: OL_FIELDS, limit: '8' })
  if (isbn) params.set('isbn', isbn); else params.set('q', q)
  const data = await getJson(`https://openlibrary.org/search.json?${params}`)
  return (data.docs ?? []).map((d: Record<string, unknown>): Candidate => ({
    source: 'openlibrary',
    ref: str(d.key),
    title: str(d.title),
    subtitle: str(d.subtitle),
    authors: (Array.isArray(d.author_name) ? d.author_name : []).map(String).slice(0, 6),
    year: num(d.first_publish_year),
    isbn: isbn ?? pickIsbn(d.isbn),
    pages: num(d.number_of_pages_median),
    publisher: (Array.isArray(d.publisher) ? String(d.publisher[0] ?? '') : '').trim(),
    language: Array.isArray(d.language) ? String(d.language[0] ?? '') : '',
    series: '',
    subjects: (Array.isArray(d.subject) ? d.subject : []).map(String).slice(0, 8),
    description: '',
    coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg?default=false` : isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false` : null,
  })).filter((c: Candidate) => c.title)
}

/** A work's description, which Open Library's search leaves out. */
export async function openLibraryDescription(workKey: string): Promise<string> {
  if (!/^\/works\/OL\d+W$/.test(workKey)) return ''
  try {
    const w = await getJson(`https://openlibrary.org${workKey}.json`)
    const d = typeof w.description === 'string' ? w.description : str(w.description?.value)
    return d.replace(/\r\n/g, '\n').replace(/\(\[source\]\[\d+\]\)[\s\S]*$/, '').replace(/-{5,}[\s\S]*$/, '').trim().slice(0, 4000)
  } catch { return '' }
}

// ── Nasjonalbiblioteket ──────────────────────────────────────────────────────

async function nasjonalbiblioteket(q: string): Promise<Candidate[]> {
  const isbn = isIsbn(q) ? q.replace(/[\s-]/g, '') : null
  const params = new URLSearchParams({ q: isbn ? `isbn:${isbn}` : q, size: '6', filter: 'mediatype:bøker' })
  const data = await getJson(`https://api.nb.no/catalog/v1/items?${params}`)
  return (data._embedded?.items ?? []).map((it: any): Candidate => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const m = it.metadata ?? {}
    const thumb = str(it._links?.thumbnail_large?.href)
    return {
      source: 'nb',
      ref: str(it.id),
      title: str(m.title),
      subtitle: '',
      authors: (Array.isArray(m.creators) ? m.creators : []).map((c: unknown) => naturalName(String(c))).slice(0, 6),
      year: yearOf(m.originInfo?.issued),
      isbn: pickIsbn(m.identifiers?.isbn13) ?? pickIsbn(m.identifiers?.isbn10),
      pages: num(m.pageCount),
      publisher: str(m.originInfo?.publisher),
      language: str(m.languages?.[0]?.code),
      series: str(Array.isArray(m.series) ? m.series[0] : ''),
      subjects: [...(m.subject?.topics ?? []), ...(m.subject?.genres ?? [])].map(String).slice(0, 8),
      description: '',
      // The large thumbnail is 200 tall; the same image server gives any height.
      coverUrl: thumb ? thumb.replace(/\/full\/0,\d+\//, '/full/0,600/') : null,
    }
  }).filter((c: Candidate) => c.title)
}

// ── Google Books, with a key ─────────────────────────────────────────────────

async function googleBooks(q: string, key: string): Promise<Candidate[]> {
  const query = isIsbn(q) ? `isbn:${q.replace(/[\s-]/g, '')}` : q
  const data = await getJson(`https://www.googleapis.com/books/v1/volumes?${new URLSearchParams({ q: query, maxResults: '8', key, printType: 'books' })}`)
  return (data.items ?? []).map((it: any): Candidate => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const v = it.volumeInfo ?? {}
    const img = str(v.imageLinks?.thumbnail) || str(v.imageLinks?.smallThumbnail)
    return {
      source: 'google',
      ref: str(it.id),
      title: str(v.title),
      subtitle: str(v.subtitle),
      authors: (Array.isArray(v.authors) ? v.authors : []).map(String).slice(0, 6),
      year: yearOf(v.publishedDate),
      isbn: pickIsbn((v.industryIdentifiers ?? []).map((i: { identifier?: string }) => i.identifier)),
      pages: num(v.pageCount),
      publisher: str(v.publisher),
      language: str(v.language),
      series: '',
      subjects: (Array.isArray(v.categories) ? v.categories : []).map(String),
      description: str(v.description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 4000),
      coverUrl: img ? img.replace(/^http:/, 'https:').replace(/&edge=curl/, '') : null,
    }
  }).filter((c: Candidate) => c.title)
}

// ── All of them at once ──────────────────────────────────────────────────────

const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1)

/** How much of what was typed is in its title and authors, with a little for having a cover. */
function score(c: Candidate, q: string): number {
  const want = words(q)
  if (!want.length) return 0
  const have = new Set(words(`${c.title} ${c.subtitle} ${c.authors.join(' ')} ${c.series}`))
  const hit = want.filter((w) => have.has(w) || [...have].some((h) => h.startsWith(w) && w.length >= 4)).length
  return hit / want.length + (c.coverUrl ? 0.15 : 0) + (c.isbn ? 0.05 : 0)
}

export type LookupResult = { candidates: Candidate[]; failed: string[] }

/** Searches every catalogue at once: a title, an author, both, or an ISBN. */
export async function lookup(query: string): Promise<LookupResult> {
  const q = query.trim().slice(0, 200)
  if (!q) return { candidates: [], failed: [] }
  const key = process.env.GOOGLE_BOOKS_KEY
  const asks: [string, Promise<Candidate[]>][] = [
    ['Open Library', openLibrary(q)],
    ['Nasjonalbiblioteket', nasjonalbiblioteket(q)],
    ...(key ? [['Google Books', googleBooks(q, key)] as [string, Promise<Candidate[]>]] : []),
  ]
  const settled = await Promise.allSettled(asks.map(([, p]) => p))
  const failed: string[] = []
  const all: Candidate[] = []
  settled.forEach((r, i) => { if (r.status === 'fulfilled') all.push(...r.value); else failed.push(asks[i][0]) })
  // Best first; the same ISBN twice keeps the one with a cover, then the first.
  const ranked = all.map((c, i) => ({ c, s: score(c, q), i })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => ({ ...x.c, match: Math.round(x.s * 100) / 100 }))
  const seen = new Set<string>()
  const candidates = ranked.filter((c) => {
    if (!c.isbn) return true
    if (seen.has(c.isbn)) return false
    seen.add(c.isbn)
    return true
  }).slice(0, 12)
  return { candidates, failed }
}

// ── Covers ────────────────────────────────────────────────────────────────────

/** The catalogues' image hosts: a cover is only ever fetched from these. */
const COVER_HOSTS = [/^covers\.openlibrary\.org$/, /(^|\.)archive\.org$/, /^www\.nb\.no$/, /^books\.google\.com$/, /^books\.googleusercontent\.com$/]
const okHost = (u: string) => { try { const x = new URL(u); return x.protocol === 'https:' && COVER_HOSTS.some((re) => re.test(x.hostname)) } catch { return false } }

export const MAX_COVER = 5 * 1024 * 1024
export const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

/** A cover's bytes from a catalogue, or null when it has none after all. */
export async function fetchCover(url: string): Promise<{ bytes: Buffer; type: string } | null> {
  if (!okHost(url)) throw new AppError('Covers come from Open Library, Nasjonalbiblioteket or Google Books; upload any other picture')
  let at = url
  // Redirects followed by hand, so each hop is checked against the hosts above.
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(at, { headers: UA, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT) })
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location')
      if (!next) return null
      at = new URL(next, at).toString()
      if (!okHost(at)) return null
      continue
    }
    if (!res.ok) return null
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim()
    if (!COVER_TYPES.includes(type)) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    // Open Library's "no cover" is a 1×1 GIF of a few dozen bytes; Google's is a small "image not available".
    if (bytes.length < 1500 || bytes.length > MAX_COVER) return null
    return { bytes, type }
  }
  return null
}
