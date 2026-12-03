'use client'
/** What the Listening screens share: the API, uploading, labels. Buttons and the modal are Books'. */
import type { Candidate, Kind } from '../lookup'
import type { PlaylistView, TrackView } from '../store'

export { btn, field, Modal, msg, primary } from '../../books/ui/bits'

export async function api<T = { ok: true }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const res = await fetch(`/api/listen/${path}`, {
    method,
    headers: body && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? body : body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`)
  return data as T
}

export const KIND_LABEL: Record<Kind, string> = {
  file: 'File', url: 'Web audio', youtube: 'YouTube', spotify: 'Spotify', soundcloud: 'SoundCloud', embed: 'Player', deezer: 'Preview',
}
export const KIND_STYLE: Record<Kind, string> = {
  file: 'bg-gray-100 text-gray-700', url: 'bg-sky-50 text-sky-800', youtube: 'bg-red-50 text-red-700', spotify: 'bg-emerald-50 text-emerald-800',
  soundcloud: 'bg-orange-50 text-orange-800', embed: 'bg-violet-50 text-violet-800', deezer: 'bg-amber-50 text-amber-800',
}

/** The tag a song found by name carries until you have heard it. */
export const TO_LISTEN = 'to listen'

/** Where to look for the whole song, by name. */
export const findOn = (c: { artist: string; title: string }) => {
  const q = [c.artist, c.title].filter(Boolean).join(' ')
  return {
    youtube: `https://www.youtube.com/results?${new URLSearchParams({ search_query: q })}`,
    spotify: `https://open.spotify.com/search/${encodeURIComponent(q)}`,
  }
}

/** A catalogue hit as something the player can play now, before it is kept. */
export const previewItem = (c: Candidate) => ({
  id: `tmp:${c.kind}:${c.ref}`, title: c.title, artist: c.artist, album: c.album, kind: c.kind, ref: c.ref,
  sourceUrl: c.sourceUrl, art: c.artUrl, duration: c.duration,
})

export const dur = (s: number | null) => {
  if (!s) return ''
  const m = Math.floor(s / 60)
  return s >= 3600 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

// ── Uploading ────────────────────────────────────────────────────────────────

export const AUDIO_ACCEPT = 'audio/*,.mp3,.m4a,.m4b,.aac,.flac,.ogg,.oga,.opus,.wav,.weba,.aif,.aiff'
export const isAudio = (f: File) => f.type.startsWith('audio/') || /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|weba|aiff?)$/i.test(f.name)

type Tags = { title: string; artist: string; album: string; trackNo: number | null; year: number | null; duration: number | null; picture: Blob | null }

/** "03 - Artist - Song.mp3" → names, for a file without tags. */
function fromName(name: string): Pick<Tags, 'title' | 'artist' | 'trackNo'> {
  let base = name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ').trim()
  let trackNo: number | null = null
  const n = /^(\d{1,3})[\s.\-_)]+(.+)$/.exec(base)
  if (n) { trackNo = Number(n[1]); base = n[2] }
  const parts = base.split(/\s+[-–—]\s+/)
  return parts.length >= 2 ? { artist: parts[0], title: parts.slice(1).join(' - '), trackNo } : { title: base, artist: '', trackNo }
}

export async function readTags(file: File): Promise<Tags> {
  const named = fromName(file.name)
  try {
    const mm = await import('music-metadata')
    const { common, format } = await mm.parseBlob(file)
    const pic = common.picture?.[0]
    return {
      title: common.title?.trim() || named.title,
      artist: (common.artist ?? common.albumArtist ?? '').trim() || named.artist,
      album: common.album?.trim() ?? '',
      trackNo: common.trackNumber ?? named.trackNo,
      year: common.year ?? null,
      duration: format.duration && Number.isFinite(format.duration) ? format.duration : null,
      picture: pic ? new Blob([new Uint8Array(pic.data)], { type: pic.format.includes('/') ? pic.format : `image/${pic.format}` }) : null,
    }
  } catch {
    return { ...named, album: '', year: null, duration: null, picture: null }
  }
}

/** One file up: its tags read here, its bytes sent in parts, its cover after. */
export async function uploadFile(file: File, onProgress: (fraction: number) => void, playlistId?: string): Promise<TrackView> {
  const tags = await readTags(file)
  const { key, uploadId, partSize } = await api<{ key: string; uploadId: string; partSize: number }>('uploads', 'POST', { name: file.name, type: file.type, size: file.size })
  const parts: { n: number; etag: string }[] = []
  try {
    const count = Math.max(1, Math.ceil(file.size / partSize))
    for (let n = 1; n <= count; n++) {
      const chunk = file.slice((n - 1) * partSize, Math.min(file.size, n * partSize))
      const q = new URLSearchParams({ key, uploadId, n: String(n) })
      let res: Response | null = null
      for (let attempt = 0; attempt < 3; attempt++) {
        res = await fetch(`/api/listen/uploads/parts?${q}`, { method: 'PUT', body: chunk, headers: { 'Content-Type': 'application/octet-stream' } }).catch(() => null)
        if (res?.ok) break
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
      }
      const data = await res?.json().catch(() => ({}))
      if (!res?.ok) throw new Error((data as { error?: string })?.error ?? 'An upload part failed')
      parts.push({ n, etag: (data as { etag: string }).etag })
      onProgress(n / count)
    }
    const { picture, ...fields } = tags
    let track = await api<TrackView>('tracks/file', 'POST', { key, uploadId, parts, name: file.name, type: file.type, size: file.size, playlistId, ...fields })
    if (picture && picture.size < 8 * 1024 * 1024) {
      const fd = new FormData()
      fd.append('file', picture, 'cover')
      track = await api<TrackView>(`tracks/${track.id}/art`, 'PUT', fd).catch(() => track)
    }
    return track
  } catch (e) {
    await fetch(`/api/listen/uploads?${new URLSearchParams({ key, uploadId })}`, { method: 'DELETE' }).catch(() => undefined)
    throw e
  }
}

export type { Candidate, Kind, PlaylistView, TrackView }
