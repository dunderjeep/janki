/**
 * Wishlists, for one owner: lists, the collections each is cut into, and the
 * things on them.
 *
 * An item added from a link reads the link's page for its name, price and
 * picture; the picture is fetched once and kept here, never hot-linked. A
 * list is a few hundred items at most, so it is read whole and the browser
 * sorts and filters it.
 */
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { AppError } from '@janki/app-kit/api'
import { db, wishlistHost, type HostContact } from './host'
import { normalUrl, preview, type LinkPreview } from './preview'
import { collections, items, lists, type CollectionRow, type ItemRow, type ListRow } from './schema'

export type Status = 'want' | 'bought' | 'got'
export const STATUSES: Status[] = ['want', 'bought', 'got']

export const MAX_IMAGE = 15 * 1024 * 1024
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']

export type CollectionView = { id: string; title: string; sort: number }

export type ItemView = {
  id: string; listId: string; collectionId: string | null
  title: string; url: string | null; site: string; description: string; notes: string
  price: number | null; currency: string; quantity: number; priority: number; status: Status
  contactId: string | null
  /** Changes when the picture does: put on its URL so a new one is not cached as the old. */
  image: number | null
  imageFrom: string | null
  sort: number; addedAt: string; updatedAt: string
}

export type ListSummary = {
  id: string; title: string; notes: string; contactIds: string[]; occasionOn: string | null
  sort: number; archived: boolean; updatedAt: string
  count: number; wanted: number
  /** An item's picture to show the list by. */
  cover: { itemId: string; v: number } | null
}

export type ListView = ListSummary & { collections: CollectionView[]; items: ItemView[] }

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const text = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\r\n/g, '\n').trim().slice(0, max) : '')
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))

type ItemCols = Omit<ItemRow, 'image' | 'ownerUid'> & { hasImage: boolean }

const itemCols = {
  id: items.id, listId: items.listId, collectionId: items.collectionId, title: items.title, url: items.url, site: items.site,
  description: items.description, notes: items.notes, price: items.price, currency: items.currency, quantity: items.quantity,
  priority: items.priority, status: items.status, contactId: items.contactId, imageType: items.imageType, imageFrom: items.imageFrom,
  sort: items.sort, addedAt: items.addedAt, updatedAt: items.updatedAt,
  hasImage: sql<boolean>`${items.image} is not null`,
}

const itemView = (r: ItemCols): ItemView => ({
  id: r.id, listId: r.listId, collectionId: r.collectionId, title: r.title, url: r.url, site: r.site,
  description: r.description, notes: r.notes, price: r.price == null ? null : Number(r.price), currency: r.currency,
  quantity: r.quantity, priority: r.priority, status: r.status as Status, contactId: r.contactId,
  image: r.hasImage ? r.updatedAt.getTime() : null, imageFrom: r.imageFrom,
  sort: r.sort, addedAt: r.addedAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
})

const collectionView = (c: CollectionRow): CollectionView => ({ id: c.id, title: c.title, sort: c.sort })

function summaryOf(l: ListRow, its: ItemView[]): ListSummary {
  const pictured = [...its].filter((i) => i.image).sort((a, b) => b.priority - a.priority || a.sort - b.sort)[0]
  return {
    id: l.id, title: l.title, notes: l.notes, contactIds: l.contactIds, occasionOn: l.occasionOn, sort: l.sort,
    archived: l.archived, updatedAt: l.updatedAt.toISOString(),
    count: its.length, wanted: its.filter((i) => i.status === 'want').length,
    cover: pictured ? { itemId: pictured.id, v: pictured.image! } : null,
  }
}

async function ownList(uid: string, id: string): Promise<ListRow> {
  const [l] = await db.select().from(lists).where(and(eq(lists.id, id), eq(lists.ownerUid, uid)))
  if (!l) throw new AppError('No such list', 404)
  return l
}

async function ownItem(uid: string, id: string): Promise<ItemCols> {
  const [i] = await db.select(itemCols).from(items).where(and(eq(items.id, id), eq(items.ownerUid, uid)))
  if (!i) throw new AppError('No such item', 404)
  return i
}

