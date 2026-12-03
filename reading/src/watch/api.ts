/**
 * Watching's HTTP API. A host mounts it at /api/watch/[...path]:
 *
 *   export { GET, POST, PUT, PATCH, DELETE } from 'reading/watch-api'
 */
import { createApi, AppError, type Route } from '@janki/app-kit/api'
import { readingHost } from '../host'
import { lookup, type Candidate } from './lookup'
import { parseList } from './parse'
import { addTitle, addWatch, getTitle, known, lastTouched, listTitles, posterResponse, rematch, removeTitle, removeWatch, setPoster, updateTitle, updateWatch, type NewTitle } from './store'

export { lastTouched }

export async function watchPageData(uid: string) {
  return { titles: await listTitles(uid), canParse: !!readingHost().complete }
}

const routes: Route[] = [
  ['GET', 'titles', async ({ uid }) => ({ titles: await listTitles(uid) })],
  ['POST', 'titles', async ({ uid, body }) => addTitle(uid, (await body()) as NewTitle)],
  ['GET', 'titles/:id', async ({ uid, p }) => getTitle(uid, p.id)],
  ['PATCH', 'titles/:id', async ({ uid, p, body }) => updateTitle(uid, p.id, await body())],
  ['DELETE', 'titles/:id', async ({ uid, p }) => removeTitle(uid, p.id)],
  // body: { candidate }: another match's details and poster on this title.
  ['POST', 'titles/:id/rematch', async ({ uid, p, body }) => rematch(uid, p.id, (await body()).candidate)],
  ['GET', 'titles/:id/poster', async ({ uid, p }) => posterResponse(uid, p.id)],
  // A picture as multipart form data (file), or JSON: { url } of a match's poster, or { none: true }.
  ['PUT', 'titles/:id/poster', async ({ uid, p, req, body }) => {
    if ((req.headers.get('content-type') ?? '').startsWith('multipart/form-data')) {
      const file = (await req.formData().catch(() => null))?.get('file')
      if (!file || typeof file === 'string') throw new AppError('Choose a picture')
      return setPoster(uid, p.id, { bytes: Buffer.from(await file.arrayBuffer()), type: file.type })
    }
    const b = await body()
    if (b.none === true) return setPoster(uid, p.id, null)
    if (typeof b.url !== 'string') throw new AppError('Give a picture or a poster to use')
    return setPoster(uid, p.id, { url: b.url })
  }],
  ['POST', 'titles/:id/watches', async ({ uid, p, body }) => addWatch(uid, p.id, await body())],
  ['PATCH', 'watches/:id', async ({ uid, p, body }) => updateWatch(uid, p.id, await body())],
  ['DELETE', 'watches/:id', async ({ uid, p }) => removeWatch(uid, p.id)],
  // ?q= words, an IMDb id, or a link.
  ['GET', 'lookup', async ({ q }) => lookup(q.get('q') ?? '')],
  ['POST', 'import/parse', async ({ body }) => {
    const b = await body()
    return parseList(typeof b.text === 'string' ? b.text : '', { byLine: b.byLine === true })
  }],
  ['POST', 'import/known', async ({ uid, body }) => {
    const b = await body()
    return { known: await known(uid, Array.isArray(b.ids) ? b.ids.map(String) : []) }
  }],
]

export type { Candidate }
export const { GET, POST, PUT, PATCH, DELETE } = createApi('watch', readingHost, routes)
