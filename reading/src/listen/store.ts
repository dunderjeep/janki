/**
 * Listening, for one owner: tracks (files and links) and playlists of them.
 * The whole library is read at once and the browser sorts and filters it.
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { AppError } from '@janki/app-kit/api'
import { db } from '../host'
import { listenPlaylistItems, listenPlaylists, listenTracks, type TrackRow } from './schema'
import { asStream, ART_TYPES, deezerPreview, fetchArt, KINDS, lookup, MAX_ART, search, searchList, type Candidate, type Kind } from './lookup'
import { finishUpload, removeFile, fileResponse, ownKey, typeFor } from './files'

export type { Kind }

/** What the player needs to play a track, and to show it. */
export type TrackView = {
  id: string; title: string; artist: string; album: string; trackNo: number | null; year: number | null
  kind: Kind; ref: string; sourceUrl: string | null; fileType: string | null; fileSize: number | null; fileName: string | null
  duration: number | null; tags: string[]; plays: number; lastPlayedAt: string | null; addedAt: string
  /** Changes when the art does: put on the picture's URL so a new one is not cached as the old. */
  art: number | null
}

export type PlaylistView = { id: string; name: string; items: { id: string; trackId: string }[]; updatedAt: string }

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const intOr = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null)
const secs = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 60 * 60 * 48 ? Math.round(v * 10) / 10 : null)
const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? [...new Set(v.map((x) => clean(x, max)).filter(Boolean))].slice(0, n) : [])

const cols = {
  id: listenTracks.id, title: listenTracks.title, artist: listenTracks.artist, album: listenTracks.album, trackNo: listenTracks.trackNo,
  year: listenTracks.year, kind: listenTracks.kind, ref: listenTracks.ref, sourceUrl: listenTracks.sourceUrl, fileType: listenTracks.fileType,
  fileSize: listenTracks.fileSize, fileName: listenTracks.fileName, duration: listenTracks.duration, tags: listenTracks.tags,
  plays: listenTracks.plays, lastPlayedAt: listenTracks.lastPlayedAt, addedAt: listenTracks.addedAt, updatedAt: listenTracks.updatedAt,
  hasArt: sql<boolean>`${listenTracks.art} is not null`,
}
type Cols = Omit<TrackRow, 'art' | 'ownerUid' | 'fileKey' | 'artType' | 'artFrom'> & { hasArt: boolean }

const view = (t: Cols): TrackView => ({
  id: t.id, title: t.title, artist: t.artist, album: t.album, trackNo: t.trackNo, year: t.year, kind: t.kind as Kind, ref: t.ref,
  sourceUrl: t.sourceUrl, fileType: t.fileType, fileSize: t.fileSize, fileName: t.fileName, duration: t.duration, tags: t.tags,
  plays: t.plays, lastPlayedAt: t.lastPlayedAt?.toISOString() ?? null, addedAt: t.addedAt.toISOString(),
  art: t.hasArt ? t.updatedAt.getTime() : null,
})

async function owned(uid: string, id: string) {
  const [t] = await db.select({ id: listenTracks.id, fileKey: listenTracks.fileKey, fileType: listenTracks.fileType, fileSize: listenTracks.fileSize })
    .from(listenTracks).where(and(eq(listenTracks.id, id), eq(listenTracks.ownerUid, uid)))
  if (!t) throw new AppError('That track is not here', 404)
  return t
}

export async function getTrack(uid: string, id: string): Promise<TrackView> {
  const [t] = await db.select(cols).from(listenTracks).where(and(eq(listenTracks.id, id), eq(listenTracks.ownerUid, uid)))
  if (!t) throw new AppError('That track is not here', 404)
  return view(t)
}

export async function listTracks(uid: string): Promise<TrackView[]> {
  const rows = await db.select(cols).from(listenTracks).where(eq(listenTracks.ownerUid, uid)).orderBy(desc(listenTracks.addedAt))
  return rows.map(view)
}

export async function listPlaylists(uid: string): Promise<PlaylistView[]> {
  const [pls, items] = await Promise.all([
    db.select().from(listenPlaylists).where(eq(listenPlaylists.ownerUid, uid)).orderBy(asc(listenPlaylists.name)),
    db.select({ id: listenPlaylistItems.id, playlistId: listenPlaylistItems.playlistId, trackId: listenPlaylistItems.trackId })
      .from(listenPlaylistItems).where(eq(listenPlaylistItems.ownerUid, uid)).orderBy(asc(listenPlaylistItems.position)),
  ])
  return pls.map((p) => ({
    id: p.id, name: p.name, updatedAt: p.updatedAt.toISOString(),
    items: items.filter((i) => i.playlistId === p.id).map(({ id, trackId }) => ({ id, trackId })),
  }))
}

// ── Adding ───────────────────────────────────────────────────────────────────

