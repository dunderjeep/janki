/**
 * The front page's layout (web/blocks.ts): the owner's draft, saved with a
 * version every save must name; Publish, which freezes it as the next rev;
 * and what the page and its public file route read.
 *
 * Publishing freezes everything the page shows beyond the copy: each pin's
 * picture is re-encoded as Porcupin keeps originals (upright, at most 2000 px,
 * no metadata; GIFs byte for byte; a PNG stays a PNG), each drawing's SVG and
 * centre-line file are copied, and each collection is the list its board held
 * at that moment. The files go to the storage bucket (MINIO_BUCKET) under
 * keys named by their sha256, which are never written twice, and the rev
 * lists them. Visitors only ever see a published rev, so moving or deleting a
 * pin, a board or a drawing afterwards changes nothing on the page.
 */
import { createHash } from 'node:crypto'
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { and, desc, eq, inArray, isNull, max, sql } from 'drizzle-orm'
import { db } from '@/db'
import { porcupinBoards as boards, porcupinPinBoards as pinBoards, porcupinPins as pins, type PorcupinPin } from '@/db/schema/porcupin'
import { sitesLayoutDrafts as drafts, sitesPublishedLayouts as published, type LayoutFile } from '@/db/schema/sites'
import { sketchPublished } from '@/db/schema/sketch'
import { ChainError } from '@/lib/chains/errors'
import { readImage } from '@/lib/porcupin/images'
import { PorcupinError } from '@/lib/porcupin/store'
import { imageSrc } from '@/lib/porcupin/types'
import { listGallery, listSlots, type PublishedView } from '@/lib/sketch/art'
import { MEDIA_BUCKET, s3 } from '@/lib/storage'
import { sitesOwner } from './copy'
import { FreezeError, freezeImage } from './freeze'
import { sourceOf } from './gallery'
import {
  allBlocks,
  aspectOf,
  DEFAULT_LAYOUT,
  filesOf,
  LayoutError,
  PAGE_FILE,
  parseLayout,
  sameLayout,
  type Block,
  type CollectionItem,
  type ColumnItem,
  type DrawingRef,
  type FrozenBlock,
  type Look,
  type ShownCard,
  type CardBlock,
  type MediaRef,
  type Shown,
  type ShownBlock,
  type ShownDrawing,
  type ShownItem,
  type ShownPhoto,
} from './web/blocks'
import { copyOf } from './web/data'
import { builtIn, EMAIL, type Pitch, type Project } from './web/content'
import { ui } from './web/i18n'
import { type RichText, type Text } from './web/parse'
import { webSite } from './web/where'

/** Most pins a collection freezes. */
export const MAX_COLLECTION = 200

/** A block's or row's look (heading, note, style), as the page shows it. */
const lookOf = (b: Look): Look => ({ heading: b.heading, headingNo: b.headingNo, note: b.note, noteNo: b.noteNo, style: b.style })

/** The layout's site family: a site janki renders (cc). */
function familyOf(site: unknown): string {
  if (typeof site !== 'string' || !webSite(site)) throw new ChainError('There is no such site', 404)
  return site
}

/** Only the sites owner has a layout: nobody else's would ever be shown. */
function ownerOnly(uid: string) {
  if (uid !== sitesOwner()) throw new ChainError('Not found', 404)
}

// ── The draft ───────────────────────────────────────────────────────────────

export interface LayoutState {
  site: string
  blocks: Block[]
  /** 0 when nothing has been saved yet (the draft is the published rev, or the default). */
  version: number
  updatedAt: string | null
  published: { rev: number; publishedAt: string } | null
  /** The draft is not what the published rev was made from (or, with none, not the default). */
  differs: boolean
}

async function latestPublished(owner: string, site: string) {
  const [row] = await db
    .select()
    .from(published)
    .where(and(eq(published.ownerUid, owner), eq(published.site, site), isNull(published.withdrawnAt)))
    .orderBy(desc(published.rev))
    .limit(1)
  return row ?? null
}

export async function layoutState(uid: string, siteKey: unknown): Promise<LayoutState> {
  ownerOnly(uid)
  const site = familyOf(siteKey)
  const [[draft], pub] = await Promise.all([
    db.select().from(drafts).where(and(eq(drafts.ownerUid, uid), eq(drafts.site, site))),
    latestPublished(uid, site),
  ])
  const base = pub ? (pub.source as Block[]) : [...DEFAULT_LAYOUT]
  const blocks = draft ? (draft.blocks as Block[]) : base
  return {
    site,
    blocks,
    version: draft?.version ?? 0,
    updatedAt: draft?.updatedAt.toISOString() ?? null,
    published: pub ? { rev: pub.rev, publishedAt: pub.publishedAt.toISOString() } : null,
    differs: !sameLayout(blocks, base),
  }
}

