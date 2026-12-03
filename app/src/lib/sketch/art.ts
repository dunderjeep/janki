/**
 * Art for websites: slots, the public gallery, publishing, and what the two
 * public endpoints serve. The contract with the sites is ART-MANIFEST.md.
 *
 * Publishing freezes a copy. A published row holds the scene it was made from
 * and the SVG, PNG and line files, and is never changed afterwards (except
 * `withdrawn_at`), so editing the drawing changes nothing on any site until it
 * is published again, as a new `rev` with new file names.
 *
 * Only the art owner's published things are ever served, and only by the
 * exact path the manifest names. The owner is SKETCH_ART_OWNER (a user id);
 * with it unset, nothing is served at all.
 */
import { and, asc, desc, eq, isNotNull, isNull, max, sql } from 'drizzle-orm'
import { customAlphabet, nanoid } from 'nanoid'
import { db } from '@/db'
import {
  sketchDrawings as drawings,
  sketchGallery as gallery,
  sketchPublished as published,
  sketchSlots as slots,
  type SketchPublished,
  type SketchSlot,
} from '@/db/schema/sketch'
import type { FrozenExt } from '@/db/schema/sites'
import { galleryPinEntries, galleryPinFile, type GalleryPinEntry } from '@/lib/sites/gallery'
import { createDrawing, SketchError } from './store'
import { ArtError, ASPECT_RE, aspectOf, cleanArtSvg, lineSvg, renderPng } from './svgArt'

// ── Names ──────────────────────────────────────────────────────────────────

/** A site key: `cc`, `locazoa`. "gallery" and "files" name other things. */
export const SITE_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/
const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/
const RESERVED_SITES = new Set(['gallery', 'files'])
const galleryId = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 10)
const GALLERY_ID_RE = /^[0-9a-z]{10}$/

export function validSite(site: unknown): site is string {
  return typeof site === 'string' && SITE_RE.test(site) && !RESERVED_SITES.has(site)
}

export function parseSlotKey(key: unknown): { site: string; name: string } {
  const m = typeof key === 'string' ? /^([^/]+)\/([^/]+)$/.exec(key) : null
  if (!m || !validSite(m[1]) || !NAME_RE.test(m[2])) {
    throw new SketchError('A slot key is site/name in lower-case letters, digits and dashes, like cc/hero')
  }
  return { site: m[1], name: m[2] }
}

/** The files of a published revision, as paths under /api/sketch/art/files/. */
export function filesOf(p: Pick<SketchPublished, 'kind' | 'target' | 'rev' | 'line'>) {
  const base = p.kind === 'gallery' ? `gallery/${p.target}.r${p.rev}` : `${p.target}.r${p.rev}`
  return { svg: `${base}.svg`, png: `${base}.png`, line: p.line ? `${base}.line.svg` : null }
}

const FILE_RE = /^(?:(gallery)\/([0-9a-z]{10})|([a-z0-9-]{1,32})\/([a-z0-9-]{1,64}))\.r([1-9]\d{0,6})(\.line\.svg|\.svg|\.png)$/

/** A gallery pin's image (WRITING-AND-PINS.md): gallery/p_<id>.r<rev>.<ext>. */
const PIN_FILE_RE = /^gallery\/(p_[0-9a-z]{10})\.r([1-9]\d{0,6})\.(jpg|png|gif|webp)$/

export type FilePath =
  | { kind: 'slot' | 'gallery'; target: string; rev: number; file: 'svg' | 'png' | 'line' }
  | { kind: 'pin'; target: string; rev: number; file: FrozenExt }

