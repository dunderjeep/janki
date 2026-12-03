/**
 * Writing pages: a Scatterbrain item published as its own page on a website.
 * The contract with the sites is WRITING-AND-PINS.md, next to this file.
 *
 * Publishing freezes a rev: the item's saved Markdown (Org-only lines left
 * out) and copies of its attached images, which are re-encoded without any
 * metadata. Nothing frozen is changed afterwards except `withdrawn_at`; a
 * post's address (its slug) is made at the first publish and kept for every
 * rev, even when the item is renamed. Unpublishing withdraws every rev.
 *
 * Only the sites owner's posts are served (SITES_OWNER, else SKETCH_ART_OWNER),
 * and only by the exact names writing.json gives.
 */
import { and, asc, desc, eq, inArray, isNull, max, min, sql } from 'drizzle-orm'
import { db } from '@/db'
import { porcupinPins as pins } from '@/db/schema/porcupin'
import { sbAttachments as attachments, sbItems as items, sbWorks as works } from '@/db/schema/scatterbrain'
import {
  sitesPublishedCopy as copies,
  sitesPublishedWriting as posts,
  sitesPublishedWritingFiles as postFiles,
  type FrozenExt,
} from '@/db/schema/sites'
import { ChainError } from '@/lib/chains/errors'
import { readImage } from '@/lib/porcupin/images'
import { PorcupinError } from '@/lib/porcupin/store'
import { countWords } from '@/lib/scatterbrain/orgMarkdown'
import { readBody } from '@/lib/scatterbrain/store'
import { MAX_MARKDOWN, publishable, sitesOwner, validSite } from './copy'
import { FreezeError, freezeImage, type Frozen } from './freeze'
import { freeSlug, MAX_SLUG, slugify, validSlug } from './slug'

export const MAX_SUMMARY = 300
export const MAX_IMAGES = 40
/** The sites the publish form suggests before any have been used. */
const DEFAULT_SITES = ['cc', 'cc-no']

const BAD_SITE = 'A site key is lower-case letters, digits and dashes, up to 32 (like cc)'

/** Where an item is published as writing: "Published to cc as /writing/<slug>, rev N". */
export interface WritingPub {
  site: string
  slug: string
  rev: number
  summary: string
  publishedAt: string
  firstPublishedAt: string
  /** False once unpublished: the slug is still this item's if it is published again. */
  live: boolean
}

export interface ItemWriting {
  /** Known site keys, for the form's list. */
  sites: string[]
  /** The slug the title makes (before uniqueness on a site). */
  suggested: string
  posts: WritingPub[]
}

export const fileName = (slug: string, rev: number, n: number, ext: FrozenExt) => `writing/${slug}.r${rev}.${n}.${ext}`

/** Words as a reader counts them: image marks are not words. */
export const wordsOf = (markdown: string) => countWords(markdown.replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, ' '))

async function ownedItem(uid: string, itemId: unknown) {
  if (typeof itemId !== 'string' || !itemId) throw new ChainError('Which item?')
  const [item] = await db
    .select({ id: items.id, title: items.title })
    .from(items)
    .innerJoin(works, eq(works.id, items.workId))
    .where(and(eq(items.id, itemId), eq(works.ownerUid, uid)))
  if (!item) throw new ChainError('No such item', 404)
  return item
}

