/**
 * A pasted link, made into something to play. No keys anywhere:
 *
 *   YouTube (and YouTube Music)  video or playlist; oEmbed for its name and picture
 *   Spotify                      track, album, playlist, episode, show, artist; oEmbed and the page's description
 *   SoundCloud                   a track or a set; oEmbed
 *   An audio file or stream      by its ending (.mp3, .m4a, .flac, .ogg, .opus, .wav, .aac, .m3u8)
 *   Any other page               its og:audio, else the player it offers to other sites
 *                                (og:video / twitter:player): Bandcamp, Mixcloud, Vimeo, an Apple Music page…
 *
 * A page with nothing playable is refused; the screen can still keep the
 * address as a stream when the browser can play it (some radio streams have
 * no ending and no page).
 */
import { AppError } from '@janki/app-kit/api'
import { readingHost } from '../host'

export type Kind = 'file' | 'url' | 'youtube' | 'spotify' | 'soundcloud' | 'embed' | 'deezer'
export const KINDS: Kind[] = ['file', 'url', 'youtube', 'spotify', 'soundcloud', 'embed', 'deezer']

/** One thing a link could be, to add as a track. */
export type Candidate = {
  kind: Exclude<Kind, 'file'>
  ref: string
  title: string
  artist: string
  album: string
  sourceUrl: string
  artUrl: string | null
  duration: number | null
  /** Shown beside it: "A Spotify album: it plays as one track, its own list inside." */
  note?: string
  /** A catalogue hit's 30-second preview, rather than the whole song. */
  preview?: boolean
}

const UA = { 'User-Agent': 'janki-listen/0.1 (personal music player)' }
const TIMEOUT = 12000
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

async function getJson(url: string): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const res = await fetch(url, { headers: { ...UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) })
  if (!res.ok) return null
  return res.json().catch(() => null)
}

const decode = (s: string) => s
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))