export type LayoutSave = { conflict: 'changed'; message: string; version: number } | { version: number; changed: boolean }

/** Saves the draft, or refuses (nothing written) when it changed since `version`. */
export async function saveLayout(uid: string, siteKey: unknown, input: { blocks?: unknown; version?: unknown }): Promise<LayoutSave> {
  ownerOnly(uid)
  const site = familyOf(siteKey)
  if (!Number.isInteger(input.version) || (input.version as number) < 0) throw new ChainError('Which version of the layout was this made from?')
  let blocks: Block[]
  try {
    blocks = parseLayout(input.blocks)
  } catch (err) {
    if (err instanceof LayoutError) throw new ChainError(err.message)
    throw err
  }
  const expected = input.version as number
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(drafts).where(and(eq(drafts.ownerUid, uid), eq(drafts.site, site))).for('update')
    const current = row?.version ?? 0
    if (current !== expected) return { conflict: 'changed', message: 'The layout was changed somewhere else since this was opened.', version: current }
    if (row && sameLayout(row.blocks as Block[], blocks)) return { version: current, changed: false }
    if (!row) {
      // Two first saves at once: the loser's insert does nothing and is told so.
      const made = await tx.insert(drafts).values({ ownerUid: uid, site, blocks, version: 1 }).onConflictDoNothing().returning({ version: drafts.version })
      if (!made.length) return { conflict: 'changed', message: 'The layout was changed somewhere else since this was opened.', version: 1 }
      return { version: 1, changed: true }
    }
    await tx
      .update(drafts)
      .set({ blocks, version: current + 1, updatedAt: new Date() })
      .where(and(eq(drafts.ownerUid, uid), eq(drafts.site, site)))
    return { version: current + 1, changed: true }
  })
}

// ── Sources: pins, boards and drawings ──────────────────────────────────────

interface DrawingSource {
  ref: DrawingRef
  label: string
  alt: string
  pub: PublishedView
}

async function drawingSources(uid: string): Promise<DrawingSource[]> {
  const [slots, gallery] = await Promise.all([listSlots(uid), listGallery(uid)])
  return [
    ...slots.flatMap((s) => (s.published ? [{ ref: { from: 'slot', key: s.key } as DrawingRef, label: `${s.key} · ${s.label}`, alt: s.alt || s.label, pub: s.published }] : [])),
    ...gallery.flatMap((g) => (g.published ? [{ ref: { from: 'gallery', id: g.id } as DrawingRef, label: g.title, alt: g.alt || g.title, pub: g.published }] : [])),
  ]
}

const refKey = (r: DrawingRef) => (r.from === 'slot' ? `slot:${r.key}` : `gallery:${r.id}`)

/** Everything a layout refers to, looked up at once. */
async function lookup(uid: string, blocks: readonly Block[]) {
  const pinIds = new Set<string>()
  const boardIds = new Set<string>()
  let wantDrawings = false
  const media = (m: MediaRef) => (m.kind === 'pin' ? pinIds.add(m.pinId) : (wantDrawings = true))
  for (const b of allBlocks(blocks)) {
    if (b.type === 'section' && b.side) media(b.side.media)
    if (b.type === 'card' && b.media) media(b.media)
    if (b.type === 'image') pinIds.add(b.pinId)
    if (b.type === 'drawing') wantDrawings = true
    if (b.type === 'collection') boardIds.add(b.boardId)
  }
  const pinRows = pinIds.size ? await db.select().from(pins).where(and(eq(pins.ownerUid, uid), inArray(pins.id, [...pinIds]))) : []
  const boardRows = boardIds.size ? await db.select().from(boards).where(and(eq(boards.ownerUid, uid), inArray(boards.id, [...boardIds]))) : []
  const members = boardRows.length
    ? await db
        .select({ boardId: pinBoards.boardId, pin: pins })
        .from(pinBoards)
        .innerJoin(pins, eq(pins.id, pinBoards.pinId))
        .where(and(inArray(pinBoards.boardId, boardRows.map((b) => b.id)), eq(pins.ownerUid, uid)))
        .orderBy(desc(pins.createdAt), pins.id)
    : []
  const drawings = wantDrawings ? await drawingSources(uid) : []
  return {
    pin: new Map(pinRows.map((p) => [p.id, p])),
    board: new Map(boardRows.map((b) => [b.id, { name: b.name, pins: members.filter((m) => m.boardId === b.id).map((m) => m.pin) }])),
    drawing: new Map(drawings.map((d) => [refKey(d.ref), d])),
  }
}
type Lookup = Awaited<ReturnType<typeof lookup>>