/** A file path from the manifest, or null for anything else. */
export function parseFilePath(path: string): FilePath | null {
  const pin = PIN_FILE_RE.exec(path)
  if (pin) return { kind: 'pin', target: pin[1], rev: Number(pin[2]), file: pin[3] as FrozenExt }
  const m = FILE_RE.exec(path)
  if (!m) return null
  const file = m[6] === '.png' ? 'png' : m[6] === '.svg' ? 'svg' : 'line'
  if (m[1]) return GALLERY_ID_RE.test(m[2]) ? { kind: 'gallery', target: m[2], rev: Number(m[5]), file } : null
  const key = `${m[3]}/${m[4]}`
  try {
    parseSlotKey(key)
  } catch {
    return null
  }
  return { kind: 'slot', target: key, rev: Number(m[5]), file }
}

export const artOwner = (): string | null => process.env.SKETCH_ART_OWNER?.trim() || null

// ── Slots ──────────────────────────────────────────────────────────────────

export interface PublishedView {
  rev: number
  publishedAt: string
  ink: 'mono' | 'color'
  width: number
  height: number
  files: { svg: string; png: string; line: string | null }
}

export interface SlotView {
  id: string
  key: string
  site: string
  label: string
  aspect: string
  alt: string
  sort: number
  drawingId: string | null
  drawingTitle: string | null
  published: PublishedView | null
}

const publishedView = (p: SketchPublished): PublishedView => ({
  rev: p.rev,
  publishedAt: p.publishedAt.toISOString(),
  ink: p.ink,
  width: p.width,
  height: p.height,
  files: filesOf(p),
})

const pubCols = {
  id: published.id,
  kind: published.kind,
  target: published.target,
  rev: published.rev,
  line: published.line,
  ink: published.ink,
  width: published.width,
  height: published.height,
  publishedAt: published.publishedAt,
}
type PubRow = Pick<SketchPublished, keyof typeof pubCols>
const pubView = (p: PubRow | null): PublishedView | null => (p?.id ? publishedView(p as SketchPublished) : null)

export async function listSlots(uid: string, site?: string): Promise<SlotView[]> {
  const rows = await db
    .select({ slot: slots, drawingTitle: drawings.title, pub: pubCols })
    .from(slots)
    .leftJoin(drawings, eq(drawings.id, slots.drawingId))
    .leftJoin(published, and(eq(published.id, slots.publishedId), isNull(published.withdrawnAt)))
    .where(site ? and(eq(slots.ownerUid, uid), eq(slots.site, site)) : eq(slots.ownerUid, uid))
    .orderBy(asc(slots.site), asc(slots.sort), asc(slots.key))
  return rows.map(({ slot, drawingTitle, pub }) => ({
    id: slot.id,
    key: slot.key,
    site: slot.site,
    label: slot.label,
    aspect: slot.aspect,
    alt: slot.alt,
    sort: slot.sort,
    drawingId: slot.drawingId,
    drawingTitle: drawingTitle ?? null,
    published: pubView(pub as PubRow | null),
  }))
}

function cleanText(v: unknown, max: number, what: string, required = false): string {
  const t = typeof v === 'string' ? v.trim().slice(0, max) : ''
  if (required && !t) throw new SketchError(`A ${what} is needed`)
  return t
}

function cleanAspect(v: unknown): string {
  const m = typeof v === 'string' ? ASPECT_RE.exec(v.trim()) : null
  if (!m) throw new SketchError('An aspect is W:H in whole numbers, like 4:5 or 16:9')
  return `${m[1]}:${m[2]}`
}

/** Adds a slot, or (same key) updates its label, aspect, alt and sort. Idempotent. */
export async function upsertSlot(
  uid: string,
  input: { key?: unknown; label?: unknown; aspect?: unknown; alt?: unknown; sort?: unknown },
): Promise<SlotView> {
  const { site } = parseSlotKey(input.key)
  const key = input.key as string
  const values = {
    ownerUid: uid,
    key,
    site,
    label: cleanText(input.label, 200, 'label', true),
    aspect: cleanAspect(input.aspect),
    alt: cleanText(input.alt, 500, 'alt'),
    sort: Number.isInteger(input.sort) ? (input.sort as number) : 0,
  }
  await db
    .insert(slots)
    .values(values)
    .onConflictDoUpdate({
      target: [slots.ownerUid, slots.key],
      set: { label: values.label, aspect: values.aspect, alt: values.alt, sort: values.sort, updatedAt: new Date() },
    })
  return (await listSlots(uid, site)).find((s) => s.key === key)!
}