const touchList = (id: string) => db.update(lists).set({ updatedAt: new Date() }).where(eq(lists.id, id))

// ── Lists ─────────────────────────────────────────────────────────────────────

/** Every list, with how many things are on it. */
export async function listLists(uid: string): Promise<ListSummary[]> {
  const [ls, its] = await Promise.all([
    db.select().from(lists).where(eq(lists.ownerUid, uid)).orderBy(asc(lists.sort), asc(lists.createdAt)),
    db.select(itemCols).from(items).where(eq(items.ownerUid, uid)),
  ])
  const byList = new Map<string, ItemView[]>()
  for (const i of its) byList.set(i.listId, [...(byList.get(i.listId) ?? []), itemView(i)])
  return ls.map((l) => summaryOf(l, byList.get(l.id) ?? []))
}

/** One list whole: its collections and items, in order. */
export async function getList(uid: string, id: string): Promise<ListView> {
  const l = await ownList(uid, id)
  const [cs, its] = await Promise.all([
    db.select().from(collections).where(eq(collections.listId, id)).orderBy(asc(collections.sort), asc(collections.createdAt)),
    db.select(itemCols).from(items).where(eq(items.listId, id)).orderBy(asc(items.sort), asc(items.addedAt)),
  ])
  const views = its.map(itemView)
  return { ...summaryOf(l, views), collections: cs.map(collectionView), items: views }
}

function contactIdsOf(v: unknown): string[] {
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 200))].slice(0, 50) : []
}

export async function createList(uid: string, b: Record<string, unknown>): Promise<ListView> {
  const title = clean(b.title, 200)
  if (!title) throw new AppError('Give the list a name')
  const [{ max }] = await db.select({ max: sql<number | null>`max(${lists.sort})` }).from(lists).where(eq(lists.ownerUid, uid))
  const id = nanoid(12)
  await db.insert(lists).values({
    id, ownerUid: uid, title, notes: text(b.notes, 5000), contactIds: contactIdsOf(b.contactIds),
    occasionOn: isDate(b.occasionOn) ? b.occasionOn : null, sort: (max ?? 0) + 1,
  })
  const starts = Array.isArray(b.collections) ? b.collections.map((c) => clean(c, 120)).filter(Boolean).slice(0, 30) : []
  if (starts.length) await db.insert(collections).values(starts.map((t, i) => ({ id: nanoid(12), listId: id, ownerUid: uid, title: t, sort: i + 1 })))
  return getList(uid, id)
}

export async function updateList(uid: string, id: string, b: Record<string, unknown>): Promise<ListView> {
  await ownList(uid, id)
  const set: Partial<typeof lists.$inferInsert> = { updatedAt: new Date() }
  if ('title' in b) {
    const t = clean(b.title, 200)
    if (!t) throw new AppError('Give the list a name')
    set.title = t
  }
  if ('notes' in b) set.notes = text(b.notes, 5000)
  if ('contactIds' in b) set.contactIds = contactIdsOf(b.contactIds)
  if ('occasionOn' in b) set.occasionOn = isDate(b.occasionOn) ? b.occasionOn : null
  if ('archived' in b) set.archived = b.archived === true
  if (typeof b.sort === 'number' && Number.isFinite(b.sort)) set.sort = b.sort
  await db.update(lists).set(set).where(eq(lists.id, id))
  return getList(uid, id)
}

export async function removeList(uid: string, id: string) {
  await ownList(uid, id)
  await db.delete(lists).where(eq(lists.id, id))
  return { ok: true }
}

// ── Collections ───────────────────────────────────────────────────────────────

export async function addCollection(uid: string, listId: string, b: Record<string, unknown>): Promise<CollectionView> {
  await ownList(uid, listId)
  const title = clean(b.title, 120)
  if (!title) throw new AppError('Give the collection a name')
  const [{ max }] = await db.select({ max: sql<number | null>`max(${collections.sort})` }).from(collections).where(eq(collections.listId, listId))
  const row = { id: nanoid(12), listId, ownerUid: uid, title, sort: (max ?? 0) + 1 }
  await db.insert(collections).values(row)
  await touchList(listId)
  return { id: row.id, title, sort: row.sort }
}