const pinLabel = (p: PorcupinPin) => p.title?.trim() || p.filename

/** What a pin is in a collection: a video, a link card or a photo (as the gallery decides). */
function pinKind(p: PorcupinPin) {
  try {
    return { ...sourceOf(p.sourceUrl), kind: sourceOf(p.sourceUrl).kinds[0] }
  } catch (err) {
    if (err instanceof PorcupinError) return { kind: 'photo' as const, url: null, youtubeId: null, host: null, kinds: ['photo' as const] }
    throw err
  }
}

const itemText = (p: PorcupinPin) => ({ title: (p.title ?? '').trim().slice(0, 200), caption: (p.description ?? '').trim().slice(0, 300) })

// ── The draft as the owner's preview shows it (live janki URLs) ─────────────

const mine = (path: string) => `/api/sketch/mine/${path.split('/').map(encodeURIComponent).join('/')}`

function liveMedia(m: MediaRef, l: Lookup, alt?: string): Shown {
  if (m.kind === 'pin') {
    const p = l.pin.get(m.pinId)
    if (!p) return { kind: 'missing', label: 'This pin is gone from Porcupin' }
    if (p.nsfw) return { kind: 'missing', label: `“${pinLabel(p)}” is marked NSFW, so it is never published` }
    return { kind: 'photo', src: imageSrc(p.id, 'full'), width: p.width, height: p.height, animated: p.animated, alt: alt || pinLabel(p) }
  }
  const d = l.drawing.get(refKey(m.drawing))
  if (!d) return { kind: 'missing', label: 'This drawing is not published in Sketch any more' }
  return { kind: 'drawing', svg: mine(d.pub.files.svg), line: d.pub.files.line ? mine(d.pub.files.line) : null, ink: d.pub.ink, aspect: aspectOf(d.pub.width, d.pub.height), alt: alt || d.alt }
}

/** The draft, resolved for the owner's preview: pictures from janki's own signed-in routes. */
export async function draftShown(uid: string, blocks: readonly Block[]): Promise<ShownBlock[]> {
  const l = await lookup(uid, blocks)
  const card = (b: CardBlock): ShownCard => {
    const { media, alt, ...rest } = b
    return media ? { ...rest, media: liveMedia(media, l, alt) } : rest
  }
  const item = (b: ColumnItem): ShownItem => {
    if (b.type === 'section') {
      const base = { id: b.id, type: 'section' as const, section: b.section, ...lookOf(b), ...(b.links ? { links: b.links } : {}), ...(b.projects ? { projects: b.projects.map(card) } : {}), ...(b.cards ? { cards: b.cards.map(card) } : {}) }
      return b.side ? { ...base, side: { media: liveMedia(b.side.media, l), at: b.side.at } } : base
    }
    if (b.type === 'links') return { ...b }
    if (b.type === 'image') return { id: b.id, type: 'image', media: liveMedia({ kind: 'pin', pinId: b.pinId }, l, b.alt) as ShownPhoto, caption: b.caption, captionNo: b.captionNo, width: b.width }
    if (b.type === 'drawing') return { id: b.id, type: 'drawing', media: liveMedia({ kind: 'drawing', drawing: b.drawing }, l, b.alt) as ShownDrawing, caption: b.caption, captionNo: b.captionNo, width: b.width }
    if (b.type === 'text') return { ...b }
    if (b.type === 'card') return card(b)
    const board = l.board.get(b.boardId)
    const base = { id: b.id, type: 'collection' as const, title: b.title, titleNo: b.titleNo, intro: b.intro, introNo: b.introNo }
    if (!board) return { ...base, items: [], missing: 'This board is gone from Porcupin' }
    const items = board.pins
      .filter((p) => !p.nsfw)
      .slice(0, MAX_COLLECTION)
      .map((p): CollectionItem => {
        const k = pinKind(p)
        const t = itemText(p)
        const img = { src: p.animated ? imageSrc(p.id, 'full') : imageSrc(p.id, 'thumb'), width: p.width, height: p.height }
        const alt = t.title || t.caption || pinLabel(p)
        if (k.kind === 'video' && k.youtubeId) return { kind: 'video', ...img, youtubeId: k.youtubeId, ...t, alt }
        if (k.kind === 'link' && k.url && k.host) return { kind: 'link', ...img, url: k.url, host: k.host, ...t, alt }
        return { kind: 'photo', ...img, width: p.width ?? 1, height: p.height ?? 1, animated: p.animated, ...t, alt }
      })
    return { ...base, items }
  }
  return blocks.map((b): ShownBlock => (b.type === 'columns' ? { id: b.id, type: 'columns', ...lookOf(b), align: b.align, columns: b.columns.map((c) => ({ id: c.id, span: c.span, items: c.items.map(item) })) } : item(b)))
}

