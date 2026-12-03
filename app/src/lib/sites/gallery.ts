/**
 * Gallery pins: a Porcupin pin published to the gallery of the art manifest
 * (WRITING-AND-PINS.md, ART-MANIFEST.md). Publishing freezes a rev: the pin's
 * picture re-encoded without metadata (GIFs kept, up to 8 MB), its title,
 * caption and link. Nothing frozen is changed afterwards except
 * `withdrawn_at`; Unpublish withdraws every rev. NSFW pins are never published,
 * and a link is only ever http or https.
 *
 * Only the art owner's pins reach a manifest (SKETCH_ART_OWNER, as for drawings).
 */
import { and, desc, eq, isNotNull, isNull, max, sql } from 'drizzle-orm'
import { customAlphabet } from 'nanoid'
import { db } from '@/db'
import { porcupinPins as pins } from '@/db/schema/porcupin'
import { sitesPublishedPins as published, type FrozenExt, type GalleryPinKind } from '@/db/schema/sites'
import { readImage } from '@/lib/porcupin/images'
import { PorcupinError } from '@/lib/porcupin/store'
import { youtubeId } from '@/lib/porcupin/types'
import { FreezeError, freezeImage, type Frozen } from './freeze'

const publicId = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 10)
export const PIN_PUBLIC_RE = /^p_[0-9a-z]{10}$/

/** A source that is the picture itself, rather than a page it came from. */
const IMAGE_PATH = /\.(jpe?g|png|gif|webp|avif)$/i

export interface PinSource {
  /** What the pin can be shown as; the first is what it is by default. */
  kinds: GalleryPinKind[]
  url: string | null
  youtubeId: string | null
  host: string | null
}

/**
 * What a pin is in the gallery. A YouTube source makes a video; a web page
 * makes a link (or, if asked, a photo); no source, a janki path or a source
 * that is an image file makes a photo. Any other kind of link is refused.
 */
export function sourceOf(sourceUrl: string | null): PinSource {
  const yt = youtubeId(sourceUrl)
  if (yt) return { kinds: ['video'], url: `https://www.youtube.com/watch?v=${yt}`, youtubeId: yt, host: 'youtube.com' }
  if (!sourceUrl || /^\/(?!\/)/.test(sourceUrl)) return { kinds: ['photo'], url: null, youtubeId: null, host: null }
  let u: URL
  try {
    u = new URL(sourceUrl)
  } catch {
    throw new PorcupinError('Its link is not a web address, so it cannot be published', 422)
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new PorcupinError('Its link is not http or https, so it cannot be published', 422)
  }
  const host = u.hostname.replace(/^www\./, '')
  return { kinds: IMAGE_PATH.test(u.pathname) ? ['photo', 'link'] : ['link', 'photo'], url: u.href, youtubeId: null, host }
}

export interface PinGalleryPub {
  publicId: string
  rev: number
  publishedAt: string
  kind: GalleryPinKind
  title: string
  caption: string
}

export interface PinGalleryState {
  /** The current rev, or null when it is not in the gallery. */
  published: PinGalleryPub | null
  /** What the form starts with: the last published text, else the pin's own. */
  title: string
  caption: string
  kinds: GalleryPinKind[]
  /** Why it cannot be published, when it cannot. */
  refusal: string | null
}

async function ownedPin(uid: string, pinId: string) {
  const [pin] = await db.select().from(pins).where(and(eq(pins.id, pinId), eq(pins.ownerUid, uid)))
  if (!pin) throw new PorcupinError('Not found', 404)
  return pin
}

const NSFW = 'NSFW pins are never published to the gallery. Unmark it first if it is safe to show'

export async function pinGallery(uid: string, pinId: string): Promise<PinGalleryState> {
  const pin = await ownedPin(uid, pinId)
  const [last] = await db
    .select()
    .from(published)
    .where(and(eq(published.ownerUid, uid), eq(published.pinId, pin.id)))
    .orderBy(desc(published.rev))
    .limit(1)
  let kinds: GalleryPinKind[] = []
  let refusal: string | null = pin.nsfw ? NSFW : null
  try {
    kinds = sourceOf(pin.sourceUrl).kinds
  } catch (err) {
    if (!(err instanceof PorcupinError)) throw err
    refusal ??= err.message
  }
  return {
    published:
      last && !last.withdrawnAt
        ? { publicId: last.publicId, rev: last.rev, publishedAt: last.publishedAt.toISOString(), kind: last.kind, title: last.title, caption: last.caption }
        : null,
    title: last?.title ?? pin.title ?? '',
    caption: last?.caption ?? pin.description ?? '',
    kinds,
    refusal,
  }
}

function cleanText(v: unknown, maxLen: number, what: string): string | null {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string') throw new PorcupinError(`The ${what} must be text`)
  const t = v.trim()
  if (t.length > maxLen) throw new PorcupinError(`The ${what} is longer than ${maxLen} characters`)
  return t
}