async function slotRow(uid: string, id: string): Promise<SketchSlot> {
  const [row] = await db.select().from(slots).where(and(eq(slots.id, id), eq(slots.ownerUid, uid)))
  if (!row) throw new SketchError('No such slot', 404)
  return row
}

/** Changes a slot's label or alt text. Its key and aspect are what sites rely on, so they stay. */
export async function updateSlot(uid: string, id: string, patch: { label?: unknown; alt?: unknown }): Promise<SlotView> {
  const row = await slotRow(uid, id)
  const set: Partial<SketchSlot> = { updatedAt: new Date() }
  if (patch.label !== undefined) set.label = cleanText(patch.label, 200, 'label', true)
  if (patch.alt !== undefined) set.alt = cleanText(patch.alt, 500, 'alt')
  await db.update(slots).set(set).where(eq(slots.id, row.id))
  return (await listSlots(uid, row.site)).find((s) => s.id === id)!
}

/** The size of the frame a new drawing for a slot gets: the long side is 1200. */
export function frameSize(aspect: string): { width: number; height: number } {
  const [w, h] = cleanAspect(aspect).split(':').map(Number)
  return w >= h ? { width: 1200, height: Math.round((1200 * h) / w) } : { width: Math.round((1200 * w) / h), height: 1200 }
}

/** A scene holding just a frame at the slot's aspect, named after the slot. */
export function slotScene(slot: Pick<SketchSlot, 'key' | 'aspect'>) {
  const { width, height } = frameSize(slot.aspect)
  const seed = Math.floor(Math.random() * 2 ** 31)
  return {
    elements: [
      {
        id: nanoid(),
        type: 'frame',
        x: 0,
        y: 0,
        width,
        height,
        angle: 0,
        strokeColor: '#bbb',
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: 2,
        strokeStyle: 'solid',
        roughness: 0,
        opacity: 100,
        groupIds: [],
        frameId: null,
        index: 'a0',
        roundness: null,
        seed,
        version: 1,
        versionNonce: seed,
        isDeleted: false,
        boundElements: null,
        updated: Date.now(),
        link: null,
        locked: false,
        name: slot.key,
      },
    ],
    appState: {},
    files: {},
  }
}

/** A new drawing for the slot (a frame at its aspect), linked to it; or the one it already has. */
export async function drawForSlot(uid: string, slotId: string): Promise<{ drawingId: string }> {
  const slot = await slotRow(uid, slotId)
  if (slot.drawingId) {
    const [d] = await db.select({ id: drawings.id }).from(drawings).where(and(eq(drawings.id, slot.drawingId), eq(drawings.ownerUid, uid)))
    if (d) return { drawingId: d.id }
  }
  const made = await createDrawing(uid, slot.label, slotScene(slot))
  await db.update(slots).set({ drawingId: made.id, updatedAt: new Date() }).where(eq(slots.id, slot.id))
  return { drawingId: made.id }
}

/** Empties a slot: sites show the dashed box again, and its files stop being served. */
export async function clearSlot(uid: string, slotId: string): Promise<SlotView> {
  const slot = await slotRow(uid, slotId)
  await db.transaction(async (tx) => {
    await tx.update(slots).set({ publishedId: null, updatedAt: new Date() }).where(eq(slots.id, slot.id))
    await tx
      .update(published)
      .set({ withdrawnAt: new Date() })
      .where(and(eq(published.ownerUid, uid), eq(published.kind, 'slot'), eq(published.target, slot.key), isNull(published.withdrawnAt)))
  })
  return (await listSlots(uid, slot.site)).find((s) => s.id === slotId)!
}

// ── Gallery ────────────────────────────────────────────────────────────────