async function ownCollection(uid: string, id: string): Promise<CollectionRow> {
  const [c] = await db.select().from(collections).where(and(eq(collections.id, id), eq(collections.ownerUid, uid)))
  if (!c) throw new AppError('No such collection', 404)
  return c
}

export async function updateCollection(uid: string, id: string, b: Record<string, unknown>): Promise<CollectionView> {
  const c = await ownCollection(uid, id)
  const set: Partial<CollectionRow> = {}
  if ('title' in b) {
    const t = clean(b.title, 120)
    if (!t) throw new AppError('Give the collection a name')
    set.title = t
  }
  if (typeof b.sort === 'number' && Number.isFinite(b.sort)) set.sort = b.sort
  if (Object.keys(set).length) await db.update(collections).set(set).where(eq(collections.id, id))
  await touchList(c.listId)
  return collectionView({ ...c, ...set })
}

/** Removes a collection; what was in it goes back to Unsorted, unless `items: true` removes those too. */
export async function removeCollection(uid: string, id: string, withItems: boolean) {
  const c = await ownCollection(uid, id)
  if (withItems) await db.delete(items).where(and(eq(items.collectionId, id), eq(items.ownerUid, uid)))
  await db.delete(collections).where(eq(collections.id, id))
  await touchList(c.listId)
  return { ok: true }
}

// ── Items ─────────────────────────────────────────────────────────────────────

async function collectionIn(uid: string, listId: string, v: unknown): Promise<string | null> {
  if (typeof v !== 'string' || !v) return null
  const c = await ownCollection(uid, v)
  if (c.listId !== listId) throw new AppError('That collection is on another list')
  return c.id
}

function priceOf(v: unknown): string | null {
  if (v === null || v === '') return null
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(',', '.')) : NaN
  if (!Number.isFinite(n) || n < 0 || n >= 1e10) throw new AppError('A price is a number')
  return n.toFixed(2)
}

const currencyOf = (v: unknown) => (typeof v === 'string' && /^[A-Za-z]{3}$/.test(v.trim()) ? v.trim().toUpperCase() : '')

/** A picture's bytes, made fit to keep. */
async function prepared(img: { bytes: Buffer; type: string }): Promise<{ bytes: Buffer; type: string }> {
  if (img.bytes.length > MAX_IMAGE) throw new AppError('That picture is larger than 15 MB')
  if (!IMAGE_TYPES.includes(img.type)) throw new AppError('That is not a JPEG, PNG, WebP, GIF or AVIF picture')
  const prep = wishlistHost().prepareImage
  return prep ? prep(img.bytes) : img
}

/** A picture from a link, or a reason it could not be had. */
async function pictureFrom(url: string): Promise<{ bytes: Buffer; type: string } | { error: string }> {
  try {
    return await prepared(await wishlistHost().fetchImage(url))
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'That picture would not load' }
  }
}

export type NewItem = {
  url?: unknown; title?: unknown; collectionId?: unknown; notes?: unknown; price?: unknown; currency?: unknown
  quantity?: unknown; priority?: unknown; contactId?: unknown; site?: unknown; description?: unknown
  /** A picture's address to use instead of the one the page names; or false for none. */
  image?: unknown
}

/**
 * Adds an item. Given a link and nothing else, its page fills in the rest:
 * name, shop, price, and the picture, fetched and kept. Anything given
 * wins over what the page says.
 */
