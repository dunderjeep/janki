/**
 * Finding a movie or series, and fetching its poster. No keys needed:
 *
 *   IMDb       the search box's own suggestion API: any film, series or
 *              special, with its poster, year and two main names
 *   TVmaze     series: what it is about, genres, seasons, when it ended
 *   Wikipedia  films: what it is about, found through Wikidata by IMDb id
 *
 * Search with words, an IMDb id (tt0102800), or a link: an IMDb, Letterboxd,
 * Wikipedia, TVmaze, TMDB or YouTube page, a review, anything with a title in
 * it. A link is kept with the title, so the trailer or review stays one click away.
 *
 * A poster is fetched once, when the title is added, and kept in the database.
 */
import { AppError } from '@janki/app-kit/api'
import { readingHost } from '../host'

export type Kind = 'movie' | 'series' | 'mini' | 'special' | 'short' | 'video'
export const KINDS: Kind[] = ['movie', 'series', 'mini', 'special', 'short', 'video']
export type WatchSource = 'imdb' | 'tvmaze' | 'wikipedia' | 'youtube' | 'link'

export type Candidate = {
  source: WatchSource
  /** Its id there: tt0102800, a TVmaze show id, a Wikipedia page title, a YouTube video id, a URL. */
  ref: string
  imdbId: string | null
  title: string
  kind: Kind
  year: number | null
  endYear: number | null
  people: string[]
  runtime: number | null
  seasons: number | null
  genres: string[]
  description: string
  posterUrl: string | null
  /** The link it was found from, kept with the title. */
  link: string | null
  /** How well it matches what was searched. */
  match?: number
}

const UA = { 'User-Agent': 'janki-watch/0.1 (personal watch log)' }
const TIMEOUT = 12000

async function getJson(url: string): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { ...UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) })
      if (res.status === 404) return null
      if (res.ok) return await res.json()
      if (attempt > 0 || (res.status !== 429 && res.status < 500)) throw new Error(`${new URL(url).host} answered ${res.status}`)
    } catch (e) {
      if (attempt > 0 || !(e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError' || /fetch failed/.test(e.message)))) throw e
    }
    await new Promise((r) => setTimeout(r, 800))
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const yearOf = (v: unknown) => { const m = /\b(1[89]\d{2}|20\d{2})\b/.exec(String(v ?? '')); return m ? Number(m[1]) : null }
const stripHtml = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim()

export const IMDB_ID = /\b(tt\d{6,10})\b/
const blank = (c: Partial<Candidate> & Pick<Candidate, 'source' | 'ref' | 'title'>): Candidate => ({
  imdbId: null, kind: 'movie', year: null, endYear: null, people: [], runtime: null, seasons: null, genres: [],
  description: '', posterUrl: null, link: null, ...c,
})

// ── IMDb ──────────────────────────────────────────────────────────────────────

const IMDB_KIND: Record<string, Kind | undefined> = {
  movie: 'movie', tvMovie: 'movie', tvSeries: 'series', tvMiniSeries: 'mini', tvSpecial: 'special', short: 'short', tvShort: 'short', video: 'video',
}

/** A smaller poster than the original, which can be 10 MB: 600 wide. */
const sized = (url: string) => url.replace(/\._V1_.*\.(jpg|png)$/i, '._V1_SX600.$1')

async function imdbSuggest(q: string): Promise<Candidate[]> {
  const key = q.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!key) return []
  const data = await getJson(`https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(key)}.json?includeVideos=0`)
  return (data?.d ?? []).flatMap((d: Record<string, any>): Candidate[] => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const kind = IMDB_KIND[str(d.qid)]
    if (!kind || !/^tt\d+$/.test(str(d.id))) return []
    const years = /(\d{4})\s*[–-]\s*(\d{4})?/.exec(str(d.yr))
    return [blank({
      source: 'imdb', ref: d.id, imdbId: d.id, title: str(d.l), kind,
      year: typeof d.y === 'number' ? d.y : yearOf(d.yr), endYear: years?.[2] ? Number(years[2]) : null,
      people: str(d.s).split(',').map((s) => s.trim()).filter(Boolean),
      posterUrl: str(d.i?.imageUrl) ? sized(str(d.i.imageUrl)) : null,
    })]
  })
}

/** One title by its IMDb id. The suggestion API knows every id, but for some leaves out the year and poster: searching its name finds them. */
async function imdbById(id: string): Promise<Candidate | null> {
  const [hit] = (await imdbSuggest(id)).filter((c) => c.imdbId === id)
  if (hit && hit.posterUrl && hit.year) return hit
  const byName = hit ? (await imdbSuggest(hit.title).catch(() => [])).find((c) => c.imdbId === id) : null
  return byName ?? hit ?? null
}