// ── Publishing ──────────────────────────────────────────────────────────────

const EXT_TYPE: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }

/** Puts a frozen file in the bucket under its sha256 (once: an existing key is never written again). */
async function store(bytes: Buffer, ext: keyof typeof EXT_TYPE, files: Map<string, LayoutFile>): Promise<string> {
  const sha = createHash('sha256').update(bytes).digest('hex')
  const name = `${sha.slice(0, 32)}.${ext}`
  if (files.has(name)) return name
  const key = `sites/page/${sha}.${ext}`
  const there = await s3.send(new HeadObjectCommand({ Bucket: MEDIA_BUCKET, Key: key })).then(
    (h) => h.ContentLength === bytes.length,
    () => false,
  )
  if (!there) {
    await s3.send(
      new PutObjectCommand({ Bucket: MEDIA_BUCKET, Key: key, Body: bytes, ContentType: EXT_TYPE[ext], CacheControl: 'public, max-age=31536000, immutable' }),
    )
  }
  files.set(name, { name, key, type: EXT_TYPE[ext], size: bytes.length })
  return name
}

export class PublishRefusal extends ChainError {}

interface Freezer {
  uid: string
  files: Map<string, LayoutFile>
  /** Each pin is frozen once per publish, however often it is shown. */
  pins: Map<string, Promise<{ name: string; width: number; height: number; animated: boolean }>>
  warnings: string[]
}

function freezePin(f: Freezer, p: PorcupinPin) {
  let job = f.pins.get(p.id)
  if (!job) {
    job = (async () => {
      const image = await freezeImage(await readImage(p.storageKey), `The picture of “${pinLabel(p)}”`, { keepPng: true })
      return { name: await store(image.bytes, image.ext, f.files), width: image.width, height: image.height, animated: image.animated }
    })()
    f.pins.set(p.id, job)
  }
  return job
}

async function freezePhoto(f: Freezer, l: Lookup, pinId: string, where: string, alt?: string): Promise<ShownPhoto> {
  const p = l.pin.get(pinId)
  if (!p) throw new PublishRefusal(`${where}: its pin is gone from Porcupin. Pick another or remove the block`, 409)
  if (p.nsfw) throw new PublishRefusal(`${where}: “${pinLabel(p)}” is marked NSFW, so it is never published`, 422)
  try {
    const img = await freezePin(f, p)
    return { kind: 'photo', src: img.name, width: img.width, height: img.height, animated: img.animated, alt: alt || pinLabel(p) }
  } catch (err) {
    if (err instanceof FreezeError) throw new PublishRefusal(`${where}: ${err.message}`, 422)
    throw err
  }
}

async function freezeDrawing(f: Freezer, l: Lookup, ref: DrawingRef, where: string, alt?: string): Promise<ShownDrawing> {
  const d = l.drawing.get(refKey(ref))
  if (!d) throw new PublishRefusal(`${where}: the drawing is not published in Sketch any more`, 409)
  const kind = ref.from === 'slot' ? 'slot' : 'gallery'
  const target = ref.from === 'slot' ? ref.key : ref.id
  const [row] = await db
    .select({ svg: sketchPublished.svg, line: sketchPublished.line })
    .from(sketchPublished)
    .where(and(eq(sketchPublished.ownerUid, f.uid), eq(sketchPublished.kind, kind), eq(sketchPublished.target, target), eq(sketchPublished.rev, d.pub.rev), isNull(sketchPublished.withdrawnAt)))
  if (!row) throw new PublishRefusal(`${where}: the drawing is not published in Sketch any more`, 409)
  const svg = await store(Buffer.from(row.svg, 'utf8'), 'svg', f.files)
  const line = row.line ? await store(Buffer.from(row.line, 'utf8'), 'svg', f.files) : null
  return { kind: 'drawing', svg, line, ink: d.pub.ink, aspect: aspectOf(d.pub.width, d.pub.height), alt: alt || d.alt }
}