type Fields = { title?: unknown; artist?: unknown; album?: unknown; trackNo?: unknown; year?: unknown; tags?: unknown; duration?: unknown }

function fields(b: Fields) {
  return {
    title: clean(b.title, 300), artist: clean(b.artist, 300), album: clean(b.album, 300),
    trackNo: intOr(b.trackNo, 0, 9999), year: intOr(b.year, 1000, 2200), tags: list(b.tags, 30, 60), duration: secs(b.duration),
  }
}

async function attachArt(uid: string, id: string, url: string | null) {
  if (!url) return
  const img = await fetchArt(url).catch(() => null)
  if (img) await db.update(listenTracks).set({ art: img.bytes, artType: img.type, artFrom: url, updatedAt: new Date() })
    .where(and(eq(listenTracks.id, id), eq(listenTracks.ownerUid, uid)))
}

/**
 * A link's track. `candidate` is what lookup gave (the person may have
 * edited the names), or { stream: url } to keep an address as it is.
 */
export async function addLink(uid: string, b: { candidate?: unknown; stream?: unknown; playlistId?: unknown } & Fields): Promise<TrackView> {
  const c: Candidate = typeof b.stream === 'string' ? asStream(b.stream)
    : b.candidate && typeof b.candidate === 'object' ? b.candidate as Candidate : await Promise.reject(new AppError('Nothing to add'))
  if (!KINDS.includes(c.kind) || (c.kind as Kind) === 'file') throw new AppError('Not a kind of link this plays')
  // The ref is what gets played or framed: only web addresses, URIs and ids.
  const ref = clean(c.ref, 2000)
  if (c.kind === 'url' || c.kind === 'embed' || c.kind === 'soundcloud') {
    let u: URL
    try { u = new URL(ref) } catch { throw new AppError('Bad address') }
    if (u.protocol !== 'https:' && !(c.kind === 'url' && u.protocol === 'http:')) throw new AppError('Only https players')
  } else if (c.kind === 'deezer' ? !/^\d{1,15}$/.test(ref) : c.kind === 'youtube' ? !/^(list:)?[\w-]{6,}$/.test(ref) : !/^spotify:(track|album|playlist|episode|show|artist):[A-Za-z0-9]+$/.test(ref)) {
    throw new AppError('Bad reference')
  }
  // The same link twice is one track: the one already here.
  const [had] = await db.select({ id: listenTracks.id }).from(listenTracks)
    .where(and(eq(listenTracks.ownerUid, uid), eq(listenTracks.kind, c.kind), eq(listenTracks.ref, ref))).limit(1)
  if (had) {
    if (typeof b.playlistId === 'string') await addToPlaylist(uid, b.playlistId, [had.id]).catch(() => undefined)
    return getTrack(uid, had.id)
  }
  const f = fields({ ...c, ...Object.fromEntries(Object.entries(b).filter(([k, v]) => k !== 'candidate' && v !== undefined)) })
  const id = nanoid(12)
  await db.insert(listenTracks).values({
    id, ownerUid: uid, ...f, title: f.title || 'Untitled', kind: c.kind, ref, sourceUrl: clean(c.sourceUrl, 2000) || null,
  })
  await attachArt(uid, id, typeof c.artUrl === 'string' ? c.artUrl : null)
  if (typeof b.playlistId === 'string') await addToPlaylist(uid, b.playlistId, [id]).catch(() => undefined)
  return getTrack(uid, id)
}

/** The track for a file just uploaded: its parts joined in the bucket, its tags and art as the browser read them. */
export async function addFile(uid: string, b: Fields & { key?: unknown; uploadId?: unknown; parts?: unknown; name?: unknown; type?: unknown; size?: unknown; playlistId?: unknown }): Promise<TrackView> {
  const key = ownKey(uid, b.key)
  if (typeof b.uploadId !== 'string' || !Array.isArray(b.parts)) throw new AppError('Bad upload')
  const parts = b.parts.map((p) => ({ n: Number((p as { n: unknown }).n), etag: String((p as { etag: unknown }).etag) }))
  await finishUpload(uid, key, b.uploadId, parts)
  const name = clean(b.name, 300)
  const f = fields(b)
  const id = nanoid(12)
  await db.insert(listenTracks).values({
    id, ownerUid: uid, ...f, title: f.title || name.replace(/\.[a-z0-9]{2,5}$/i, '') || 'Untitled', kind: 'file', ref: '',
    fileKey: key, fileType: typeFor(name, clean(b.type, 100)), fileSize: typeof b.size === 'number' ? b.size : null, fileName: name || null,
  })
  if (typeof b.playlistId === 'string') await addToPlaylist(uid, b.playlistId, [id]).catch(() => undefined)
  return getTrack(uid, id)
}