// ── TVmaze ────────────────────────────────────────────────────────────────────

function tvmazeCandidate(s: Record<string, any>): Candidate { // eslint-disable-line @typescript-eslint/no-explicit-any
  const seasons = Array.isArray(s._embedded?.seasons) ? s._embedded.seasons.length : null
  return blank({
    source: 'tvmaze', ref: String(s.id), imdbId: str(s.externals?.imdb) || null, title: str(s.name), kind: 'series',
    year: yearOf(s.premiered), endYear: s.status === 'Ended' ? yearOf(s.ended) : null,
    runtime: typeof s.averageRuntime === 'number' ? s.averageRuntime : typeof s.runtime === 'number' ? s.runtime : null,
    seasons, genres: Array.isArray(s.genres) ? s.genres.map(String) : [],
    description: stripHtml(str(s.summary)).slice(0, 4000),
    people: [str(s.network?.name) || str(s.webChannel?.name)].filter(Boolean),
    posterUrl: str(s.image?.original) || str(s.image?.medium) || null,
  })
}

async function tvmazeSearch(q: string): Promise<Candidate[]> {
  const data = await getJson(`https://api.tvmaze.com/search/shows?${new URLSearchParams({ q })}`)
  return (Array.isArray(data) ? data : []).slice(0, 5).map((r: { show: Record<string, unknown> }) => tvmazeCandidate(r.show)).filter((c) => c.title)
}

async function tvmazeShow(id: string): Promise<Candidate | null> {
  if (!/^\d+$/.test(id)) return null
  const s = await getJson(`https://api.tvmaze.com/shows/${id}?embed=seasons`)
  return s ? tvmazeCandidate(s) : null
}

/** A series' TVmaze details by its IMDb id: what it is about, genres, seasons. */
async function tvmazeByImdb(imdbId: string): Promise<Candidate | null> {
  const s = await getJson(`https://api.tvmaze.com/lookup/shows?imdb=${imdbId}`)
  return s?.id ? tvmazeShow(String(s.id)) : null
}

// ── Wikipedia, through Wikidata ──────────────────────────────────────────────

async function wikiSummary(page: string): Promise<{ title: string; extract: string; image: string | null; qid: string | null } | null> {
  const s = await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(page.replace(/ /g, '_'))}`)
  if (!s || s.type === 'disambiguation') return null
  return { title: str(s.title), extract: str(s.extract), image: str(s.originalimage?.source) || str(s.thumbnail?.source) || null, qid: str(s.wikibase_item) || null }
}

/** A Wikidata item's English Wikipedia page, IMDb id and running time. */
async function wikidataItem(qid: string): Promise<{ page: string | null; imdbId: string | null; runtime: number | null }> {
  const data = await getJson(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetentities', ids: qid, props: 'sitelinks|claims', sitefilter: 'enwiki', format: 'json' })}`)
  const e = data?.entities?.[qid] ?? {}
  const claim = (p: string) => e.claims?.[p]?.[0]?.mainsnak?.datavalue?.value
  const amount = Number(String(claim('P2047')?.amount ?? '').replace('+', ''))
  return { page: str(e.sitelinks?.enwiki?.title) || null, imdbId: typeof claim('P345') === 'string' ? claim('P345') : null, runtime: Number.isFinite(amount) && amount > 0 ? Math.round(amount) : null }
}

/**
 * Each IMDb id's English Wikipedia page and running time, in one Wikidata
 * query (its SPARQL endpoint: one request for many ids, where the search API
 * would take two each and soon refuse).
 */
