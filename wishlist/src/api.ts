/**
 * Wishlist's HTTP API. A host mounts it at /api/wishlist/[...path]:
 *
 *   export { GET, POST, PUT, PATCH, DELETE } from 'wishlist/api'
 */
import { createApi, AppError, type Route } from '@janki/app-kit/api'
import { wishlistHost } from './host'
import { preview } from './preview'
import {
  addCollection, addItem, contacts, createList, forContact, getList, imageResponse, lastTouched, listLists, moveItem,
  removeCollection, removeItem, removeList, setImage, updateCollection, updateItem, updateList, type NewItem,
} from './store'

export { lastTouched, forContact }

/** Everything the Wishlist page starts with: the lists, the one open, and who lists can be for. */
export async function wishlistPageData(uid: string, open?: string | null) {
  const [ls, people] = await Promise.all([listLists(uid), contacts(uid)])
  const first = open && ls.some((l) => l.id === open) ? open : ls.find((l) => !l.archived)?.id ?? null
  const host = wishlistHost()
  const contactHrefs = host.contactHref ? Object.fromEntries(people.map((c) => [c.id, host.contactHref!(c.id)])) : {}
  return { lists: ls, list: first ? await getList(uid, first) : null, contacts: people, contactHrefs }
}

const routes: Route[] = [
  ['GET', 'lists', async ({ uid }) => ({ lists: await listLists(uid) })],
  // body: { title, notes?, contactIds?, occasionOn?, collections?: string[] }
  ['POST', 'lists', async ({ uid, body }) => createList(uid, await body())],
  ['GET', 'lists/:id', async ({ uid, p }) => getList(uid, p.id)],
  ['PATCH', 'lists/:id', async ({ uid, p, body }) => updateList(uid, p.id, await body())],
  ['DELETE', 'lists/:id', async ({ uid, p }) => removeList(uid, p.id)],

  ['POST', 'lists/:id/collections', async ({ uid, p, body }) => addCollection(uid, p.id, await body())],
  ['PATCH', 'collections/:id', async ({ uid, p, body }) => updateCollection(uid, p.id, await body())],
  // ?items=1 removes what is in it too; otherwise it goes back to Unsorted.
  ['DELETE', 'collections/:id', async ({ uid, p, q }) => removeCollection(uid, p.id, q.get('items') === '1')],

  // body: { url?, title?, collectionId?, price?, currency?, notes?, priority?, contactId?, image?: url | false }
  ['POST', 'lists/:id/items', async ({ uid, p, body }) => addItem(uid, p.id, (await body()) as NewItem)],
  ['PATCH', 'items/:id', async ({ uid, p, body }) => updateItem(uid, p.id, await body())],
  ['DELETE', 'items/:id', async ({ uid, p }) => removeItem(uid, p.id)],
  // body: { listId, collectionId? }
  ['POST', 'items/:id/move', async ({ uid, p, body }) => {
    const b = await body()
    if (typeof b.listId !== 'string') throw new AppError('Which list?')
    return moveItem(uid, p.id, b.listId, b.collectionId)
  }],
  ['GET', 'items/:id/image', async ({ uid, p }) => imageResponse(uid, p.id)],
  // A picture as multipart form data (file), or JSON: { url } of a picture or page, { fromLink: true }, or { none: true }.
  ['PUT', 'items/:id/image', async ({ uid, p, req, body }) => {
    if ((req.headers.get('content-type') ?? '').startsWith('multipart/form-data')) {
      const file = (await req.formData().catch(() => null))?.get('file')
      if (!file || typeof file === 'string') throw new AppError('Choose a picture')
      return setImage(uid, p.id, { bytes: Buffer.from(await file.arrayBuffer()), type: file.type })
    }
    const b = await body()
    if (b.none === true) return setImage(uid, p.id, null)
    if (b.fromLink === true) return setImage(uid, p.id, { fromLink: true })
    if (typeof b.url !== 'string') throw new AppError('Give a picture, or its address')
    return setImage(uid, p.id, { url: b.url })
  }],

  // What a link says about itself, before adding it: ?url=
  ['GET', 'preview', async ({ q }) => {
    try {
      return await preview(q.get('url') ?? '')
    } catch (e) {
      throw new AppError((e as Error).message)
    }
  }],
  ['GET', 'contacts', async ({ uid }) => ({ contacts: await contacts(uid) })],
  ['GET', 'contact/:id', async ({ uid, p }) => forContact(uid, p.id)],
]

export const { GET, POST, PUT, PATCH, DELETE } = createApi('wishlist', wishlistHost, routes)