export { lookup, search, searchList, deezerPreview }

/**
 * The track played from somewhere else now, keeping its names: a preview
 * swapped for the whole song on YouTube or Spotify, or a dead link mended.
 */
export async function relink(uid: string, id: string, link: unknown): Promise<TrackView> {
  const t = await owned(uid, id)
  if (t.fileKey) throw new AppError('That track is a file of your own')
  const c = await lookup(typeof link === 'string' ? link : '')
  const ref = clean(c.ref, 2000)
  const [cur] = await db.select({ art: sql<boolean>`${listenTracks.art} is not null`, duration: listenTracks.duration }).from(listenTracks).where(eq(listenTracks.id, id))
  await db.update(listenTracks).set({ kind: c.kind, ref, sourceUrl: clean(c.sourceUrl, 2000) || null, duration: c.duration ?? cur?.duration ?? null, updatedAt: new Date() })
    .where(eq(listenTracks.id, id))
  if (!cur?.art) await attachArt(uid, id, c.artUrl)
  return getTrack(uid, id)
}

// ── Changing ─────────────────────────────────────────────────────────────────

export async function updateTrack(uid: string, id: string, b: Fields): Promise<TrackView> {
  await owned(uid, id)
  const set: Partial<typeof listenTracks.$inferInsert> = { updatedAt: new Date() }
  const f = fields(b)
  if (b.title !== undefined) { if (!f.title) throw new AppError('A track needs a title'); set.title = f.title }
  if (b.artist !== undefined) set.artist = f.artist
  if (b.album !== undefined) set.album = f.album
  if (b.trackNo !== undefined) set.trackNo = f.trackNo
  if (b.year !== undefined) set.year = f.year
  if (b.tags !== undefined) set.tags = f.tags
  if (b.duration !== undefined) set.duration = f.duration
  await db.update(listenTracks).set(set).where(eq(listenTracks.id, id))
  return getTrack(uid, id)
}

/** The player learnt how long a track is: kept without moving the art's version. */
export async function setDuration(uid: string, id: string, duration: unknown): Promise<{ ok: true }> {
  const d = secs(duration)
  if (d) await db.update(listenTracks).set({ duration: d }).where(and(eq(listenTracks.id, id), eq(listenTracks.ownerUid, uid), sql`${listenTracks.duration} is null`))
  return { ok: true }
}

export async function played(uid: string, id: string): Promise<{ ok: true }> {
  await db.update(listenTracks).set({ plays: sql`${listenTracks.plays} + 1`, lastPlayedAt: new Date() })
    .where(and(eq(listenTracks.id, id), eq(listenTracks.ownerUid, uid)))
  return { ok: true }
}

export async function removeTracks(uid: string, ids: string[]): Promise<{ ok: true }> {
  if (!ids.length) return { ok: true }
  const rows = await db.select({ id: listenTracks.id, fileKey: listenTracks.fileKey }).from(listenTracks)
    .where(and(eq(listenTracks.ownerUid, uid), inArray(listenTracks.id, ids.slice(0, 1000))))
  if (!rows.length) return { ok: true }
  await db.delete(listenTracks).where(and(eq(listenTracks.ownerUid, uid), inArray(listenTracks.id, rows.map((r) => r.id))))
  for (const r of rows) if (r.fileKey) await removeFile(r.fileKey)
  return { ok: true }
}

// ── Art and audio ────────────────────────────────────────────────────────────

export async function setArt(uid: string, id: string, art: { bytes: Buffer; type: string } | { url: string } | null): Promise<TrackView> {
  await owned(uid, id)
  if (art === null) {
    await db.update(listenTracks).set({ art: null, artType: null, artFrom: null, updatedAt: new Date() }).where(eq(listenTracks.id, id))
    return getTrack(uid, id)
  }
  let img: { bytes: Buffer; type: string } | null
  if ('url' in art) {
    img = await fetchArt(art.url)
    if (!img) throw new AppError('Could not fetch that picture')
  } else {
    img = art
    if (!ART_TYPES.includes(img.type)) throw new AppError('A JPEG, PNG, WebP or GIF')
    if (img.bytes.length > MAX_ART) throw new AppError('Pictures up to 8 MB')
  }
  await db.update(listenTracks).set({ art: img.bytes, artType: img.type, artFrom: 'url' in art ? art.url : 'upload', updatedAt: new Date() }).where(eq(listenTracks.id, id))
  return getTrack(uid, id)
}

