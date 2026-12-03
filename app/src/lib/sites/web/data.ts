/**
 * What a site's pages show, read straight from janki's own tables through the
 * same functions the public endpoints use (copyFor, manifestFor, writingFor),
 * so a page shows exactly what a site pulling those endpoints would. For the
 * owner it also gathers the draft and the links to where each thing is made.
 */
import { and, desc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { sbItems as items } from '@/db/schema/scatterbrain'
import { sitesPublishedPins as pins, sitesPublishedWriting as writing } from '@/db/schema/sites'
import { copyFor, sitesOwner } from '@/lib/sites/copy'
import { writingFor } from '@/lib/sites/writing'
import { artOwner, listGallery, listSlots, manifestFor, type ManifestSlot } from '@/lib/sketch/art'
import type { ArtLike } from './Art'
import { cleanGallery, cleanWriting, type Post } from './checks.mjs'
import { draftMarkdown, siteDoc, type SiteDoc } from './cms'
import { pageCopy, type PageCopy } from './content'
import type { GalleryEntry } from './Gallery'
import type { Lang } from './i18n'
import type { OwnerView, OwnTo } from './Owner'
import { parseCopy } from './parse'
import type { Where } from './where'

/** The slots this site asks for, so a slot still renders if the manifest lacks it (from the site's art/manifest.ts). */
const KNOWN: Record<string, [aspect: string, label: string]> = {
  'cc/hero': ['4:5', 'Me, roughly, at a desk'],
  'cc/project-janki': ['16:9', 'janki: a personal operating system'],
  'cc/project-joblowski': ['16:9', 'Joblowski: job search'],
  'cc/project-nutrilabel': ['16:9', 'NutriLabel: nutrition labels'],
  'cc/project-specify': ['16:9', 'Specify migration kit'],
  'cc/contact': ['3:2', 'A doodle by the email address'],
  'cc/404': ['3:2', 'Lost page doodle'],
}

export type SlotLookup = (key: string) => ArtLike & { key: string }

function slotLookup(slots: ManifestSlot[]): SlotLookup {
  return (key) => {
    const s = slots.find((x) => x.key === key)
    if (s?.status === 'published') return { key, label: s.label, aspect: s.aspect, published: true, alt: s.alt, ink: s.ink, files: s.files }
    if (s) return { key, label: s.label, aspect: s.aspect, published: false }
    const [aspect, label] = KNOWN[key] ?? ['1:1', key]
    return { key, label, aspect, published: false }
  }
}

/** The art manifest's slots and the gallery entries the page can show (as the site's galleryEntries kept them). */
export async function artOf(w: Where): Promise<{ slot: SlotLookup; gallery: GalleryEntry[] }> {
  const m = await manifestFor(w.site.art)
  const gallery = (cleanGallery(m?.gallery ?? []) as unknown as GalleryEntry[]).filter((e) => {
    if (e.kind !== undefined && e.kind !== 'drawing') return true // a pin, already checked
    return typeof e.id === 'string' && typeof e.files?.svg === 'string'
  })
  return { slot: slotLookup(m?.slots ?? []), gallery }
}

/** A language's posts, newest first, as the site's checks keep them. */
export async function postsOf(w: Where, lang: Lang): Promise<Post[]> {
  const site = w.site.copy[lang]
  const feed = await writingFor(site)
  return feed ? cleanWriting(feed, site).posts : []
}

/** The page's words: the published copy, or for the owner's Draft the doc's saved text. */
export async function copyOf(w: Where, lang: Lang, draft?: { uid: string; doc: SiteDoc | null }): Promise<{ copy: PageCopy; markdown: string | null }> {
  const site = w.site.copy[lang]
  const markdown = draft?.doc ? await draftMarkdown(draft.uid, draft.doc) : ((await copyFor(site))?.markdown ?? null)
  return { copy: pageCopy(lang, markdown === null ? {} : parseCopy(markdown, site).copy), markdown }
}

/** Is this signed-in user the sites owner? */
export const isSiteOwner = (uid: string | null | undefined) => !!uid && uid === sitesOwner()

/**
 * The owner's view of a page: the doc behind the copy, whether its draft
 * differs from what is published, and a link from each slot, gallery entry and
 * post to where it is made.
 */
export async function ownerView(uid: string, w: Where, lang: Lang, draft: boolean, hrefs: { published: string; draft: string }): Promise<{ own: OwnerView; doc: SiteDoc | null }> {
  const copySite = w.site.copy[lang]
  const doc = await siteDoc(uid, copySite)
  const differs = doc ? (await draftMarkdown(uid, doc)) !== doc.published : false

  const slots = new Map<string, OwnTo>()
  const gallery = new Map<string, OwnTo>()
  if (artOwner() === uid) {
    for (const s of await listSlots(uid, w.site.art)) {
      slots.set(s.key, s.drawingId ? { href: `/sketch/${s.drawingId}`, label: `${s.key} · Open in Sketch` } : { href: '/sketch/slots', label: `${s.key} · Draw in Sketch`, draw: s.id })
    }
    for (const g of await listGallery(uid)) if (g.published) gallery.set(g.id, { href: `/sketch/${g.drawingId}`, label: 'Open in Sketch' })
  }
  const pinRows = await db
    .selectDistinctOn([pins.publicId], { publicId: pins.publicId, pinId: pins.pinId })
    .from(pins)
    .where(and(eq(pins.ownerUid, uid), isNull(pins.withdrawnAt)))
    .orderBy(pins.publicId, desc(pins.rev))
  for (const p of pinRows) if (p.pinId) gallery.set(p.publicId, { href: `/porcupin?pin=${encodeURIComponent(p.pinId)}`, label: 'Open in Porcupin' })

  const posts = new Map<string, OwnTo>()
  const postRows = await db
    .selectDistinctOn([writing.slug], { slug: writing.slug, itemId: items.id, workId: items.workId })
    .from(writing)
    .leftJoin(items, eq(items.id, writing.sourceItemId))
    .where(and(eq(writing.ownerUid, uid), eq(writing.site, copySite), isNull(writing.withdrawnAt)))
    .orderBy(writing.slug, desc(writing.rev))
  for (const p of postRows) {
    if (p.itemId && p.workId) posts.set(p.slug, { href: `/scatterbrain/${p.workId}`, label: 'Open in Scatterbrain', item: { workId: p.workId, id: p.itemId } })
  }

  return {
    doc,
    own: {
      draft,
      copySite,
      doc: doc ? { id: doc.id, title: doc.title, workId: doc.workId, rev: doc.rev, publishedAt: doc.publishedAt } : null,
      draftDiffers: differs,
      publishedHref: hrefs.published,
      draftHref: hrefs.draft,
      slots,
      gallery,
      posts,
    },
  }
}