/** The newest rev of each of this item's posts, one per site, withdrawn or not. */
async function itemPosts(uid: string, itemId: string): Promise<WritingPub[]> {
  const rows = await db
    .selectDistinctOn([posts.site], {
      site: posts.site,
      slug: posts.slug,
      rev: posts.rev,
      summary: posts.summary,
      publishedAt: posts.publishedAt,
      withdrawnAt: posts.withdrawnAt,
    })
    .from(posts)
    .where(and(eq(posts.ownerUid, uid), eq(posts.sourceItemId, itemId)))
    .orderBy(posts.site, desc(posts.rev))
  if (!rows.length) return []
  const firsts = await db
    .select({ site: posts.site, slug: posts.slug, first: min(posts.publishedAt) })
    .from(posts)
    .where(and(eq(posts.ownerUid, uid), inArray(posts.site, rows.map((r) => r.site))))
    .groupBy(posts.site, posts.slug)
  const firstOf = new Map(firsts.map((f) => [`${f.site}/${f.slug}`, f.first]))
  return rows.map((r) => ({
    site: r.site,
    slug: r.slug,
    rev: r.rev,
    summary: r.summary,
    publishedAt: r.publishedAt.toISOString(),
    firstPublishedAt: (firstOf.get(`${r.site}/${r.slug}`) ?? r.publishedAt).toISOString(),
    live: !r.withdrawnAt,
  }))
}

/** What the publish form shows for an item. */
export async function writingOfItem(uid: string, itemId: unknown): Promise<ItemWriting> {
  const item = await ownedItem(uid, itemId)
  const [used, copied] = await Promise.all([
    db.selectDistinct({ site: posts.site }).from(posts).where(eq(posts.ownerUid, uid)),
    db.selectDistinct({ site: copies.site }).from(copies).where(eq(copies.ownerUid, uid)),
  ])
  const sites = [...new Set([...DEFAULT_SITES, ...used.map((r) => r.site), ...copied.map((r) => r.site)])].sort()
  return { sites, suggested: slugify(item.title), posts: await itemPosts(uid, item.id) }
}

function cleanSummary(v: unknown): string {
  if (v == null) return ''
  if (typeof v !== 'string') throw new ChainError('The summary must be text')
  const s = v.replace(/\s+/g, ' ').trim()
  if (s.length > MAX_SUMMARY) throw new ChainError(`The summary is one sentence: at most ${MAX_SUMMARY} characters`)
  return s
}

interface FrozenImage extends Frozen {
  n: number
  alt: string
  caption: string
  pinId: string
}

/** The item's attachments, in their order, as frozen copies. NSFW pins are refused. */
async function freezeImages(uid: string, itemId: string): Promise<FrozenImage[]> {
  const rows = await db
    .select({
      pinId: pins.id,
      storageKey: pins.storageKey,
      title: pins.title,
      filename: pins.filename,
      nsfw: pins.nsfw,
      caption: attachments.caption,
    })
    .from(attachments)
    .innerJoin(pins, eq(pins.id, attachments.pinId))
    .where(and(eq(attachments.itemId, itemId), eq(pins.ownerUid, uid)))
    .orderBy(asc(attachments.position), asc(attachments.createdAt))
  if (rows.length > MAX_IMAGES) throw new ChainError(`A post can have at most ${MAX_IMAGES} images; this item has ${rows.length}`)
  const out: FrozenImage[] = []
  for (const [i, r] of rows.entries()) {
    const n = i + 1
    const name = `Image ${n} (“${r.title?.trim() || r.filename}”)`
    if (r.nsfw) throw new ChainError(`${name} is marked NSFW, and NSFW pins are never published. Take it off this item, or unmark it in Porcupin`, 422)
    let frozen: Frozen
    try {
      frozen = await freezeImage(await readImage(r.storageKey), name)
    } catch (err) {
      if (err instanceof FreezeError) throw new ChainError(err.message, 422)
      throw err
    }
    const caption = r.caption.trim().slice(0, 1000)
    out.push({ ...frozen, n, pinId: r.pinId, caption, alt: (r.title?.trim() || caption).slice(0, 500) })
  }
  return out
}

/**
 * Freezes the item's saved text and images as the post's next rev on `site`.
 * `slug` is only taken at the first publish; after that the post keeps its own.
 */