export async function artResponse(uid: string, id: string): Promise<Response> {
  const [r] = await db.select({ art: listenTracks.art, type: listenTracks.artType }).from(listenTracks).where(and(eq(listenTracks.id, id), eq(listenTracks.ownerUid, uid)))
  if (!r?.art) throw new AppError('That track has no picture', 404)
  return new Response(new Uint8Array(r.art), {
    headers: { 'Content-Type': r.type ?? 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  })
}

export async function audioResponse(uid: string, id: string, range: string | null): Promise<Response> {
  const t = await owned(uid, id)
  if (!t.fileKey) throw new AppError('That track is a link, not a file', 404)
  return fileResponse(t.fileKey, t.fileType, t.fileSize, range)
}

// ── Playlists ────────────────────────────────────────────────────────────────

async function ownedPlaylist(uid: string, id: string) {
  const [p] = await db.select({ id: listenPlaylists.id }).from(listenPlaylists).where(and(eq(listenPlaylists.id, id), eq(listenPlaylists.ownerUid, uid)))
  if (!p) throw new AppError('That playlist is not here', 404)
}

const touch = (id: string) => db.update(listenPlaylists).set({ updatedAt: new Date() }).where(eq(listenPlaylists.id, id))

export async function createPlaylist(uid: string, name: unknown, trackIds: unknown): Promise<PlaylistView> {
  const n = clean(name, 120)
  if (!n) throw new AppError('Give the playlist a name')
  const id = nanoid(12)
  await db.insert(listenPlaylists).values({ id, ownerUid: uid, name: n })
  if (Array.isArray(trackIds) && trackIds.length) await addToPlaylist(uid, id, trackIds.map(String))
  return (await listPlaylists(uid)).find((p) => p.id === id)!
}

export async function renamePlaylist(uid: string, id: string, name: unknown): Promise<{ ok: true }> {
  await ownedPlaylist(uid, id)
  const n = clean(name, 120)
  if (!n) throw new AppError('Give the playlist a name')
  await db.update(listenPlaylists).set({ name: n, updatedAt: new Date() }).where(eq(listenPlaylists.id, id))
  return { ok: true }
}

export async function removePlaylist(uid: string, id: string): Promise<{ ok: true }> {
  await ownedPlaylist(uid, id)
  await db.delete(listenPlaylists).where(eq(listenPlaylists.id, id))
  return { ok: true }
}

/** Tracks onto the end of a playlist, in the order given. */
export async function addToPlaylist(uid: string, id: string, trackIds: string[]): Promise<{ ok: true }> {
  await ownedPlaylist(uid, id)
  const mine = new Set((await db.select({ id: listenTracks.id }).from(listenTracks)
    .where(and(eq(listenTracks.ownerUid, uid), inArray(listenTracks.id, trackIds.slice(0, 2000))))).map((r) => r.id))
  const ids = trackIds.filter((t) => mine.has(t))
  if (!ids.length) return { ok: true }
  const [{ last }] = await db.select({ last: sql<number>`coalesce(max(${listenPlaylistItems.position}), 0)` }).from(listenPlaylistItems).where(eq(listenPlaylistItems.playlistId, id))
  await db.insert(listenPlaylistItems).values(ids.map((trackId, i) => ({ id: nanoid(12), playlistId: id, trackId, ownerUid: uid, position: Number(last) + i + 1 })))
  await touch(id)
  return { ok: true }
}

export async function removeFromPlaylist(uid: string, id: string, itemId: string): Promise<{ ok: true }> {
  await ownedPlaylist(uid, id)
  await db.delete(listenPlaylistItems).where(and(eq(listenPlaylistItems.id, itemId), eq(listenPlaylistItems.playlistId, id)))
  await touch(id)
  return { ok: true }
}

/** The playlist's items in this order (every item id it has). */
export async function orderPlaylist(uid: string, id: string, itemIds: unknown): Promise<{ ok: true }> {
  await ownedPlaylist(uid, id)
  if (!Array.isArray(itemIds)) throw new AppError('Give the order')
  await db.transaction(async (tx) => {
    for (const [i, itemId] of itemIds.entries()) {
      await tx.update(listenPlaylistItems).set({ position: i + 1 }).where(and(eq(listenPlaylistItems.id, String(itemId)), eq(listenPlaylistItems.playlistId, id)))
    }
  })
  await touch(id)
  return { ok: true }
}

/** The art of the track played (else added) last, for the home tile. */
export async function lastTouched(uid: string): Promise<{ id: string; title: string; image: string } | null> {
  const [t] = await db.select({ id: listenTracks.id, title: listenTracks.title, artist: listenTracks.artist, updatedAt: listenTracks.updatedAt }).from(listenTracks)
    .where(and(eq(listenTracks.ownerUid, uid), sql`${listenTracks.art} is not null`))
    .orderBy(sql`coalesce(${listenTracks.lastPlayedAt}, ${listenTracks.addedAt}) desc`).limit(1)
  return t ? { id: t.id, title: t.artist ? `${t.artist} – ${t.title}` : t.title, image: `/api/listen/tracks/${t.id}/art?v=${t.updatedAt.getTime()}` } : null
}