export interface GalleryView {
  id: string
  drawingId: string
  title: string
  caption: string
  alt: string
  aspect: string | null
  published: PublishedView | null
}

export async function listGallery(uid: string): Promise<GalleryView[]> {
  const rows = await db
    .select({ g: gallery, pub: pubCols })
    .from(gallery)
    .leftJoin(published, and(eq(published.id, gallery.publishedId), isNull(published.withdrawnAt)))
    .where(eq(gallery.ownerUid, uid))
    .orderBy(desc(sql`coalesce(${published.publishedAt}, ${gallery.createdAt})`))
  return rows.map(({ g, pub }) => {
    const p = pubView(pub as PubRow | null)
    return {
      id: g.id,
      drawingId: g.drawingId,
      title: g.title,
      caption: g.caption,
      alt: g.alt,
      aspect: p ? aspectOf(p.width, p.height) : null,
      published: p,
    }
  })
}

export async function galleryFor(uid: string, drawingId: string): Promise<GalleryView | null> {
  return (await listGallery(uid)).find((g) => g.drawingId === drawingId) ?? null
}

/** Makes a public drawing private again: off the gallery, and its files stop being served. */
export async function withdrawDrawingGallery(uid: string, drawingId: string): Promise<void> {
  const [g] = await db.select().from(gallery).where(and(eq(gallery.drawingId, drawingId), eq(gallery.ownerUid, uid)))
  if (!g) return
  await db.transaction(async (tx) => {
    await tx
      .update(published)
      .set({ withdrawnAt: new Date() })
      .where(and(eq(published.ownerUid, uid), eq(published.kind, 'gallery'), eq(published.target, g.id), isNull(published.withdrawnAt)))
    await tx.delete(gallery).where(eq(gallery.id, g.id))
  })
}

// ── Publishing ─────────────────────────────────────────────────────────────

type Target = { slotId: string } | { gallery: { title?: unknown; caption?: unknown; alt?: unknown } }

export interface PublishInput {
  /** The drawing's version the SVG was made from; anything else is refused (save first). */
  version?: unknown
  /** Excalidraw's SVG export of the drawing (or of its frame). */
  svg?: unknown
  /** The export's top-left corner in scene units, for lining up the centre lines. */
  origin?: unknown
  /** The frame that was exported, if one was. */
  frameId?: unknown
  /** Alt text for a slot (it is kept on the slot). */
  alt?: unknown
}

export interface PublishResult {
  rev: number
  ink: 'mono' | 'color'
  files: { svg: string; png: string; line: string | null }
  /** Set when the art's shape is not the slot's. */
  warning?: string
}

interface SceneElement {
  id?: string
  type?: string
  isDeleted?: boolean
  x?: number
  y?: number
  width?: number
  height?: number
}

function readOrigin(v: unknown): { x: number; y: number } {
  const o = v as { x?: unknown; y?: unknown } | null
  if (!o || typeof o.x !== 'number' || typeof o.y !== 'number' || !Number.isFinite(o.x) || !Number.isFinite(o.y)) {
    throw new SketchError('The export has no origin')
  }
  return { x: o.x, y: o.y }
}

