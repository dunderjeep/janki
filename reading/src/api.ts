/**
 * Reading's HTTP API. A host mounts it at /api/reading/[...path]:
 *
 *   export { GET, POST, PUT, PATCH, DELETE } from 'reading/api'
 */
import { createApi, AppError, type Route } from '@janki/app-kit/api'
import { readingHost } from './host'
import {
  addDocument, documentFile, fileUnderProject, folders, getDocument, kindOfFile, listDocuments, MAX_FILE, removeDocument, titleOfFile, unreadCount, updateDocument, type Shelf,
} from './lib/store'

/** Everything the Reading page starts with. */
export async function readingPageData(uid: string) {
  const [documents, unread, filed] = await Promise.all([listDocuments(uid, { shelf: 'unread' }), unreadCount(uid), folders(uid)])
  return { documents, unread, folders: filed }
}

const SHELVES: Shelf[] = ['unread', 'filed', 'finished', 'all']

const routes: Route[] = [
  ['GET', 'documents', async ({ uid, q }) => {
    const shelf = (SHELVES.includes(q.get('shelf') as Shelf) ? q.get('shelf') : 'unread') as Shelf
    const [documents, unread, filed] = await Promise.all([listDocuments(uid, { shelf, q: q.get('q') ?? undefined }), unreadCount(uid), folders(uid)])
    return { documents, unread, folders: filed }
  }],
  // Pasted in. body: { title, text, kind: 'text' | 'markdown' }
  ['POST', 'documents', async ({ uid, body }) => {
    const b = await body()
    const text = typeof b.text === 'string' ? b.text : ''
    const kind = b.kind === 'markdown' ? 'markdown' : 'text'
    const title = typeof b.title === 'string' && b.title.trim() ? b.title : titleOfFile(text.trim().split('\n')[0].slice(0, 120), kind, text)
    return { id: await addDocument(uid, { title, source: 'paste', kind, body: text }) }
  }],
  // A file, as multipart form data: file (and optionally title).
  ['POST', 'documents/upload', async ({ uid, req }) => {
    const form = await req.formData().catch(() => null)
    const file = form?.get('file')
    if (!file || typeof file === 'string') throw new AppError('Choose a file to add')
    if (file.size > MAX_FILE) throw new AppError('That file is over 40 MB')
    const kind = kindOfFile(file.name, file.type)
    if (!kind) throw new AppError('Reading opens PDF, HTML, Markdown and text files')
    const bytes = Buffer.from(await file.arrayBuffer())
    const body = kind === 'pdf' ? '' : bytes.toString('utf8')
    const given = form?.get('title')
    const title = typeof given === 'string' && given.trim() ? given : titleOfFile(file.name, kind, body)
    return { id: await addDocument(uid, { title, source: 'upload', sourceRef: file.name, kind, body, file: kind === 'pdf' ? bytes : null }) }
  }],
  ['GET', 'documents/:id', async ({ uid, p }) => getDocument(uid, p.id)],
  ['GET', 'documents/:id/file', async ({ uid, p }) => documentFile(uid, p.id)],
  // body: { title?, progress?, finished?, filedIn?: string | null }
  ['PATCH', 'documents/:id', async ({ uid, p, body }) => updateDocument(uid, p.id, await body())],
  // Filed under one of the host's projects. body: { project }
  ['POST', 'documents/:id/project', async ({ uid, p, body }) => fileUnderProject(uid, p.id, (await body()).project)],
  // The projects a document can be filed under: none when the host has no projects.
  ['GET', 'projects', async ({ uid }) => {
    const host = readingHost()
    return { projects: host.projects && host.attachToProject ? await host.projects(uid) : [] }
  }],
  ['DELETE', 'documents/:id', async ({ uid, p }) => removeDocument(uid, p.id)],
]

export const { GET, POST, PUT, PATCH, DELETE } = createApi('reading', readingHost, routes)