async function freezeMedia(f: Freezer, l: Lookup, m: MediaRef, where: string): Promise<ShownPhoto | ShownDrawing> {
  return m.kind === 'pin' ? freezePhoto(f, l, m.pinId, where) : freezeDrawing(f, l, m.drawing, where)
}

/** A few at a time: sharp is heavy, and the box is small. */
async function inTurn<T, R>(items: readonly T[], n: number, run: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await run(items[i])
      }
    }),
  )
  return out
}

async function freezeCollection(f: Freezer, l: Lookup, boardId: string, where: string): Promise<CollectionItem[]> {
  const board = l.board.get(boardId)
  if (!board) throw new PublishRefusal(`${where}: its board is gone from Porcupin. Pick another or remove the block`, 409)
  const safe = board.pins.filter((p) => !p.nsfw)
  if (safe.length > MAX_COLLECTION) f.warnings.push(`${where}: only the newest ${MAX_COLLECTION} of its ${safe.length} pins are on the page`)
  const items = await inTurn(safe.slice(0, MAX_COLLECTION), 2, async (p): Promise<CollectionItem | null> => {
    const k = pinKind(p)
    const t = itemText(p)
    const alt = t.title || t.caption || pinLabel(p)
    let img: { name: string; width: number; height: number; animated: boolean } | null = null
    try {
      img = await freezePin(f, p)
    } catch (err) {
      if (!(err instanceof FreezeError)) throw err
      if (k.kind !== 'link') {
        f.warnings.push(`${where}: left out “${pinLabel(p)}”: ${err.message}`)
        return null
      }
    }
    if (k.kind === 'video' && k.youtubeId) return { kind: 'video', src: img!.name, width: img!.width, height: img!.height, youtubeId: k.youtubeId, ...t, alt }
    if (k.kind === 'link' && k.url && k.host) return { kind: 'link', src: img?.name ?? null, width: img?.width ?? null, height: img?.height ?? null, url: k.url, host: k.host, ...t, alt }
    return { kind: 'photo', src: img!.name, width: img!.width, height: img!.height, animated: img!.animated, ...t, alt }
  })
  return items.filter((i): i is CollectionItem => i !== null)
}

const blockName = (b: Block, i: number) =>
  `Block ${i + 1} (${b.type === 'section' ? `${b.section}, side picture` : b.type})`

async function freezeCard(f: Freezer, l: Lookup, b: CardBlock, where: string): Promise<ShownCard> {
  const { media, alt, ...rest } = b
  if (!media) return rest
  return { ...rest, media: media.kind === 'pin' ? await freezePhoto(f, l, media.pinId, where, alt) : await freezeDrawing(f, l, media.drawing, where, alt) }
}

async function freezeItem(f: Freezer, l: Lookup, b: ColumnItem, where: string): Promise<ShownItem> {
  if (b.type === 'section') {
    const projects: ShownCard[] = []
    for (const [i, c] of (b.projects ?? []).entries()) projects.push(await freezeCard(f, l, c, `${where.replace(/, side picture\)$/, ')')}, project ${i + 1} (${c.title || 'untitled'})`))
    const cards: ShownCard[] = []
    for (const [i, c] of (b.cards ?? []).entries()) cards.push(await freezeCard(f, l, c, `${where.replace(/, side picture\)$/, ')')}, card ${i + 1} (${c.title || 'untitled'})`))
    const base = { id: b.id, type: 'section' as const, section: b.section, ...lookOf(b), ...(b.links ? { links: b.links } : {}), ...(b.projects ? { projects } : {}), ...(b.cards ? { cards } : {}) }
    return b.side ? { ...base, side: { media: await freezeMedia(f, l, b.side.media, where), at: b.side.at } } : base
  }
  if (b.type === 'links') return { ...b }
  if (b.type === 'image') return { id: b.id, type: 'image', media: await freezePhoto(f, l, b.pinId, where, b.alt), caption: b.caption, captionNo: b.captionNo, width: b.width }
  if (b.type === 'drawing') return { id: b.id, type: 'drawing', media: await freezeDrawing(f, l, b.drawing, where, b.alt), caption: b.caption, captionNo: b.captionNo, width: b.width }
  if (b.type === 'text') return { ...b }
  if (b.type === 'card') return freezeCard(f, l, b, where)
  return { id: b.id, type: 'collection', title: b.title, titleNo: b.titleNo, intro: b.intro, introNo: b.introNo, items: await freezeCollection(f, l, b.boardId, where) }
}

export interface PublishLayoutResult {
  rev: number
  publishedAt: string
  files: number
  warnings: string[]
}

