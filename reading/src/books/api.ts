/**
 * Books' HTTP API. A host mounts it at /api/books/[...path]:
 *
 *   export { GET, POST, PUT, PATCH, DELETE } from 'reading/books-api'
 */
import { createApi, AppError, type Route } from '@janki/app-kit/api'
import { readingHost } from '../host'
import { lookup, type Candidate } from './lookup'
import { parseList } from './parse'
import { addBook, addRead, coverResponse, getBook, known, lastTouched, listBooks, removeBook, removeRead, setCover, updateBook, updateRead, type NewBook } from './store'

export { lastTouched }

/** Everything the Books page starts with. */
export async function booksPageData(uid: string) {
  return { books: await listBooks(uid), canParse: !!readingHost().complete }
}

const routes: Route[] = [
  ['GET', 'books', async ({ uid }) => ({ books: await listBooks(uid) })],
  // body: { candidate?, title?, authors?, …, read?: { status, format, finishedOn, precision, rating, notes } }
  ['POST', 'books', async ({ uid, body }) => addBook(uid, (await body()) as NewBook)],
  ['GET', 'books/:id', async ({ uid, p }) => getBook(uid, p.id)],
  ['PATCH', 'books/:id', async ({ uid, p, body }) => updateBook(uid, p.id, await body())],
  ['DELETE', 'books/:id', async ({ uid, p }) => removeBook(uid, p.id)],
  ['GET', 'books/:id/cover', async ({ uid, p }) => coverResponse(uid, p.id)],
  // A picture as multipart form data (file), or JSON: { url } of a catalogue's cover, or { none: true }.
  ['PUT', 'books/:id/cover', async ({ uid, p, req, body }) => {
    if ((req.headers.get('content-type') ?? '').startsWith('multipart/form-data')) {
      const file = (await req.formData().catch(() => null))?.get('file')
      if (!file || typeof file === 'string') throw new AppError('Choose a picture')
      return setCover(uid, p.id, { bytes: Buffer.from(await file.arrayBuffer()), type: file.type })
    }
    const b = await body()
    if (b.none === true) return setCover(uid, p.id, null)
    if (typeof b.url !== 'string') throw new AppError('Give a picture or a cover to use')
    return setCover(uid, p.id, { url: b.url })
  }],
  ['POST', 'books/:id/reads', async ({ uid, p, body }) => addRead(uid, p.id, await body())],
  ['PATCH', 'reads/:id', async ({ uid, p, body }) => updateRead(uid, p.id, await body())],
  ['DELETE', 'reads/:id', async ({ uid, p }) => removeRead(uid, p.id)],
  // Searching the catalogues: ?q= a title, an author, both, or an ISBN.
  ['GET', 'lookup', async ({ q }) => lookup(q.get('q') ?? '')],
  // A hand-written list read into entries. body: { text, byLine?: true for a book per line, without the model }
  ['POST', 'import/parse', async ({ body }) => {
    const b = await body()
    return parseList(typeof b.text === 'string' ? b.text : '', { byLine: b.byLine === true })
  }],
  // Which of these ISBNs are already here. body: { isbns }
  ['POST', 'import/known', async ({ uid, body }) => {
    const b = await body()
    return { known: await known(uid, Array.isArray(b.isbns) ? b.isbns.map(String) : []) }
  }],
]

export type { Candidate }
export const { GET, POST, PUT, PATCH, DELETE } = createApi('books', readingHost, routes)