export async function publish(uid: string, drawingId: string, input: PublishInput, target: Target): Promise<PublishResult> {
  const [row] = await db.select().from(drawings).where(and(eq(drawings.id, drawingId), eq(drawings.ownerUid, uid)))
  if (!row) throw new SketchError('Not found', 404)
  if (input.version !== row.version) {
    throw new SketchError('The drawing changed since this was made; save it and publish again', 409)
  }
  let art
  try {
    art = cleanArtSvg(input.svg)
  } catch (err) {
    if (err instanceof ArtError) throw new SketchError(err.message, err.status)
    throw err
  }

  const elements = ((row.scene as { elements?: unknown })?.elements ?? []) as SceneElement[]
  let origin = readOrigin(input.origin)
  let clip: { x: number; y: number; width: number; height: number } | null = null
  if (input.frameId != null) {
    const f = elements.find((e) => e && e.id === input.frameId && !e.isDeleted && (e.type === 'frame' || e.type === 'magicframe'))
    if (!f) throw new SketchError('That frame is not in the saved drawing')
    clip = { x: f.x ?? 0, y: f.y ?? 0, width: f.width ?? 0, height: f.height ?? 0 }
    origin = { x: clip.x, y: clip.y }
  }
  const line = lineSvg(elements, origin, art.width, art.height, clip)
  const png = await renderPng(art.colored)

  let slot: SketchSlot | null = null
  let gEntry: { id: string; title: string; caption: string; alt: string } | null = null
  if ('slotId' in target) {
    slot = await slotRow(uid, target.slotId)
  } else {
    const [g] = await db.select().from(gallery).where(and(eq(gallery.drawingId, drawingId), eq(gallery.ownerUid, uid)))
    gEntry = {
      id: g?.id ?? galleryId(),
      title: cleanText(target.gallery.title ?? g?.title ?? row.title, 200, 'title', true),
      caption: cleanText(target.gallery.caption ?? g?.caption, 1000, 'caption'),
      alt: cleanText(target.gallery.alt ?? g?.alt, 500, 'alt'),
    }
  }
  const kind = slot ? 'slot' : 'gallery'
  const key = slot ? slot.key : gEntry!.id

  const result = await db.transaction(async (tx) => {
    // One publish of a target at a time, so two never take the same rev.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`sketch-art:${uid}:${kind}:${key}`}))`)
    const [{ last }] = await tx
      .select({ last: max(published.rev) })
      .from(published)
      .where(and(eq(published.ownerUid, uid), eq(published.kind, kind), eq(published.target, key)))
    const rev = (last ?? 0) + 1
    const [pub] = await tx
      .insert(published)
      .values({
        ownerUid: uid,
        drawingId,
        kind,
        target: key,
        rev,
        scene: row.scene,
        svg: art.svg,
        png,
        line,
        ink: art.ink,
        width: art.width,
        height: art.height,
      })
      .returning()
    if (slot) {
      const set: Partial<SketchSlot> = { publishedId: pub.id, drawingId, updatedAt: new Date() }
      if (input.alt !== undefined) set.alt = cleanText(input.alt, 500, 'alt')
      await tx.update(slots).set(set).where(eq(slots.id, slot.id))
    } else {
      const g = gEntry!
      await tx
        .insert(gallery)
        .values({ id: g.id, ownerUid: uid, drawingId, title: g.title, caption: g.caption, alt: g.alt, publishedId: pub.id })
        .onConflictDoUpdate({
          target: gallery.drawingId,
          set: { title: g.title, caption: g.caption, alt: g.alt, publishedId: pub.id, updatedAt: new Date() },
        })
    }
    return pub
  })

  const out: PublishResult = { rev: result.rev, ink: result.ink, files: filesOf(result) }
  if (slot) {
    const want = slot.aspect.split(':').map(Number)
    const ratio = art.width / art.height / (want[0] / want[1])
    if (Math.abs(ratio - 1) > 0.02) out.warning = `The art is ${aspectOf(art.width, art.height)}, not the slot's ${slot.aspect}; sites will fit it inside the box`
  }
  return out
}

/** Updates a public drawing's title, caption or alt without publishing new art. */
export async function updateGalleryText(uid: string, drawingId: string, patch: { title?: unknown; caption?: unknown; alt?: unknown }) {
  const [g] = await db.select().from(gallery).where(and(eq(gallery.drawingId, drawingId), eq(gallery.ownerUid, uid)))
  if (!g) throw new SketchError('This drawing is not public', 404)
  const set: Record<string, unknown> = { updatedAt: new Date() }
  if (patch.title !== undefined) set.title = cleanText(patch.title, 200, 'title', true)
  if (patch.caption !== undefined) set.caption = cleanText(patch.caption, 1000, 'caption')
  if (patch.alt !== undefined) set.alt = cleanText(patch.alt, 500, 'alt')
  await db.update(gallery).set(set).where(eq(gallery.id, g.id))
  return galleryFor(uid, drawingId)
}