export async function addItem(uid: string, listId: string, b: NewItem): Promise<{ item: ItemView; preview?: LinkPreview; imageError?: string }> {
  await ownList(uid, listId)
  const collectionId = await collectionIn(uid, listId, b.collectionId)
  let url: string | null = null
  if (typeof b.url === 'string' && b.url.trim()) {
    try {
      url = normalUrl(b.url)
    } catch (e) {
      throw new AppError((e as Error).message)
    }
  }
  const p = url && !(clean(b.title, 200) && b.image === false) ? await preview(url) : null
  const title = clean(b.title, 200) || p?.title || ''
  if (!title) throw new AppError('Give it a name, or paste its link')

  const imageUrl = b.image === false ? null : typeof b.image === 'string' && b.image ? b.image : p?.image ?? null
  const pic = imageUrl ? await pictureFrom(imageUrl) : null
  const got = pic && 'bytes' in pic ? pic : null

  const [{ max }] = await db.select({ max: sql<number | null>`max(${items.sort})` }).from(items).where(eq(items.listId, listId))
  const id = nanoid(12)
  await db.insert(items).values({
    id, ownerUid: uid, listId, collectionId, title, url,
    site: clean(b.site, 80) || p?.site || '',
    description: text(b.description, 1000) || p?.description || '',
    notes: text(b.notes, 5000),
    price: b.price !== undefined ? priceOf(b.price) : p?.price != null ? p.price.toFixed(2) : null,
    currency: currencyOf(b.currency) || p?.currency || '',
    quantity: typeof b.quantity === 'number' && Number.isInteger(b.quantity) && b.quantity > 0 && b.quantity < 1000 ? b.quantity : 1,
    priority: b.priority === 1 ? 1 : 0,
    contactId: typeof b.contactId === 'string' && b.contactId ? b.contactId.slice(0, 200) : null,
    image: got?.bytes ?? null, imageType: got?.type ?? null, imageFrom: got ? imageUrl : null,
    sort: (max ?? 0) + 1,
  })
  await touchList(listId)
  const item = itemView(await ownItem(uid, id))
  const imageError = pic && 'error' in pic ? pic.error : p?.error
  return { item, ...(p ? { preview: p } : {}), ...(imageError ? { imageError } : {}) }
}

export async function updateItem(uid: string, id: string, b: Record<string, unknown>): Promise<ItemView> {
  const it = await ownItem(uid, id)
  const set: Partial<typeof items.$inferInsert> = { updatedAt: new Date() }
  if ('title' in b) {
    const t = clean(b.title, 200)
    if (!t) throw new AppError('Give it a name')
    set.title = t
  }
  if ('url' in b) {
    if (b.url === null || b.url === '') set.url = null
    else {
      try {
        set.url = normalUrl(String(b.url))
      } catch (e) {
        throw new AppError((e as Error).message)
      }
    }
  }
  if ('site' in b) set.site = clean(b.site, 80)
  if ('description' in b) set.description = text(b.description, 1000)
  if ('notes' in b) set.notes = text(b.notes, 5000)
  if ('price' in b) set.price = priceOf(b.price)
  if ('currency' in b) set.currency = currencyOf(b.currency)
  if ('quantity' in b) set.quantity = typeof b.quantity === 'number' && Number.isInteger(b.quantity) && b.quantity > 0 && b.quantity < 1000 ? b.quantity : 1
  if ('priority' in b) set.priority = b.priority === 1 ? 1 : 0
  if ('status' in b) {
    if (!STATUSES.includes(b.status as Status)) throw new AppError('Not a status')
    set.status = b.status as Status
  }
  if ('contactId' in b) set.contactId = typeof b.contactId === 'string' && b.contactId ? b.contactId.slice(0, 200) : null
  if ('collectionId' in b) set.collectionId = await collectionIn(uid, it.listId, b.collectionId)
  if (typeof b.sort === 'number' && Number.isFinite(b.sort)) set.sort = b.sort
  await db.update(items).set(set).where(eq(items.id, id))
  await touchList(it.listId)
  return itemView(await ownItem(uid, id))
}

export async function removeItem(uid: string, id: string) {
  const it = await ownItem(uid, id)
  await db.delete(items).where(eq(items.id, id))
  await touchList(it.listId)
  return { ok: true }
}

/** Moves an item to another list (out of its collection there, unless one is named). */
export async function moveItem(uid: string, id: string, listId: string, collectionId: unknown): Promise<ItemView> {
  const it = await ownItem(uid, id)
  await ownList(uid, listId)
  const cid = await collectionIn(uid, listId, collectionId)
  const [{ max }] = await db.select({ max: sql<number | null>`max(${items.sort})` }).from(items).where(eq(items.listId, listId))
  await db.update(items).set({ listId, collectionId: cid, sort: (max ?? 0) + 1, updatedAt: new Date() }).where(eq(items.id, id))
  await Promise.all([touchList(it.listId), touchList(listId)])
  return itemView(await ownItem(uid, id))
}