export async function publishWriting(
  uid: string,
  site: unknown,
  input: { item?: unknown; summary?: unknown; slug?: unknown },
): Promise<WritingPub> {
  if (!validSite(site)) throw new ChainError(BAD_SITE)
  const item = await ownedItem(uid, input.item)
  const summary = cleanSummary(input.summary)
  const asked = typeof input.slug === 'string' && input.slug.trim() ? input.slug.trim() : null
  if (asked !== null && !validSlug(asked)) {
    throw new ChainError(`An address is lower-case letters, digits and single dashes, up to ${MAX_SLUG} (like code-gardening)`)
  }
  let body
  try {
    body = await readBody(uid, item.id)
  } catch (err) {
    if (err instanceof PorcupinError) throw new ChainError(err.message, err.status)
    throw err
  }
  if (body.missing) throw new ChainError("The item's file is no longer there", 409)
  const markdown = publishable(body.markdown)
  if (!markdown.trim()) throw new ChainError('There is nothing written here yet')
  if (markdown.length > MAX_MARKDOWN) throw new ChainError('This is too long to publish as one page')
  const images = await freezeImages(uid, item.id)

  const row = await db.transaction(async (tx) => {
    // One publish to a site at a time, so two never take the same slug or rev.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`site-writing:${uid}:${site}`}))`)
    const [kept] = await tx
      .select({ slug: posts.slug })
      .from(posts)
      .where(and(eq(posts.ownerUid, uid), eq(posts.site, site), eq(posts.sourceItemId, item.id)))
      .orderBy(desc(posts.rev))
      .limit(1)
    let slug: string
    if (kept) {
      if (asked !== null && asked !== kept.slug) {
        throw new ChainError(`The address is kept once published: this stays /writing/${kept.slug}`, 409)
      }
      slug = kept.slug
    } else {
      const takenRows = await tx.selectDistinct({ slug: posts.slug }).from(posts).where(and(eq(posts.ownerUid, uid), eq(posts.site, site)))
      const taken = new Set(takenRows.map((r) => r.slug))
      if (asked !== null) {
        if (taken.has(asked)) throw new ChainError(`/writing/${asked} is already another post on ${site}; choose another address`, 409)
        slug = asked
      } else slug = freeSlug(slugify(item.title), (s) => taken.has(s))
    }
    const [{ last }] = await tx
      .select({ last: max(posts.rev) })
      .from(posts)
      .where(and(eq(posts.ownerUid, uid), eq(posts.site, site), eq(posts.slug, slug)))
    const [made] = await tx
      .insert(posts)
      .values({ ownerUid: uid, site, slug, rev: (last ?? 0) + 1, sourceItemId: item.id, title: item.title, summary, markdown, words: wordsOf(markdown) })
      .returning()
    if (images.length) {
      await tx.insert(postFiles).values(
        images.map((im) => ({
          writingId: made.id,
          n: im.n,
          ext: im.ext,
          bytes: im.bytes,
          width: im.width,
          height: im.height,
          alt: im.alt,
          caption: im.caption,
          sourcePinId: im.pinId,
        })),
      )
    }
    return made
  })
  return (await itemPosts(uid, item.id)).find((p) => p.site === row.site)!
}

/** Takes a post down: every rev is withdrawn, so nothing older comes back. */
export async function unpublishWriting(uid: string, site: unknown, slug: unknown): Promise<{ site: string; slug: string; withdrawn: number }> {
  if (!validSite(site)) throw new ChainError(BAD_SITE)
  if (!validSlug(slug)) throw new ChainError('Which post?')
  const done = await db
    .update(posts)
    .set({ withdrawnAt: new Date() })
    .where(and(eq(posts.ownerUid, uid), eq(posts.site, site), eq(posts.slug, slug), isNull(posts.withdrawnAt)))
    .returning({ id: posts.id })
  return { site, slug, withdrawn: done.length }
}

// ── What the public endpoints serve ────────────────────────────────────────

export interface WritingImage {
  n: number
  file: string
  width: number
  height: number
  alt: string
  caption: string
}

export interface WritingPost {
  slug: string
  title: string
  summary: string
  rev: number
  firstPublishedAt: string
  publishedAt: string
  markdown: string
  words: number
  images: WritingImage[]
}