export async function wikipediaPages(imdbIds: string[]): Promise<Map<string, { page: string | null; runtime: number | null }>> {
  const ids = [...new Set(imdbIds.filter((x) => /^tt\d{6,10}$/.test(x)))].slice(0, 200)
  const out = new Map<string, { page: string | null; runtime: number | null }>()
  if (!ids.length) return out
  const query = `SELECT ?imdb ?article ?runtime WHERE { VALUES ?imdb { ${ids.map((i) => `"${i}"`).join(' ')} } ?item wdt:P345 ?imdb.
    OPTIONAL { ?item wdt:P2047 ?runtime } OPTIONAL { ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/> } }`
  const data = await getJson(`https://query.wikidata.org/sparql?${new URLSearchParams({ query, format: 'json' })}`)
  for (const b of data?.results?.bindings ?? []) {
    const id = str(b.imdb?.value)
    const had = out.get(id)
    const page = str(b.article?.value).replace(/^https:\/\/en\.wikipedia\.org\/wiki\//, '') || null
    const minutes = Number(b.runtime?.value)
    out.set(id, { page: had?.page ?? (page ? decodeURIComponent(page) : null), runtime: had?.runtime ?? (Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null) })
  }
  return out
}

/** What a film is about and how long it runs, from Wikipedia, by its IMDb id. Empty when Wikipedia has no page for it. */
export async function wikipediaByImdb(imdbId: string): Promise<{ description: string; runtime: number | null }> {
  try {
    const item = (await wikipediaPages([imdbId])).get(imdbId)
    const sum = item?.page ? await wikiSummary(item.page) : null
    return { description: sum?.extract.slice(0, 4000) ?? '', runtime: item?.runtime ?? null }
  } catch { return { description: '', runtime: null } }
}

/** The details a title gets when it is added: a series' from TVmaze, a film's from Wikipedia. */
export async function enrich(c: Candidate): Promise<Partial<Candidate>> {
  if (!c.imdbId) return {}
  if (c.kind === 'series' || c.kind === 'mini') {
    if (c.source === 'tvmaze') return {}
    const t = await tvmazeByImdb(c.imdbId).catch(() => null)
    return t ? { description: t.description, genres: t.genres, seasons: t.seasons, runtime: t.runtime, endYear: c.endYear ?? t.endYear, posterUrl: c.posterUrl ?? t.posterUrl } : {}
  }
  if (c.description) return {}
  return wikipediaByImdb(c.imdbId)
}

// ── Links ─────────────────────────────────────────────────────────────────────

const youtubeId = (u: URL) => {
  if (/(^|\.)youtu\.be$/.test(u.hostname)) return u.pathname.slice(1).split('/')[0] || null
  if (/(^|\.)youtube\.com$/.test(u.hostname)) return u.searchParams.get('v') ?? /^\/(?:shorts|embed|live)\/([\w-]{6,})/.exec(u.pathname)?.[1] ?? null
  return null
}

/** "Mojave | Official Trailer (HD) | Netflix" → "Mojave"; "‘They Wait in the Dark’ Review: ..." → "They Wait in the Dark". */
export function titleFromHeadline(s: string): string {
  const quoted = /[‘“'"]([^‘’“”'"]{2,80})[’”'"]\s*(review|:|,|—|–|-)/i.exec(s)
  if (quoted) return quoted[1].trim()
  return s
    .replace(/\s*[|–—-]\s*(official|full|watch|trailer|teaser|clip|imdb|letterboxd|rotten tomatoes|wikipedia|youtube|netflix|prime video|hulu|mubi|criterion).*$/i, '')
    .replace(/\s*[|·]\s*[^|·]+$/, '')
    .replace(/\((official|full|hd|4k|trailer)[^)]*\)/gi, '')
    .replace(/\b(official )?(trailer|teaser)( #?\d)?\b.*$/i, '')
    .replace(/\s+review\b.*$/i, '')
    .replace(/\s+/g, ' ').trim()
}

const slugWords = (s: string) => decodeURIComponent(s).replace(/^\d+-/, '').replace(/-\d{4}$/, (y) => ` ${y.slice(1)}`).replace(/[-_]+/g, ' ').trim()

export type LinkResult = { candidates: Candidate[]; title: string }

/** What a link is about: the title it names, looked up, and the link itself kept on each. */
async function fromLink(raw: string): Promise<LinkResult> {
  let u: URL
  try { u = new URL(raw) } catch { throw new AppError('That is not a web address') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new AppError('Only http and https links')
  const link = u.href
  const host = u.hostname.replace(/^(www|m|en)\./, '')
  const withLink = (cs: Candidate[]) => cs.map((c) => ({ ...c, link }))
  const byWords = async (words: string, extra: Candidate[] = []) => ({ title: words, candidates: withLink([...extra, ...(await search(words)).candidates]) })

  const tt = IMDB_ID.exec(u.pathname)?.[1]
  if (/(^|\.)imdb\.com$/.test(u.hostname) && tt) {
    const c = await imdbById(tt)
    return { title: c?.title ?? tt, candidates: c ? withLink([c]) : [] }
  }
  if (host === 'tvmaze.com') {
    const c = await tvmazeShow(/^\/shows\/(\d+)/.exec(u.pathname)?.[1] ?? '')
    return { title: c?.title ?? '', candidates: c ? withLink([c]) : [] }
  }
  if (/\.wikipedia\.org$/.test(u.hostname) && u.pathname.startsWith('/wiki/')) {
    const sum = await wikiSummary(decodeURIComponent(u.pathname.slice(6)))
    if (!sum) return byWords(slugWords(u.pathname.slice(6)))
    const item = sum.qid ? await wikidataItem(sum.qid).catch(() => null) : null
    const imdb = item?.imdbId ? await imdbById(item.imdbId).catch(() => null) : null
    const wiki = blank({ source: 'wikipedia', ref: sum.title, imdbId: item?.imdbId ?? null, title: sum.title.replace(/\s*\((\d{4} )?(film|TV series|miniseries)\)$/i, ''), description: sum.extract, posterUrl: sum.image, runtime: item?.runtime ?? null })
    if (imdb) return { title: imdb.title, candidates: withLink([{ ...imdb, description: sum.extract, runtime: item?.runtime ?? null }]) }
    return byWords(wiki.title, [wiki])
  }
  if (host === 'letterboxd.com' && /^\/film\//.test(u.pathname)) {
    const page = await readingHost().fetchPage?.(link).catch(() => null)
    const id = page ? IMDB_ID.exec(/imdb\.com\/title\/tt\d+/.exec(page.html)?.[0] ?? '')?.[1] : null
    const c = id ? await imdbById(id).catch(() => null) : null
    if (c) return { title: c.title, candidates: withLink([c]) }
    return byWords(slugWords(u.pathname.split('/')[2] ?? ''))
  }
  if (host === 'themoviedb.org') {
    const m = /^\/(movie|tv)\/([^/]+)/.exec(u.pathname)
    if (m) return byWords(slugWords(m[2]))
  }
  const vid = youtubeId(u)
  if (vid) {
    const o = await getJson(`https://www.youtube.com/oembed?${new URLSearchParams({ url: `https://www.youtube.com/watch?v=${vid}`, format: 'json' })}`).catch(() => null)
    const name = str(o?.title)
    const video = blank({ source: 'youtube', ref: vid, title: name || 'YouTube video', kind: 'video', people: [str(o?.author_name)].filter(Boolean), posterUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` })
    // The film or show the video is of (a trailer, or the whole film), and the video itself to keep as it is.
    if (!name) return { title: video.title, candidates: withLink([video]) }
    const r = await byWords(titleFromHeadline(name))
    return { title: r.title, candidates: [...r.candidates, { ...video, link }] }
  }

  // Any other page: its own title, or an IMDb link inside it.
  const page = await readingHost().fetchPage?.(link).catch(() => null)
  if (!page) return byWords(slugWords(u.pathname.split('/').filter(Boolean).pop() ?? host))
  const inside = IMDB_ID.exec(/imdb\.com\/title\/tt\d+/.exec(page.html)?.[0] ?? '')?.[1]
  const meta = (name: string) => new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']+)`, 'i').exec(page.html)?.[1] ?? ''
  const headline = stripHtml(meta('og:title') || /<title[^>]*>([^<]*)<\/title>/i.exec(page.html)?.[1] || '')
  const image = meta('og:image')
  const asLink = blank({ source: 'link', ref: link, title: titleFromHeadline(headline) || host, kind: 'movie', description: stripHtml(meta('og:description')).slice(0, 1000), posterUrl: image ? new URL(image, page.url).href : null })
  if (inside) {
    const c = await imdbById(inside).catch(() => null)
    if (c) return { title: c.title, candidates: withLink([c, asLink]) }
  }
  return byWords(asLink.title, [asLink])
}

// ── Searching ─────────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1)

function score(c: Candidate, q: string): number {
  const want = words(q)
  if (!want.length) return 0
  const have = new Set(words(`${c.title} ${c.people.join(' ')} ${c.year ?? ''}`))
  const hit = want.filter((w) => have.has(w) || [...have].some((h) => h.startsWith(w) && w.length >= 4)).length
  // IMDb's videos are mostly making-ofs and featurettes: below the films they are about.
  return hit / want.length + (c.posterUrl ? 0.1 : 0) - (c.kind === 'video' && c.source === 'imdb' ? 0.3 : 0)
}

export type LookupResult = { candidates: Candidate[]; failed: string[]; title?: string }

async function search(q: string): Promise<LookupResult> {
  // IMDb's search box matches the start of a title, so "Hausu 1977" or "Scarpetta Nicole Kidman"
  // finds nothing: a year is taken off and used to rank, and when the whole query finds no
  // title of its words, it is asked again with words taken off the end.
  const trailing = Number(/\b(1[89]\d{2}|20\d{2})$/.exec(q)?.[1]) || null
  const titled = (cs: Candidate[], ws: string[]) => cs.some((c) => { const t = new Set(norm(c.title).split(' ')); return ws.every((w) => t.has(norm(w))) })
  // The whole query first: "Death Race 2000" is a title, and so is "1922".
  const whole = await imdbSuggest(q).catch(() => [] as Candidate[])
  const year = trailing && !titled(whole, [String(trailing)]) ? trailing : null
  const bare = year ? q.replace(/\s*\b\d{4}$/, '').trim() || q : q
  const imdbAsk = async (): Promise<Candidate[]> => {
    let words = bare.split(/\s+/)
    let found = bare === q ? whole : [...whole, ...(await imdbSuggest(bare))]
    for (let tries = 0; tries < 4 && words.length > 1 && !titled(found, words); tries++) {
      words = words.slice(0, -1)
      const more = await imdbSuggest(words.join(' ')).catch(() => [])
      found = [...found, ...more.filter((m) => !found.some((f) => f.imdbId === m.imdbId))]
    }
    return found.filter((c, i) => found.findIndex((f) => f.imdbId === c.imdbId) === i)
  }
  const asks: [string, Promise<Candidate[]>][] = [['IMDb', imdbAsk()], ['TVmaze', tvmazeSearch(bare)]]
  const settled = await Promise.allSettled(asks.map(([, p]) => p))
  const failed: string[] = []
  const [imdb, tv] = settled.map((r, i) => { if (r.status === 'fulfilled') return r.value; failed.push(asks[i][0]); return [] as Candidate[] })
  // A series both know is IMDb's (its poster and id) with TVmaze's description, genres and seasons.
  const tvBy = new Map(tv.filter((c) => c.imdbId).map((c) => [c.imdbId!, c]))
  const merged = imdb.map((c) => {
    const t = c.imdbId ? tvBy.get(c.imdbId) : undefined
    if (!t) return c
    tvBy.delete(c.imdbId!)
    return { ...c, description: t.description, genres: t.genres, seasons: t.seasons, runtime: t.runtime, posterUrl: c.posterUrl ?? t.posterUrl }
  })
  const rest = tv.filter((c) => !c.imdbId || tvBy.has(c.imdbId))
  // IMDb's own order is by popularity, which is usually right: kept, with the closer word matches lifted.
  const ranked = [...merged, ...rest].map((c, i) => ({ c, s: score(c, bare) - i * 0.02 + (year && c.year && Math.abs(c.year - year) <= 1 ? 0.3 : 0) }))
    .sort((a, b) => b.s - a.s).map(({ c, s }) => ({ ...c, match: Math.round(s * 100) / 100 }))
  return { candidates: ranked.slice(0, 12), failed }
}

/** Words, an IMDb id, or a link. */
export async function lookup(query: string): Promise<LookupResult> {
  const q = query.trim().slice(0, 2000)
  if (!q) return { candidates: [], failed: [] }
  if (/^https?:\/\//i.test(q) || /^(www\.)?[\w-]+\.[a-z]{2,}\/\S/i.test(q)) {
    const r = await fromLink(/^https?:/i.test(q) ? q : `https://${q}`)
    return { candidates: r.candidates, failed: [], title: r.title }
  }
  const tt = /^tt\d{6,10}$/.exec(q)?.[0]
  if (tt) {
    const c = await imdbById(tt)
    return { candidates: c ? [c] : [], failed: [] }
  }
  return search(q.slice(0, 200))
}

// ── Posters ───────────────────────────────────────────────────────────────────

/** The catalogues' image hosts, fetched directly; any other picture goes through the host's public-only fetcher. */
const POSTER_HOSTS = [/^m\.media-amazon\.com$/, /^static\.tvmaze\.com$/, /^upload\.wikimedia\.org$/, /^i\.ytimg\.com$/, /^img\.youtube\.com$/]
const okHost = (u: string) => { try { const x = new URL(u); return x.protocol === 'https:' && POSTER_HOSTS.some((re) => re.test(x.hostname)) } catch { return false } }

export const MAX_POSTER = 5 * 1024 * 1024
export const POSTER_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

export async function fetchPoster(url: string): Promise<{ bytes: Buffer; type: string } | null> {
  if (!okHost(url)) {
    const viaHost = readingHost().fetchImage
    if (!viaHost) throw new AppError('Posters come from IMDb, TVmaze, Wikipedia or YouTube; upload any other picture')
    const img = await viaHost(url)
    return POSTER_TYPES.includes(img.type) && img.bytes.length >= 1500 && img.bytes.length <= MAX_POSTER ? img : null
  }
  let at = url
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
    if (!POSTER_TYPES.includes(type)) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.length < 1500 || bytes.length > MAX_POSTER) return null
    return { bytes, type }
  }
  return null
}