/** Freezes the draft (as of `version`, which must be the current one) as the next rev. */
export async function publishLayout(uid: string, siteKey: unknown, input: { version?: unknown }): Promise<PublishLayoutResult> {
  ownerOnly(uid)
  const site = familyOf(siteKey)
  const state = await layoutState(uid, site)
  if (input.version !== state.version) throw new ChainError('The layout changed since this was opened; reload it and publish again', 409)
  const blocks = state.blocks
  const l = await lookup(uid, blocks)
  const f: Freezer = { uid, files: new Map(), pins: new Map(), warnings: [] }
  const frozen: FrozenBlock[] = []
  for (const [i, b] of blocks.entries()) {
    if (b.type !== 'columns') {
      frozen.push(await freezeItem(f, l, b, blockName(b, i)))
      continue
    }
    const columns: { id: string; span: number; items: ShownItem[] }[] = []
    for (const [ci, c] of b.columns.entries()) {
      const items: ShownItem[] = []
      for (const [k, x] of c.items.entries()) items.push(await freezeItem(f, l, x, `Block ${i + 1} (columns), column ${ci + 1}, ${blockName(x, k).replace(/^Block/, 'block')}`))
      columns.push({ id: c.id, span: c.span, items })
    }
    frozen.push({ id: b.id, type: 'columns', ...lookOf(b), align: b.align, columns })
  }
  const tidy = JSON.parse(JSON.stringify(frozen)) as FrozenBlock[]
  const named = new Set(filesOf(tidy))
  const files = [...f.files.values()].filter((x) => named.has(x.name))

  const row = await db.transaction(async (tx) => {
    // One publish of a site's layout at a time, so two never take the same rev.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`site-layout:${uid}:${site}`}))`)
    const [{ last }] = await tx.select({ last: max(published.rev) }).from(published).where(and(eq(published.ownerUid, uid), eq(published.site, site)))
    const [r] = await tx
      .insert(published)
      .values({ ownerUid: uid, site, rev: (last ?? 0) + 1, source: blocks, blocks: tidy, files })
      .returning({ rev: published.rev, publishedAt: published.publishedAt })
    return r
  })
  return { rev: row.rev, publishedAt: row.publishedAt.toISOString(), files: files.length, warnings: f.warnings }
}

/** Takes the layout off the page: every rev is withdrawn, so the page has its built-in order again. The draft stays. */
export async function unpublishLayout(uid: string, siteKey: unknown): Promise<{ withdrawn: number }> {
  ownerOnly(uid)
  const site = familyOf(siteKey)
  const done = await db
    .update(published)
    .set({ withdrawnAt: new Date() })
    .where(and(eq(published.ownerUid, uid), eq(published.site, site), isNull(published.withdrawnAt)))
    .returning({ id: published.id })
  return { withdrawn: done.length }
}

// ── What visitors get ───────────────────────────────────────────────────────

/** The published layout's frozen blocks (file names, not URLs), or null: the page then has its built-in order. */
export async function publishedLayout(site: string, owner = sitesOwner()): Promise<{ rev: number; blocks: FrozenBlock[] } | null> {
  if (!owner || !webSite(site)) return null
  const row = await latestPublished(owner, site)
  return row ? { rev: row.rev, blocks: row.blocks as FrozenBlock[] } : null
}

/**
 * One frozen file by its public name, if a rev of the site that is not
 * withdrawn names it; null for every other reason alike.
 */
export async function pageFile(site: string, name: string, owner = sitesOwner()): Promise<{ type: string; body: Buffer } | null> {
  if (!owner || !webSite(site) || !PAGE_FILE.test(name)) return null
  const rows = await db.execute<{ key: string; type: string }>(sql`
    SELECT f->>'key' AS key, f->>'type' AS type
    FROM ${published} l, jsonb_array_elements(l.files) f
    WHERE l.owner_uid = ${owner} AND l.site = ${site} AND l.withdrawn_at IS NULL AND f->>'name' = ${name}
    LIMIT 1`)
  const hit = rows.rows[0]
  if (!hit || !/^sites\/page\/[0-9a-f]{64}\.(jpg|png|gif|webp|svg)$/.test(hit.key)) return null
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: MEDIA_BUCKET, Key: hit.key }))
    return { type: hit.type, body: Buffer.from(await obj.Body!.transformToByteArray()) }
  } catch (err) {
    if ((err as { name?: string }).name === 'NoSuchKey') return null
    throw err
  }
}

// ── The editor's pickers ────────────────────────────────────────────────────