/** A page's <meta property|name="…" content="…">, either attribute order. */
function metaOf(html: string) {
  return (name: string) => {
    const n = name.replace(/[:.]/g, '\\$&')
    const a = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*content=["']([^"']*)`, 'i').exec(html)?.[1]
    const b = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${n}["']`, 'i').exec(html)?.[1]
    return decode(a ?? b ?? '').trim()
  }
}

/** "Artist - Song (Official Video)" → { artist, title }. */
export function splitTitle(raw: string, fallbackArtist = ''): { title: string; artist: string } {
  const clean = raw
    .replace(/\s*[([][^)\]]*\b(official|video|audio|visuali[sz]er|lyrics?|hd|hq|4k|remaster(ed)?)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+/g, ' ').trim()
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(clean)
  if (m) return { artist: m[1].trim(), title: m[2].trim() }
  return { title: clean, artist: fallbackArtist.replace(/\s*-\s*Topic$/i, '').trim() }
}

// ── YouTube ──────────────────────────────────────────────────────────────────

function youtubeRef(u: URL): string | null {
  const host = u.hostname.replace(/^(www|m|music)\./, '')
  const id = host === 'youtu.be' ? u.pathname.slice(1).split('/')[0]
    : host === 'youtube.com' || host === 'youtube-nocookie.com'
      ? u.searchParams.get('v') ?? /^\/(?:shorts|embed|live|v)\/([\w-]{6,})/.exec(u.pathname)?.[1] ?? null
      : null
  if (id && /^[\w-]{6,}$/.test(id)) return id
  const list = (host === 'youtube.com') ? u.searchParams.get('list') : null
  return list && /^[\w-]{10,}$/.test(list) ? `list:${list}` : null
}

async function youtube(u: URL, ref: string): Promise<Candidate> {
  const isList = ref.startsWith('list:')
  const canonical = isList ? `https://www.youtube.com/playlist?list=${ref.slice(5)}` : `https://www.youtube.com/watch?v=${ref}`
  const o = await getJson(`https://www.youtube.com/oembed?${new URLSearchParams({ url: canonical, format: 'json' })}`).catch(() => null)
  const { title, artist } = splitTitle(str(o?.title) || (isList ? 'YouTube playlist' : 'YouTube video'), str(o?.author_name))
  return {
    kind: 'youtube', ref, title, artist, album: '', sourceUrl: u.href, duration: null,
    artUrl: str(o?.thumbnail_url) || (isList ? null : `https://i.ytimg.com/vi/${ref}/hqdefault.jpg`),
    ...(isList ? { note: 'A YouTube playlist: it plays as one track, with its own list inside the player.' } : {}),
  }
}

// ── Spotify ──────────────────────────────────────────────────────────────────

const SPOTIFY_TYPES = ['track', 'album', 'playlist', 'episode', 'show', 'artist']

function spotifyUri(raw: string, u: URL | null): string | null {
  const m = /^spotify:(track|album|playlist|episode|show|artist):([A-Za-z0-9]{10,})$/.exec(raw.trim())
  if (m) return `spotify:${m[1]}:${m[2]}`
  if (!u || u.hostname !== 'open.spotify.com') return null
  const parts = u.pathname.split('/').filter(Boolean).filter((p) => !/^intl-/.test(p) && p !== 'embed')
  return parts.length >= 2 && SPOTIFY_TYPES.includes(parts[0]) && /^[A-Za-z0-9]{10,}$/.test(parts[1]) ? `spotify:${parts[0]}:${parts[1]}` : null
}

async function spotify(uri: string): Promise<Candidate> {
  const [, type, id] = uri.split(':')
  const page = `https://open.spotify.com/${type}/${id}`
  const o = await getJson(`https://open.spotify.com/oembed?${new URLSearchParams({ url: page })}`).catch(() => null)
  let artist = ''
  let album = ''
  let duration: number | null = null
  // The page's description names the artist: "Listen to X on Spotify. Song · Artist · 2019."
  const html = await readingHost().fetchPage?.(page).then((p) => p.html).catch(() => null)
  if (html) {
    const meta = metaOf(html)
    const desc = meta('og:description')
    const bits = desc.replace(/^Listen to .*? on Spotify\.\s*/i, '').split('·').map((s) => s.trim()).filter(Boolean)
    if (type === 'track' && bits.length >= 2) artist = bits[1]
    if (type === 'album' && bits.length >= 1) artist = bits[0]
    artist = meta('music:musician_description') || artist
    album = type === 'album' ? str(o?.title) : ''
    const secs = Number(meta('music:duration'))
    if (Number.isFinite(secs) && secs > 0) duration = secs
  }
  const whole = type !== 'track' && type !== 'episode'
  return {
    kind: 'spotify', ref: uri, title: str(o?.title) || `Spotify ${type}`, artist, album, sourceUrl: page, artUrl: str(o?.thumbnail_url) || null, duration,
    note: whole
      ? `A Spotify ${type}: it plays as one track, with its own list inside the player. Full length when you are signed in to Spotify in this browser, else 30-second previews.`
      : 'Full length when you are signed in to Spotify in this browser, else a 30-second preview.',
  }
}

// ── SoundCloud ───────────────────────────────────────────────────────────────

async function soundcloud(u: URL): Promise<Candidate> {
  const o = await getJson(`https://soundcloud.com/oembed?${new URLSearchParams({ url: u.href, format: 'json' })}`).catch(() => null)
  if (!o) throw new AppError('SoundCloud does not know that link (is it private?)')
  // "Song by Artist"
  const t = str(o.title)
  const author = str(o.author_name)
  const title = author && t.endsWith(` by ${author}`) ? t.slice(0, -(author.length + 4)) : t
  return { kind: 'soundcloud', ref: u.href, title: title || 'SoundCloud track', artist: author, album: '', sourceUrl: u.href, artUrl: str(o.thumbnail_url) || null, duration: null }
}

// ── Anything else ────────────────────────────────────────────────────────────

const AUDIO_ENDING = /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|weba|webm|m3u8)$/i

function fromFileName(u: URL): { title: string; artist: string } {
  const name = decodeURIComponent(u.pathname.split('/').pop() ?? '').replace(AUDIO_ENDING, '').replace(/[_]+/g, ' ').trim()
  return splitTitle(name || u.hostname)
}

/** A player another site may put in a frame: only https, and not janki's own pages. */
const framable = (s: string, base: string) => {
  try {
    const x = new URL(s, base)
    return x.protocol === 'https:' && !/\.(mp4|mov|m4v|webm)$/i.test(x.pathname) ? x.href : null
  } catch { return null }
}

async function anyPage(u: URL): Promise<Candidate> {
  const fetchPage = readingHost().fetchPage
  if (!fetchPage) throw new AppError('This janki cannot read other sites; paste a YouTube, Spotify or SoundCloud link, or a link straight to an audio file')
  const page = await fetchPage(u.href).catch((e) => { throw new AppError(e instanceof Error ? `Could not read that page: ${e.message}` : 'Could not read that page') })
  const meta = metaOf(page.html)
  const headline = meta('og:title') || decode(/<title[^>]*>([^<]*)<\/title>/i.exec(page.html)?.[1] ?? '').trim()
  const site = meta('og:site_name')
  const image = meta('og:image') || meta('twitter:image')
  const artUrl = image ? (() => { try { return new URL(image, page.url).href } catch { return null } })() : null
  const named = splitTitle(headline.replace(new RegExp(`\\s*[|–—-]\\s*${site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), '') || u.hostname)
  // Bandcamp: "Song, by Artist"
  const bc = /^(.+), by (.+)$/.exec(headline)
  const title = bc ? bc[1] : named.title
  const artist = bc ? bc[2] : named.artist || (meta('og:type') === 'music.song' ? site : '')

  const audio = meta('og:audio:secure_url') || meta('og:audio:url') || meta('og:audio')
  const audioAt = audio ? framable(audio, page.url) : null
  if (audioAt && AUDIO_ENDING.test(new URL(audioAt).pathname)) {
    return { kind: 'url', ref: audioAt, title, artist, album: '', sourceUrl: u.href, artUrl, duration: null }
  }
  const player = meta('og:video:secure_url') || meta('og:video:url') || meta('og:video') || meta('twitter:player')
  const playerAt = player ? framable(player, page.url) : null
  if (playerAt) {
    return {
      kind: 'embed', ref: playerAt, title, artist, album: '', sourceUrl: u.href, artUrl, duration: null,
      note: `Plays in ${site || u.hostname}'s own player. Janki cannot see when it ends: press Next when you are done.`,
    }
  }
  throw new AppError(`Found nothing to play on ${u.hostname}. If the address is a stream or an audio file, keep it as one.`)
}

/** Players made to be put in other sites' pages: used as they are, without reading them. */
const EMBED_PLAYERS: [RegExp, string][] = [
  [/^(\w+\.)?bandcamp\.com$/, 'Bandcamp'], [/^embed\.music\.apple\.com$/, 'Apple Music'], [/^player\.vimeo\.com$/, 'Vimeo'],
  [/^(www\.)?mixcloud\.com$/, 'Mixcloud'], [/^widget\.deezer\.com$/, 'Deezer'], [/^embed\.tidal\.com$/, 'TIDAL'],
]

function embedPlayer(u: URL): Candidate | null {
  const site = EMBED_PLAYERS.find(([re]) => re.test(u.hostname))?.[1]
  const isPlayer = /EmbeddedPlayer|\/widget\/|^embed\.|^player\./i.test(`${u.pathname} ${u.hostname}`)
  if (!site || !isPlayer || u.protocol !== 'https:') return null
  // Bandcamp's player names the album or track in its address only as a number: the name is for you to give.
  return {
    kind: 'embed', ref: u.href, title: `${site} player`, artist: '', album: '', sourceUrl: u.href, artUrl: null, duration: null,
    note: `Plays in ${site}'s own player. Give it a name; janki cannot see when it ends: press Next when you are done.`,
  }
}

/** What a pasted link is, ready to add. An <iframe> embed code is taken for its src. */
export async function lookup(raw: string): Promise<Candidate> {
  let s = raw.trim()
  const frame = /<iframe[^>]+src=["']([^"']+)["']/i.exec(s)
  if (frame) s = decode(frame[1])
  if (!s) throw new AppError('Paste a link')
  const sp = spotifyUri(s, null)
  if (sp) return spotify(sp)
  let u: URL
  try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`) } catch { throw new AppError('That is not a link') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new AppError('Only web links')
  const yt = youtubeRef(u)
  if (yt) return youtube(u, yt)
  const spu = spotifyUri(s, u)
  if (spu) return spotify(spu)
  if (/(^|\.)soundcloud\.com$/.test(u.hostname) && u.hostname !== 'w.soundcloud.com') return soundcloud(u)
  if (u.hostname === 'on.soundcloud.com') return soundcloud(u)
  const player = embedPlayer(u)
  if (player) return player
  if (AUDIO_ENDING.test(u.pathname)) {
    return { kind: 'url', ref: u.href, ...fromFileName(u), album: '', sourceUrl: u.href, artUrl: null, duration: null }
  }
  return anyPage(u)
}

/** The address kept as a stream or audio file as it is, when the page lookup found nothing. */
export function asStream(raw: string): Candidate {
  let u: URL
  try { u = new URL(raw.trim()) } catch { throw new AppError('That is not a link') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new AppError('Only web links')
  return { kind: 'url', ref: u.href, ...fromFileName(u), album: '', sourceUrl: u.href, artUrl: null, duration: null }
}

// ── Cover art ────────────────────────────────────────────────────────────────

/** The services' picture hosts, fetched directly; any other picture goes through the host's public-only fetcher. */
const ART_HOSTS = [/^i\.ytimg\.com$/, /^img\.youtube\.com$/, /^i\.scdn\.co$/, /^[\w-]+\.spotifycdn\.com$/, /^mosaic\.scdn\.co$/, /^i\d?\.sndcdn\.com$/, /^f\d\.bcbits\.com$/]
const okHost = (u: string) => { try { const x = new URL(u); return x.protocol === 'https:' && ART_HOSTS.some((re) => re.test(x.hostname)) } catch { return false } }

export const MAX_ART = 8 * 1024 * 1024
export const ART_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

export async function fetchArt(url: string): Promise<{ bytes: Buffer; type: string } | null> {
  if (!okHost(url)) {
    const viaHost = readingHost().fetchImage
    if (!viaHost) return null
    const img = await viaHost(url).catch(() => null)
    return img && ART_TYPES.includes(img.type) && img.bytes.length >= 500 && img.bytes.length <= MAX_ART ? img : null
  }
  let at = url
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(at, { headers: UA, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT) }).catch(() => null)
    if (!res) return null
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location')
      if (!next) return null
      at = new URL(next, at).toString()
      if (!okHost(at)) return null
      continue
    }
    if (!res.ok) return null
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim()
    if (!ART_TYPES.includes(type)) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    return bytes.length >= 500 && bytes.length <= MAX_ART ? { bytes, type } : null
  }
  return null
}

// ── Finding a song by name ───────────────────────────────────────────────────
//
// Deezer and the iTunes Store, both keyless, both with 30-second previews:
// Deezer knows Norwegian music well, iTunes fills in. A Deezer hit is kept as
// its track id (kind 'deezer'): its preview links are signed and expire, so a
// fresh one is fetched each time it plays. An iTunes preview link does not
// expire and is kept as an audio address.

type DeezerTrack = { id: number; title: string; duration: number; link: string; preview: string; artist: { name: string }; album: { title: string; cover_xl?: string; cover_big?: string } }

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9æøå]+/g, ' ').trim()

async function deezer(q: string, limit: number): Promise<Candidate[]> {
  const r = await getJson(`https://api.deezer.com/search?${new URLSearchParams({ q, limit: String(limit) })}`).catch(() => null)
  const data: DeezerTrack[] = Array.isArray(r?.data) ? r.data : []
  return data.filter((t) => t.preview).map((t) => ({
    kind: 'deezer', ref: String(t.id), title: t.title, artist: t.artist?.name ?? '', album: t.album?.title ?? '',
    sourceUrl: t.link, artUrl: t.album?.cover_xl ?? t.album?.cover_big ?? null, duration: t.duration || null, preview: true,
  }))
}

async function itunes(q: string, limit: number): Promise<Candidate[]> {
  const r = await getJson(`https://itunes.apple.com/search?${new URLSearchParams({ term: q, entity: 'song', limit: String(limit), country: 'NO' })}`).catch(() => null)
  const data: { trackName?: string; artistName?: string; collectionName?: string; previewUrl?: string; trackViewUrl?: string; artworkUrl100?: string; trackTimeMillis?: number }[] = Array.isArray(r?.results) ? r.results : []
  return data.filter((t) => t.previewUrl && t.trackName).map((t) => ({
    kind: 'url', ref: t.previewUrl!, title: t.trackName!, artist: t.artistName ?? '', album: t.collectionName ?? '',
    sourceUrl: t.trackViewUrl ?? t.previewUrl!, artUrl: t.artworkUrl100?.replace(/100x100bb/, '600x600bb') ?? null,
    duration: t.trackTimeMillis ? t.trackTimeMillis / 1000 : null, preview: true,
  }))
}

/** Songs matching words: an artist, a song, or "Artist - Song". Deezer's first, then iTunes' it lacks. */
export async function search(raw: string, limit = 12): Promise<Candidate[]> {
  const q = raw.replace(/\s+[-–—]\s+/, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!q) throw new AppError('Type an artist or a song')
  const [dz, it] = await Promise.all([deezer(q, limit), itunes(q, Math.min(limit, 8))])
  const seen = new Set(dz.map((c) => `${fold(c.artist)}|${fold(c.title)}`))
  return [...dz, ...it.filter((c) => !seen.has(`${fold(c.artist)}|${fold(c.title)}`))].slice(0, limit + 4)
}

/** A fresh preview address for a Deezer track. */
export async function deezerPreview(id: string): Promise<string> {
  if (!/^\d{1,15}$/.test(id)) throw new AppError('Bad Deezer id')
  const t = await getJson(`https://api.deezer.com/track/${id}`).catch(() => null)
  const url = str(t?.preview)
  if (!url.startsWith('https://')) throw new AppError('Deezer has no preview of that song any more', 404)
  return url
}

/**
 * A list of songs or artists to look up, one per line ("Artist - Song",
 * "Song by Artist", or just a name): the best match for each and a few others.
 */
export async function searchList(text: string): Promise<{ line: string; matches: Candidate[] }[]> {
  const lines = [...new Set(text.split(/\r?\n/).map((l) => l.replace(/^\s*([-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean))].slice(0, 80)
  if (!lines.length) throw new AppError('Paste a song or an artist on each line')
  const out: { line: string; matches: Candidate[] }[] = []
  // Deezer allows 50 calls in 5 seconds: three at a time stays well under.
  for (let i = 0; i < lines.length; i += 3) {
    const batch = lines.slice(i, i + 3)
    out.push(...await Promise.all(batch.map(async (line) => {
      const by = /^(.+?)\s+by\s+(.+)$/i.exec(line)
      const found = await search(by ? `${by[2]} ${by[1]}` : line, 5).catch(() => [])
      // The catalogues always answer something: keep what shares a word with the line.
      const words = fold(line).split(' ').filter((w) => w.length >= 3 && w !== 'the' && w !== 'and')
      const near = (c: Candidate) => { const hay = fold(`${c.artist} ${c.title}`); return !words.length || words.some((w) => hay.includes(w)) }
      // "Song by Artist" or "Artist - Song": that artist's songs first.
      const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(line)
      const who = fold(by?.[2] ?? dash?.[1] ?? '')
      const song = fold(by?.[1] ?? dash?.[2] ?? '')
      // The named artist, then the named song; Deezer's own order after that.
      const score = (c: Candidate) => (who && fold(c.artist).includes(who) ? 2 : 0) + (song && fold(c.title).startsWith(song) ? 2 : song && fold(c.title).includes(song) ? 1 : 0)
      return { line, matches: found.filter(near).map((c, i) => ({ c, i, k: score(c) })).sort((a, b) => b.k - a.k || a.i - b.i).map((x) => x.c) }
    })))
  }
  return out
}