/**
 * An item's picture: uploaded bytes; { url } of a picture or a page; { fromLink: true } to fetch
 * again from the item's own link; or null for none.
 */
export async function setImage(uid: string, id: string, v: { bytes: Buffer; type: string } | { url: string } | { fromLink: true } | null): Promise<ItemView> {
  const it = await ownItem(uid, id)
  if (v === null) {
    await db.update(items).set({ image: null, imageType: null, imageFrom: null, updatedAt: new Date() }).where(eq(items.id, id))
    return itemView(await ownItem(uid, id))
  }
  let img: { bytes: Buffer; type: string }
  let from: string
  if ('bytes' in v) {
    img = await prepared(v)
    from = 'upload'
  } else {
    let url: string
    if ('fromLink' in v) {
      if (!it.url) throw new AppError('It has no link to take a picture from')
      const p = await preview(it.url)
      if (p.error) throw new AppError(p.error)
      if (!p.image) throw new AppError('Its page names no picture. Upload one, or paste a picture’s address')
      url = p.image
    } else {
      try {
        url = normalUrl(v.url)
      } catch (e) {
        throw new AppError((e as Error).message)
      }
    }
    const pic = await pictureFrom(url)
    if ('error' in pic) throw new AppError(pic.error)
    img = pic
    from = url
  }
  await db.update(items).set({ image: img.bytes, imageType: img.type, imageFrom: from, updatedAt: new Date() }).where(eq(items.id, id))
  await touchList(it.listId)
  return itemView(await ownItem(uid, id))
}

export async function imageResponse(uid: string, id: string): Promise<Response> {
  const [r] = await db.select({ image: items.image, type: items.imageType }).from(items).where(and(eq(items.id, id), eq(items.ownerUid, uid)))
  if (!r?.image) return new Response('No picture', { status: 404 })
  return new Response(new Uint8Array(r.image), {
    headers: { 'Content-Type': r.type ?? 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  })
}

// ── For a contact, and the dashboard ──────────────────────────────────────────

export type ForContact = {
  lists: { id: string; title: string; count: number; wanted: number; occasionOn: string | null }[]
  /** Items marked for them on lists that are not theirs alone. */
  items: { id: string; title: string; listId: string; listTitle: string; status: Status; image: number | null }[]
}

/** The lists for a contact, and the things for them on other lists. */
export async function forContact(uid: string, contactId: string): Promise<ForContact> {
  const all = await listLists(uid)
  const theirs = all.filter((l) => l.contactIds.includes(contactId))
  const its = await db.select(itemCols).from(items).where(and(eq(items.ownerUid, uid), eq(items.contactId, contactId)))
  const titleOf = new Map(all.map((l) => [l.id, l.title]))
  const theirIds = new Set(theirs.map((l) => l.id))
  return {
    lists: theirs.map((l) => ({ id: l.id, title: l.title, count: l.count, wanted: l.wanted, occasionOn: l.occasionOn })),
    items: its.filter((i) => !theirIds.has(i.listId)).map((i) => ({
      id: i.id, title: i.title, listId: i.listId, listTitle: titleOf.get(i.listId) ?? '', status: i.status as Status,
      image: i.hasImage ? i.updatedAt.getTime() : null,
    })),
  }
}

/** The pictured item changed last, for a dashboard tile. */
export async function lastTouched(uid: string): Promise<{ id: string; title: string; image: string } | null> {
  const [i] = await db.select({ id: items.id, title: items.title, updatedAt: items.updatedAt }).from(items)
    .where(and(eq(items.ownerUid, uid), sql`${items.image} is not null`)).orderBy(desc(items.updatedAt)).limit(1)
  return i ? { id: i.id, title: i.title, image: `/api/wishlist/items/${i.id}/image?v=${i.updatedAt.getTime()}` } : null
}

/** The people lists can be for, as the host has them; none when it has none. */
export async function contacts(uid: string): Promise<HostContact[]> {
  const fn = wishlistHost().contacts
  if (!fn) return []
  try {
    return await fn(uid)
  } catch (e) {
    console.error('[wishlist] contacts', e)
    return []
  }
}