export interface LayoutSources {
  pins: { id: string; title: string; width: number | null; height: number | null; animated: boolean; boardIds: string[]; thumb: string; createdAt: string }[]
  boards: { id: string; name: string; count: number; cover: string | null }[]
  drawings: { ref: DrawingRef; label: string; alt: string; ink: 'mono' | 'color'; aspect: string; thumb: string; rev: number }[]
  /** The copy doc's projects as cards (English with the Norwegian beside it), where Projects' own list starts. */
  copyProjects: CardBlock[]
  /** The site's built-in projects the copy doc lacks (STARCADE, say), offered to add to the list. */
  moreProjects: CardBlock[]
  /** What I do's and Freelance's items in the copy, as plain cards: where their own cards start. */
  copyCards: SectionCards
}

export type SectionCards = Record<'what-i-do' | 'freelance', CardBlock[]>

/** Copy words as Markdown, as a card's text is. */
function markdownOf(t: Text | undefined): string {
  if (t === undefined) return ''
  if (typeof t === 'string') return t
  const of = (r: RichText): string =>
    r.map((n) => (typeof n === 'string' ? n : 'b' in n ? `**${of(n.b)}**` : 'i' in n ? `*${of(n.i)}*` : `[${of(n.c)}](${n.href})`)).join('')
  return of(t)
}

/** A copy project as a project card, with the Norwegian page's words beside the English. */
function projectCard(p: Project, n: Project | undefined, id: string, published: ReadonlySet<string>): CardBlock {
  const differ = (a: string, b: string) => (b && b !== a ? b : undefined)
  const plain = (t: Text | undefined) => markdownOf(t).replace(/[*_]/g, '')
  const title = plain(p.name)
  const card: CardBlock = {
    id,
    type: 'card',
    style: 'project',
    alt: title,
    title,
    titleNo: differ(title, n ? plain(n.name) : ''),
    body: markdownOf(p.line),
    bodyNo: differ(markdownOf(p.line), n ? markdownOf(n.line) : ''),
    meta: markdownOf(p.stack),
    metaNo: differ(markdownOf(p.stack), n ? markdownOf(n.stack) : ''),
    soon: true,
  }
  if (published.has(`slot:${p.slot}`)) card.media = { kind: 'drawing', drawing: { from: 'slot', key: p.slot } }
  if (p.link) card.link = { href: p.link.href, text: plain(p.link.text), textNo: n?.link ? differ(plain(p.link.text), plain(n.link.text)) : undefined }
  return JSON.parse(JSON.stringify(card)) as CardBlock
}

/**
 * The published copy's projects as project cards (where Projects' own list
 * starts), and the site's built-in projects the copy doesn't have (offered to
 * add). The Norwegian words of each come from the Norwegian page's project
 * with the same drawing slot, never by place in the list: the two lists need
 * not match. Each card has its slot's drawing when the slot has one published.
 */
async function copyProjectCards(site: string, published: ReadonlySet<string>): Promise<{ copy: CardBlock[]; more: CardBlock[] }> {
  const w = { site: webSite(site)!, base: '', onDomain: true }
  const [en, no] = await Promise.all([copyOf(w, 'en'), copyOf(w, 'no')])
  const noOf = (slot: string) => no.copy.projects.find((n) => n.slot === slot) ?? builtIn.no.projects.find((n) => n.slot === slot)
  const copy = en.copy.projects.map((p, i) => projectCard(p, noOf(p.slot), `card-copy-${i + 1}`, published))
  const have = new Set(en.copy.projects.map((p) => p.slot))
  const more = builtIn.en.projects.filter((p) => !have.has(p.slot)).map((p, i) => projectCard(p, noOf(p.slot), `card-more-${i + 1}`, published))
  return { copy, more }
}

/** A plain card of words, the Norwegian beside the English when it differs. */
function plainCard(id: string, title: string, body: string, titleNo?: string, bodyNo?: string): CardBlock {
  const differ = (a: string, b?: string) => (b && b !== a ? b : undefined)
  return JSON.parse(JSON.stringify({ id, type: 'card', style: 'plain', alt: '', title, titleNo: differ(title, titleNo), body, bodyNo: differ(body, bodyNo), meta: '', soon: false })) as CardBlock
}