/** Freezes the pin as its next rev in the gallery (the first rev puts it there). */
export async function publishPin(uid: string, pinId: string, input: { title?: unknown; caption?: unknown; as?: unknown }): Promise<PinGalleryState> {
  const pin = await ownedPin(uid, pinId)
  if (pin.nsfw) throw new PorcupinError(NSFW, 422)
  const src = sourceOf(pin.sourceUrl)
  if (input.as !== undefined && input.as !== null && !src.kinds.includes(input.as as GalleryPinKind)) {
    throw new PorcupinError(`This pin can be shown as ${src.kinds.join(' or ')}`)
  }
  const kind = (input.as as GalleryPinKind | undefined) ?? src.kinds[0]
  const state = await pinGallery(uid, pin.id)
  const title = cleanText(input.title, 200, 'title') ?? state.title.trim()
  const caption = cleanText(input.caption, 1000, 'caption') ?? state.caption.trim()

  let image: Frozen | null = null
  try {
    image = await freezeImage(await readImage(pin.storageKey), 'Its picture')
  } catch (err) {
    // A link card can go without its picture; a photo or a video cannot.
    if (!(err instanceof FreezeError) || kind !== 'link') {
      if (err instanceof FreezeError) throw new PorcupinError(err.message, 422)
      throw err
    }
  }

  await db.transaction(async (tx) => {
    // One publish of a pin at a time, so two never take the same rev.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`site-pins:${uid}:${pin.id}`}))`)
    const [had] = await tx
      .select({ publicId: published.publicId })
      .from(published)
      .where(and(eq(published.ownerUid, uid), eq(published.pinId, pin.id)))
      .orderBy(desc(published.rev))
      .limit(1)
    const id = had?.publicId ?? `p_${publicId()}`
    const [{ last }] = await tx
      .select({ last: max(published.rev) })
      .from(published)
      .where(and(eq(published.ownerUid, uid), eq(published.publicId, id)))
    await tx.insert(published).values({
      ownerUid: uid,
      publicId: id,
      pinId: pin.id,
      rev: (last ?? 0) + 1,
      kind,
      title,
      caption,
      alt: (title || caption).slice(0, 500),
      url: kind === 'photo' ? null : src.url,
      youtubeId: kind === 'video' ? src.youtubeId : null,
      host: kind === 'link' ? src.host : null,
      animated: image?.animated ?? false,
      width: image?.width ?? null,
      height: image?.height ?? null,
      image: image?.bytes ?? null,
      imageExt: image?.ext ?? null,
    })
  })
  return pinGallery(uid, pin.id)
}

/** Takes the pin out of the gallery: every rev is withdrawn, and its files stop being served. */
export async function unpublishPin(uid: string, pinId: string): Promise<PinGalleryState> {
  const pin = await ownedPin(uid, pinId)
  await withdrawPin(uid, pin.id)
  return pinGallery(uid, pin.id)
}

/** Also used when a pin is deleted: a deleted pin leaves the gallery. */
export async function withdrawPin(uid: string, pinId: string): Promise<number> {
  const done = await db
    .update(published)
    .set({ withdrawnAt: new Date() })
    .where(and(eq(published.ownerUid, uid), eq(published.pinId, pinId), isNull(published.withdrawnAt)))
    .returning({ id: published.id })
  return done.length
}

// ── What the manifest and the file route serve ─────────────────────────────

interface EntryBase {
  id: string
  rev: number
  publishedAt: string
  title: string
  caption: string
  alt: string
}

export type GalleryPinEntry =
  | (EntryBase & { kind: 'photo'; width: number; height: number; animated: boolean; files: { image: string } })
  | (EntryBase & { kind: 'video'; youtubeId: string; url: string; width: number; height: number; files: { image: string } })
  | (EntryBase & { kind: 'link'; url: string; host: string; width?: number; height?: number; files: { image: string | null } })

export const pinFileName = (id: string, rev: number, ext: FrozenExt) => `gallery/${id}.r${rev}.${ext}`

/** The owner's pins in the gallery, each at its current rev, newest first. */
export async function galleryPinEntries(owner: string): Promise<GalleryPinEntry[]> {
  const rows = await db
    .selectDistinctOn([published.publicId], {
      publicId: published.publicId,
      rev: published.rev,
      kind: published.kind,
      title: published.title,
      caption: published.caption,
      alt: published.alt,
      url: published.url,
      youtubeId: published.youtubeId,
      host: published.host,
      animated: published.animated,
      width: published.width,
      height: published.height,
      imageExt: published.imageExt,
      publishedAt: published.publishedAt,
    })
    .from(published)
    .where(and(eq(published.ownerUid, owner), isNull(published.withdrawnAt)))
    .orderBy(published.publicId, desc(published.rev))
  return rows
    .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())
    .flatMap((r): GalleryPinEntry[] => {
      const base: EntryBase = { id: r.publicId, rev: r.rev, publishedAt: r.publishedAt.toISOString(), title: r.title, caption: r.caption, alt: r.alt || r.title }
      const image = r.imageExt ? pinFileName(r.publicId, r.rev, r.imageExt) : null
      if (r.kind === 'link') {
        if (!r.url || !r.host) return []
        const size = image && r.width && r.height ? { width: r.width, height: r.height } : {}
        return [{ kind: 'link', ...base, url: r.url, host: r.host, ...size, files: { image } }]
      }
      if (!image || !r.width || !r.height) return []
      if (r.kind === 'video') {
        if (!r.youtubeId || !r.url) return []
        return [{ kind: 'video', ...base, youtubeId: r.youtubeId, url: r.url, width: r.width, height: r.height, files: { image } }]
      }
      return [{ kind: 'photo', ...base, width: r.width, height: r.height, animated: r.animated, files: { image } }]
    })
}

/** One pin's frozen image by its manifest name, or null (for every reason alike). */
export async function galleryPinFile(owner: string, id: string, rev: number, ext: FrozenExt): Promise<Buffer | null> {
  if (!PIN_PUBLIC_RE.test(id)) return null
  const [row] = await db
    .select({ image: published.image })
    .from(published)
    .where(
      and(
        eq(published.ownerUid, owner),
        eq(published.publicId, id),
        eq(published.rev, rev),
        eq(published.imageExt, ext),
        isNull(published.withdrawnAt),
        isNotNull(published.image),
      ),
    )
  return row?.image ?? null
}
