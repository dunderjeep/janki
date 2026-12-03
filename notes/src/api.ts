/**
 * Notes' HTTP API. A host mounts it at /api/notes/[...path]:
 *
 *   export { GET, POST, PUT, PATCH, DELETE } from 'notes/api'
 *
 * Every call runs as the host's current DID.
 */
import { AppError, createApi, type Route } from '@janki/app-kit/api'
import { notesHost } from './host'
import { agenda, deleteNote, exportOrg, findNodes, getNote, graph, listNotes, nodeById, putNote, searchNotes } from './lib/store'
import { nextTid } from './lib/tid'
import { fileMeta, newFile, placeOf, readFile, rkeyAt, saveFile } from './lib/files'

const today = () => new Date().toISOString().slice(0, 10)
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const limit = (v: string | null, max: number, fallback: number) => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback
}

const routes: Route[] = [
  // Find by name as you type; empty q lists recent notes.
  ['GET', 'find', async ({ uid, q }) => ({ hits: await findNodes(uid, q.get('q') ?? '', limit(q.get('limit'), 100, 30)) })],
  // Full-text search across every heading.
  ['GET', 'search', async ({ uid, q }) => ({ hits: await searchNotes(uid, q.get('q') ?? '', limit(q.get('limit'), 200, 50)) })],
  ['GET', 'notes', async ({ uid }) => ({ notes: await listNotes(uid) })],
  ['POST', 'notes', async ({ uid, body }) => putNote(uid, nextTid(), { createdAt: new Date().toISOString(), ...(await body()) })],
  ['GET', 'notes/:rkey', async ({ uid, p }) => getNote(uid, p.rkey)],
  ['PUT', 'notes/:rkey', async ({ uid, p, body }) => {
    const value = await body()
    return putNote(uid, p.rkey, { ...value, updatedAt: new Date().toISOString() })
  }],
  ['DELETE', 'notes/:rkey', async ({ uid, p }) => deleteNote(uid, p.rkey)],
  // The note as an .org file, for export.
  ['GET', 'notes/:rkey/org', async ({ uid, p }) => {
    const { path, text } = await exportOrg(uid, p.rkey)
    const name = path.split('/').pop() ?? 'note.org'
    return new Response(text, {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename="${name.replace(/[^\w.-]/g, '_')}"` },
    })
  }],
  // A linkable heading or note by its org ID, with backlinks.
  ['GET', 'nodes/:id', async ({ uid, p }) => nodeById(uid, p.id)],
  // A note as a whole file of org text, for an editor (the Org app).
  ['GET', 'files/:rkey', async ({ uid, p }) => readFile(uid, p.rkey)],
  // { text, expectedSha, force? }. 409 with the note as it is now, if it changed since expectedSha.
  ['PUT', 'files/:rkey', async ({ uid, p, body }) => {
    const { text, expectedSha, force } = await body()
    if (typeof text !== 'string') throw new AppError('text is required')
    if (text.length > 2_000_000) throw new AppError('That note is too long to save', 413)
    const r = await saveFile(uid, p.rkey, text, typeof expectedSha === 'string' ? expectedSha : null, force === true)
    return r.ok ? r : Response.json({ error: 'This note changed elsewhere since you opened it', ...r }, { status: 409 })
  }],
  // { title, folder? }: a new note with an ID, at a path made from its title.
  ['POST', 'files', async ({ uid, body }) => {
    const { title, folder } = await body()
    return newFile(uid, typeof title === 'string' ? title : '', typeof folder === 'string' ? folder : '')
  }],
  // Its outline, links out and backlinks.
  ['GET', 'files/:rkey/meta', async ({ uid, p }) => fileMeta(uid, p.rkey)],
  // Where a link lands: ?id=<org id> or ?path=<note path>.
  ['GET', 'place', async ({ uid, q }) => {
    const id = q.get('id')
    const path = q.get('path')
    if (id) return placeOf(uid, id)
    if (path) return { rkey: await rkeyAt(uid, path), idx: 0 }
    throw new AppError('id or path is required')
  }],
  ['GET', 'graph', async ({ uid }) => graph(uid)],
  // ?from=YYYY-MM-DD&days=7 (defaults: today, 7 days)
  ['GET', 'agenda', async ({ uid, q }) => {
    const from = q.get('from') ?? today()
    const days = limit(q.get('days'), 366, 7)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new AppError('from must be YYYY-MM-DD')
    const to = addDays(from, days - 1)
    return { from, to, entries: await agenda(uid, from, to) }
  }],
]

export const { GET, POST, PUT, PATCH, DELETE } = createApi('notes', notesHost, routes)