export interface WritingFeed {
  version: 1
  site: string
  generatedAt: string
  posts: WritingPost[]
}

/** The site's posts, newest first; null only for a bad key or no owner (both a 404). */
export async function writingFor(site: string, owner = sitesOwner(), now = new Date()): Promise<WritingFeed | null> {
  if (!owner || !validSite(site)) return null
  const current = await db
    .selectDistinctOn([posts.slug], {
      id: posts.id,
      slug: posts.slug,
      rev: posts.rev,
      title: posts.title,
      summary: posts.summary,
      markdown: posts.markdown,
      words: posts.words,
      publishedAt: posts.publishedAt,
    })
    .from(posts)
    .where(and(eq(posts.ownerUid, owner), eq(posts.site, site), isNull(posts.withdrawnAt)))
    .orderBy(posts.slug, desc(posts.rev))
  const out: WritingFeed = { version: 1, site, generatedAt: now.toISOString(), posts: [] }
  if (!current.length) return out
  const [firsts, files] = await Promise.all([
    db
      .select({ slug: posts.slug, first: min(posts.publishedAt) })
      .from(posts)
      .where(and(eq(posts.ownerUid, owner), eq(posts.site, site), inArray(posts.slug, current.map((c) => c.slug))))
      .groupBy(posts.slug),
    db
      .select({ writingId: postFiles.writingId, n: postFiles.n, ext: postFiles.ext, width: postFiles.width, height: postFiles.height, alt: postFiles.alt, caption: postFiles.caption })
      .from(postFiles)
      .where(inArray(postFiles.writingId, current.map((c) => c.id)))
      .orderBy(asc(postFiles.n)),
  ])
  const firstOf = new Map(firsts.map((f) => [f.slug, f.first]))
  out.posts = current
    .map((c): WritingPost => ({
      slug: c.slug,
      title: c.title,
      summary: c.summary,
      rev: c.rev,
      firstPublishedAt: (firstOf.get(c.slug) ?? c.publishedAt).toISOString(),
      publishedAt: c.publishedAt.toISOString(),
      markdown: c.markdown,
      words: c.words,
      images: files
        .filter((f) => f.writingId === c.id)
        .map((f) => ({ n: f.n, file: fileName(c.slug, c.rev, f.n, f.ext), width: f.width, height: f.height, alt: f.alt, caption: f.caption })),
    }))
    .sort((a, b) => b.firstPublishedAt.localeCompare(a.firstPublishedAt) || a.slug.localeCompare(b.slug))
  return out
}

const FILE_RE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.r([1-9]\d{0,6})\.([1-9]\d{0,3})\.(jpg|png|gif|webp)$/

/** A file by the name writing.json gives, `writing/<slug>.r<rev>.<n>.<ext>`, or null for every reason alike. */
export async function writingFile(site: string, segments: string[] | undefined, owner = sitesOwner()): Promise<{ ext: FrozenExt; bytes: Buffer } | null> {
  // Exactly "writing" / name; an encoded slash is not a path separator.
  if (!owner || !validSite(site) || segments?.length !== 2 || segments.some((s) => /[/\\]/.test(s)) || segments[0] !== 'writing') return null
  const m = FILE_RE.exec(segments[1])
  if (!m || m[1].length > MAX_SLUG) return null
  const [, slug, rev, n, ext] = m
  const [row] = await db
    .select({ ext: postFiles.ext, bytes: postFiles.bytes })
    .from(postFiles)
    .innerJoin(posts, eq(posts.id, postFiles.writingId))
    .where(
      and(
        eq(posts.ownerUid, owner),
        eq(posts.site, site),
        eq(posts.slug, slug),
        eq(posts.rev, Number(rev)),
        isNull(posts.withdrawnAt),
        eq(postFiles.n, Number(n)),
        eq(postFiles.ext, ext as FrozenExt),
      ),
    )
  return row ?? null
}