/** Freelance's columns as Markdown: the offers' lists, how it works numbered, the prices a list (an "email" price a mailto link). */
function pitchCards(en: Pitch, no: Pitch | undefined): { title: [string, string?]; body: [string, string?] }[] {
  const plain = (t: Text | undefined) => markdownOf(t).replace(/[*_]/g, '')
  const list = (items: Text[]) => items.map((x) => `- ${markdownOf(x)}`).join('\n')
  const price = (p: Pitch['pricing'][number], lang: 'en' | 'no') => {
    const note = plain(p.note)
    const cost = ['email', 'e-post', 'epost'].includes(plain(p.price).trim().toLowerCase()) ? `[${ui[lang].email}](mailto:${EMAIL})` : markdownOf(p.price)
    return `- ${markdownOf(p.size)}${note ? ` (${markdownOf(p.note)})` : ''}: ${cost}`
  }
  return [
    ...en.offers.map((o, i) => ({ title: [plain(o.title), no?.offers[i] ? plain(no.offers[i].title) : undefined] as [string, string?], body: [list(o.items), no?.offers[i] ? list(no.offers[i].items) : undefined] as [string, string?] })),
    { title: [ui.en.howItWorks, ui.no.howItWorks], body: [en.how.map((h, i) => `${i + 1}. ${markdownOf(h)}`).join('\n'), no?.how.map((h, i) => `${i + 1}. ${markdownOf(h)}`).join('\n')] },
    { title: [ui.en.pricing, ui.no.pricing], body: [en.pricing.map((p) => price(p, 'en')).join('\n'), no?.pricing.map((p) => price(p, 'no')).join('\n')] },
  ]
}

/**
 * What I do's items and Freelance's columns in the published copy, as plain
 * cards: where those sections' own cards start. The Norwegian words come from
 * the Norwegian page's item in the same place (the lists are the same shape).
 */
export async function copySectionCards(site: string): Promise<SectionCards> {
  const w = { site: webSite(site)!, base: '', onDomain: true }
  const [en, no] = await Promise.all([copyOf(w, 'en'), copyOf(w, 'no')])
  const plain = (t: Text | undefined) => markdownOf(t).replace(/[*_]/g, '')
  return {
    'what-i-do': en.copy.skills.map((k, i) => plainCard(`card-skill-${i + 1}`, plain(k.title), markdownOf(k.body), no.copy.skills[i] ? plain(no.copy.skills[i].title) : undefined, no.copy.skills[i] ? markdownOf(no.copy.skills[i].body) : undefined)),
    freelance: pitchCards(en.copy.pitch, no.copy.pitch).map((c, i) => plainCard(`card-offer-${i + 1}`, c.title[0], c.body[0], c.title[1], c.body[1])),
  }
}

/** The owner's pins (never NSFW ones), boards and published drawings, for the editor's pickers. */
export async function layoutSources(uid: string, site = 'cc'): Promise<LayoutSources> {
  ownerOnly(uid)
  const [pinRows, boardRows, memberRows, drawings] = await Promise.all([
    db.select().from(pins).where(and(eq(pins.ownerUid, uid), eq(pins.nsfw, false))).orderBy(desc(pins.createdAt)),
    db.select().from(boards).where(eq(boards.ownerUid, uid)).orderBy(sql`lower(${boards.name})`),
    db
      .select({ pinId: pinBoards.pinId, boardId: pinBoards.boardId })
      .from(pinBoards)
      .innerJoin(boards, eq(boards.id, pinBoards.boardId))
      .where(eq(boards.ownerUid, uid)),
    drawingSources(uid),
  ])
  const of = new Map<string, string[]>()
  for (const m of memberRows) of.set(m.pinId, [...(of.get(m.pinId) ?? []), m.boardId])
  const safe = pinRows.map((p) => ({
    id: p.id,
    title: pinLabel(p),
    width: p.width,
    height: p.height,
    animated: p.animated,
    boardIds: of.get(p.id) ?? [],
    thumb: imageSrc(p.id, 'thumb'),
    createdAt: p.createdAt.toISOString(),
  }))
  return {
    pins: safe,
    boards: boardRows.map((b) => {
      const inIt = safe.filter((p) => p.boardIds.includes(b.id))
      return { id: b.id, name: b.name, count: inIt.length, cover: inIt[0]?.thumb ?? null }
    }),
    drawings: drawings.map((d) => ({ ref: d.ref, label: d.label, alt: d.alt, ink: d.pub.ink, aspect: aspectOf(d.pub.width, d.pub.height), thumb: mine(d.pub.files.png), rev: d.pub.rev })),
    copyCards: await copySectionCards(familyOf(site)),
    ...(await copyProjectCards(familyOf(site), new Set(drawings.map((d) => refKey(d.ref)))).then(({ copy, more }) => ({ copyProjects: copy, moreProjects: more }))),
  }
}