/** Where a drawing is published: its slots and its gallery entry. */
export async function publicationsOf(uid: string, drawingId: string) {
  const all = await listSlots(uid)
  return {
    slots: all,
    linked: all.filter((s) => s.drawingId === drawingId).map((s) => s.id),
    gallery: await galleryFor(uid, drawingId),
  }
}

// ── What the public endpoints serve ────────────────────────────────────────

export type ManifestSlot =
  | { key: string; label: string; aspect: string; status: 'empty' }
  | {
      key: string
      label: string
      aspect: string
      status: 'published'
      rev: number
      publishedAt: string
      alt: string
      ink: 'mono' | 'color'
      files: { svg: string; png: string; line: string | null }
    }

/** A drawing in the gallery. Pins join the same list with their own `kind` (WRITING-AND-PINS.md). */
export interface ManifestDrawing {
  kind: 'drawing'
  id: string
  title: string
  caption: string
  aspect: string
  rev: number
  publishedAt: string
  alt: string
  ink: 'mono' | 'color'
  files: { svg: string; png: string; line: string | null }
}

export type ManifestGallery = ManifestDrawing | GalleryPinEntry

export interface Manifest {
  version: 1
  site: string
  generatedAt: string
  slots: ManifestSlot[]
  gallery: ManifestGallery[]
}

/** The site's manifest, or null when there is no art owner or the site has no slots. */
export async function manifestFor(site: string, now = new Date()): Promise<Manifest | null> {
  const owner = artOwner()
  if (!owner || !validSite(site)) return null
  const s = await listSlots(owner, site)
  if (!s.length) return null
  const g = (await listGallery(owner)).filter((x) => x.published)
  const drawn = g.map((x): ManifestDrawing => ({
    kind: 'drawing',
    id: x.id,
    title: x.title,
    caption: x.caption,
    aspect: x.aspect!,
    rev: x.published!.rev,
    publishedAt: x.published!.publishedAt,
    alt: x.alt || x.title,
    ink: x.published!.ink,
    files: x.published!.files,
  }))
  // Drawings and pins together, newest first.
  const gallery: ManifestGallery[] = [...drawn, ...(await galleryPinEntries(owner))].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
  )
  return {
    version: 1,
    site,
    generatedAt: now.toISOString(),
    slots: s.map((x): ManifestSlot =>
      x.published
        ? {
            key: x.key,
            label: x.label,
            aspect: x.aspect,
            status: 'published',
            rev: x.published.rev,
            publishedAt: x.published.publishedAt,
            alt: x.alt || x.label,
            ink: x.published.ink,
            files: x.published.files,
          }
        : { key: x.key, label: x.label, aspect: x.aspect, status: 'empty' },
    ),
    gallery,
  }
}

export type ArtFileType = 'svg' | 'png' | FrozenExt

/** One published file by its manifest path, or null (for every reason alike). */
export async function artFile(path: string, owner = artOwner()): Promise<{ type: ArtFileType; body: string | Buffer } | null> {
  const p = parseFilePath(path)
  if (!owner || !p) return null
  if (p.kind === 'pin') {
    const image = await galleryPinFile(owner, p.target, p.rev, p.file)
    return image ? { type: p.file, body: image } : null
  }
  const [row] = await db
    .select({ svg: published.svg, png: published.png, line: published.line })
    .from(published)
    .where(
      and(
        eq(published.ownerUid, owner),
        eq(published.kind, p.kind),
        eq(published.target, p.target),
        eq(published.rev, p.rev),
        isNull(published.withdrawnAt),
        p.file === 'line' ? isNotNull(published.line) : undefined,
      ),
    )
  if (!row) return null
  if (p.file === 'png') return { type: 'png', body: row.png }
  return { type: 'svg', body: p.file === 'line' ? row.line! : row.svg }
}
