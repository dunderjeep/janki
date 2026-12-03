/**
 * Listening's HTTP API. A host mounts it at /api/listen/[...path]:
 *
 *   export { GET, POST, PUT, PATCH, DELETE } from 'reading/listen-api'
 *
 * A file goes up in parts: POST uploads → { key, uploadId, partSize };
 * PUT uploads/parts?key&uploadId&n with the part's bytes as the body → { etag };
 * POST tracks/file with the parts and the tags the browser read → the track.
 */
import { createApi, AppError, type Route } from '@janki/app-kit/api'
import { readingHost } from '../host'
import { abortUpload, beginUpload, uploadPart } from './files'
import {
  addFile, addLink, deezerPreview, relink, search, searchList, addToPlaylist, artResponse, audioResponse, createPlaylist, getTrack, listPlaylists, listTracks, lookup,
  lastTouched, orderPlaylist, played, removeFromPlaylist, removePlaylist, removeTracks, renamePlaylist, setArt, setDuration, updateTrack,
} from './store'

export { lastTouched }

export async function listenPageData(uid: string) {
  const [tracks, playlists] = await Promise.all([listTracks(uid), listPlaylists(uid)])
  return { tracks, playlists, canUpload: !!readingHost().bucket }
}

const ids = (v: unknown) => (Array.isArray(v) ? v.map(String) : [])

const routes: Route[] = [
  ['GET', 'library', async ({ uid }) => listenPageData(uid)],
  ['GET', 'tracks/:id', async ({ uid, p }) => getTrack(uid, p.id)],
  ['POST', 'tracks/link', async ({ uid, body }) => addLink(uid, await body())],
  ['POST', 'tracks/file', async ({ uid, body }) => addFile(uid, await body())],
  ['PATCH', 'tracks/:id', async ({ uid, p, body }) => updateTrack(uid, p.id, await body())],
  ['DELETE', 'tracks/:id', async ({ uid, p }) => removeTracks(uid, [p.id])],
  ['POST', 'tracks/remove', async ({ uid, body }) => removeTracks(uid, ids((await body()).ids))],
  ['POST', 'tracks/:id/played', async ({ uid, p }) => played(uid, p.id)],
  ['POST', 'tracks/:id/duration', async ({ uid, p, body }) => setDuration(uid, p.id, (await body()).duration)],
  ['GET', 'tracks/:id/audio', async ({ uid, p, req }) => audioResponse(uid, p.id, req.headers.get('range'))],
  ['GET', 'tracks/:id/art', async ({ uid, p }) => artResponse(uid, p.id)],
  // A picture as multipart form data (file), or JSON: { url }, or { none: true }.
  ['PUT', 'tracks/:id/art', async ({ uid, p, req, body }) => {
    if ((req.headers.get('content-type') ?? '').startsWith('multipart/form-data')) {
      const file = (await req.formData().catch(() => null))?.get('file')
      if (!file || typeof file === 'string') throw new AppError('Choose a picture')
      return setArt(uid, p.id, { bytes: Buffer.from(await file.arrayBuffer()), type: file.type })
    }
    const b = await body()
    if (b.none === true) return setArt(uid, p.id, null)
    if (typeof b.url !== 'string') throw new AppError('Give a picture')
    return setArt(uid, p.id, { url: b.url })
  }],
  // ?q= a link.
  ['GET', 'lookup', async ({ q }) => lookup(q.get('q') ?? '')],
  // ?q= an artist, a song, or both: catalogue hits with 30-second previews.
  ['GET', 'search', async ({ q }) => ({ results: await search(q.get('q') ?? '') })],
  // body: { text }: a song or artist per line, each looked up.
  ['POST', 'search/list', async ({ body }) => { const b = await body(); return { lines: await searchList(typeof b.text === 'string' ? b.text : '') } }],
  // A Deezer track's preview, fresh: its links expire.
  ['GET', 'deezer/:id/preview', async ({ p }) => Response.redirect(await deezerPreview(p.id), 302)],
  // body: { link }: play this track from that link instead, keeping its names.
  ['POST', 'tracks/:id/relink', async ({ uid, p, body }) => relink(uid, p.id, (await body()).link)],

  ['POST', 'uploads', async ({ uid, body }) => {
    const b = await body()
    return beginUpload(uid, String(b.name ?? ''), String(b.type ?? ''), Number(b.size))
  }],
  ['PUT', 'uploads/parts', async ({ uid, q, req }) => {
    const bytes = Buffer.from(await req.arrayBuffer())
    return uploadPart(uid, q.get('key') ?? '', q.get('uploadId') ?? '', Number(q.get('n')), bytes)
  }],
  ['DELETE', 'uploads', async ({ uid, q }) => {
    await abortUpload(uid, q.get('key') ?? '', q.get('uploadId') ?? '')
    return { ok: true }
  }],

  ['GET', 'playlists', async ({ uid }) => ({ playlists: await listPlaylists(uid) })],
  ['POST', 'playlists', async ({ uid, body }) => { const b = await body(); return createPlaylist(uid, b.name, b.trackIds) }],
  ['PATCH', 'playlists/:id', async ({ uid, p, body }) => renamePlaylist(uid, p.id, (await body()).name)],
  ['DELETE', 'playlists/:id', async ({ uid, p }) => removePlaylist(uid, p.id)],
  ['POST', 'playlists/:id/tracks', async ({ uid, p, body }) => addToPlaylist(uid, p.id, ids((await body()).trackIds))],
  ['DELETE', 'playlists/:id/items/:item', async ({ uid, p }) => removeFromPlaylist(uid, p.id, p.item)],
  ['PUT', 'playlists/:id/order', async ({ uid, p, body }) => orderPlaylist(uid, p.id, (await body()).itemIds)],
]

export const { GET, POST, PUT, PATCH, DELETE } = createApi('listen', readingHost, routes)
