/**
 * Site copy: a project doc's words, published for a website. The contract
 * with the sites is SITE-COPY.md, next to this file.
 *
 * Publishing freezes a copy: the doc's Markdown at that moment becomes the
 * site's next `rev`, and that row is never changed afterwards (except
 * `withdrawn_at`). Editing the doc changes nothing on the site until it is
 * published again. A site's copy is its newest revision not withdrawn, so
 * publishing another doc to the same site replaces it, and unpublishing
 * withdraws them all (the site gets a 404 and keeps its built-in text).
 *
 * Only the sites owner's copy is ever served: SITES_OWNER (a user id), else
 * SKETCH_ART_OWNER. With neither set, nothing is served at all.
 */
import { and, desc, eq, isNull, max, sql } from 'drizzle-orm'
import { db } from '@/db'
import { sbItems as items, sbWorks as works } from '@/db/schema/scatterbrain'
import { sitesPublishedCopy as copies } from '@/db/schema/sites'
import { ChainError } from '@/lib/chains/errors'
import { readBody } from '@/lib/scatterbrain/store'
import { isHiddenLine } from '@/lib/scatterbrain/orgMarkdown'
import { PorcupinError } from '@/lib/porcupin/store'

/** A site key, as SITE-COPY.md has it: `cc`, `locazoa`. */
export const SITE_RE = /^[a-z0-9-]{1,32}$/
export const validSite = (site: unknown): site is string => typeof site === 'string' && SITE_RE.test(site)

/** Bigger than any page of site copy should ever be. */
export const MAX_MARKDOWN = 200_000

export const sitesOwner = (): string | null => process.env.SITES_OWNER?.trim() || process.env.SKETCH_ART_OWNER?.trim() || null

/** Where a doc is the published copy: "Published to cc, rev 3". */
export interface SitePub {
  site: string
  rev: number
  publishedAt: string
}

/** One of the owner's sites, and the doc it currently shows (if any). */
export interface SiteView {
  site: string
  current: { rev: number; publishedAt: string; title: string; docId: string | null } | null
}

/** The Markdown as published: Org-only lines (kept for the file) left out, line ends made plain. */
export function publishable(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => !isHiddenLine(line))
    .join('\n')
}

/** Each site's current row for an owner: the newest revision not withdrawn. */
function currentRows(uid: string) {
  return db
    .selectDistinctOn([copies.site], {
      site: copies.site,
      rev: copies.rev,
      publishedAt: copies.publishedAt,
      title: copies.title,
      docId: copies.sourceItemId,
    })
    .from(copies)
    .where(and(eq(copies.ownerUid, uid), isNull(copies.withdrawnAt)))
    .orderBy(copies.site, desc(copies.rev))
}

/** For each of these docs, the sites it is currently the copy of. */
export async function sitesOfDocs(uid: string, docIds: string[]): Promise<Map<string, SitePub[]>> {
  const out = new Map<string, SitePub[]>()
  if (!docIds.length) return out
  const wanted = new Set(docIds)
  for (const r of await currentRows(uid)) {
    if (!r.docId || !wanted.has(r.docId)) continue
    const list = out.get(r.docId) ?? []
    list.push({ site: r.site, rev: r.rev, publishedAt: r.publishedAt.toISOString() })
    out.set(r.docId, list)
  }
  return out
}

/** The sites this owner has ever published to, with what each shows now. */
export async function listSites(uid: string): Promise<SiteView[]> {
  const all = await db.selectDistinct({ site: copies.site }).from(copies).where(eq(copies.ownerUid, uid)).orderBy(copies.site)
  const current = new Map((await currentRows(uid)).map((r) => [r.site, r]))
  return all.map(({ site }) => {
    const c = current.get(site)
    return { site, current: c ? { rev: c.rev, publishedAt: c.publishedAt.toISOString(), title: c.title, docId: c.docId } : null }
  })
}

/** Freezes the doc's current text as the site's next revision. */
export async function publishCopy(uid: string, site: unknown, docId: unknown): Promise<SitePub> {
  if (!validSite(site)) throw new ChainError('A site key is lower-case letters, digits and dashes, up to 32 (like cc)')
  if (typeof docId !== 'string' || !docId) throw new ChainError('Which doc?')
  const [item] = await db
    .select({ id: items.id, title: items.title })
    .from(items)
    .innerJoin(works, eq(works.id, items.workId))
    .where(and(eq(items.id, docId), eq(works.ownerUid, uid)))
  if (!item) throw new ChainError('No such doc', 404)
  let body
  try {
    body = await readBody(uid, item.id)
  } catch (err) {
    if (err instanceof PorcupinError) throw new ChainError(err.message, err.status)
    throw err
  }
  if (body.missing) throw new ChainError("The doc's file is no longer there", 409)
  const markdown = publishable(body.markdown)
  if (!markdown.trim()) throw new ChainError('The doc is empty: write something first')
  if (markdown.length > MAX_MARKDOWN) throw new ChainError('The doc is too long to publish as site copy')

  const row = await db.transaction(async (tx) => {
    // One publish of a site at a time, so two never take the same rev.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`site-copy:${uid}:${site}`}))`)
    const [{ last }] = await tx
      .select({ last: max(copies.rev) })
      .from(copies)
      .where(and(eq(copies.ownerUid, uid), eq(copies.site, site)))
    const [made] = await tx
      .insert(copies)
      .values({ ownerUid: uid, site, rev: (last ?? 0) + 1, sourceItemId: item.id, title: item.title, markdown })
      .returning()
    return made
  })
  return { site: row.site, rev: row.rev, publishedAt: row.publishedAt.toISOString() }
}

/** Takes the site's copy down: every revision is withdrawn, so nothing older comes back. */
export async function unpublishCopy(uid: string, site: unknown): Promise<{ site: string; withdrawn: number }> {
  if (!validSite(site)) throw new ChainError('A site key is lower-case letters, digits and dashes, up to 32 (like cc)')
  const done = await db
    .update(copies)
    .set({ withdrawnAt: new Date() })
    .where(and(eq(copies.ownerUid, uid), eq(copies.site, site), isNull(copies.withdrawnAt)))
    .returning({ id: copies.id })
  return { site, withdrawn: done.length }
}

// ── What the public endpoint serves ────────────────────────────────────────

export interface SiteCopy {
  version: 1
  site: string
  rev: number
  publishedAt: string
  title: string
  markdown: string
}

/** The site's current copy, or null (no owner, a bad key, nothing published: all alike). */
export async function copyFor(site: string, owner = sitesOwner()): Promise<SiteCopy | null> {
  if (!owner || !validSite(site)) return null
  const [row] = await db
    .select({ rev: copies.rev, publishedAt: copies.publishedAt, title: copies.title, markdown: copies.markdown })
    .from(copies)
    .where(and(eq(copies.ownerUid, owner), eq(copies.site, site), isNull(copies.withdrawnAt)))
    .orderBy(desc(copies.rev))
    .limit(1)
  if (!row) return null
  return { version: 1, site, rev: row.rev, publishedAt: row.publishedAt.toISOString(), title: row.title, markdown: row.markdown }
}
