/**
 * The owner's edit-in-place on a site's pages: a site's copy is the doc its
 * current published rev was made from (SITE-COPY.md), and Edit changes one
 * section of that doc's saved Markdown, through Scatterbrain's store as the
 * doc editor does. Nothing reaches the site until the doc is published again
 * (publishCopy, the next rev).
 *
 * A save carries the version of the doc its text was cut from and is refused
 * (409, nothing written) when the doc has changed since, as the doc editor
 * refuses an org file that changed under it; an org file is also checked by
 * its own fingerprint as it is written.
 */
import { createHash } from 'node:crypto'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { sbItems as items, sbWorks as works } from '@/db/schema/scatterbrain'
import { sitesPublishedCopy as copies } from '@/db/schema/sites'
import { ChainError } from '@/lib/chains/errors'
import { PorcupinError } from '@/lib/porcupin/store'
import { readBody, saveBody } from '@/lib/scatterbrain/store'
import { publishable, validSite } from '@/lib/sites/copy'
import type { Lang } from './i18n'
import { parseKey, replaceSection, SectionError, sectionText, type SectionKey } from './sections'

/** The doc a site's copy is published from: its current rev's source, if that doc still exists. */
export interface SiteDoc {
  id: string
  title: string
  workId: string
  rev: number
  publishedAt: string
  /** The Markdown frozen in that rev. */
  published: string
}

export async function siteDoc(uid: string, site: string): Promise<SiteDoc | null> {
  if (!validSite(site)) return null
  const [row] = await db
    .select({ rev: copies.rev, publishedAt: copies.publishedAt, markdown: copies.markdown, id: items.id, title: items.title, workId: items.workId })
    .from(copies)
    .leftJoin(items, eq(items.id, copies.sourceItemId))
    .where(and(eq(copies.ownerUid, uid), eq(copies.site, site), isNull(copies.withdrawnAt)))
    .orderBy(desc(copies.rev))
    .limit(1)
  if (!row?.id || !row.workId) return null
  // Only a doc of this owner's own works.
  const [own] = await db.select({ id: works.id }).from(works).where(and(eq(works.id, row.workId), eq(works.ownerUid, uid)))
  if (!own) return null
  return { id: row.id, title: row.title ?? '', workId: row.workId, rev: row.rev, publishedAt: row.publishedAt.toISOString(), published: row.markdown }
}

/** A doc's text as saved, with the version a section edit must name. */
async function docText(uid: string, docId: string) {
  let body
  try {
    body = await readBody(uid, docId)
  } catch (err) {
    if (err instanceof PorcupinError) throw new ChainError(err.message, err.status)
    throw err
  }
  if (body.missing) throw new ChainError("The doc's file is no longer there", 409)
  return { markdown: body.markdown, sha: body.sha, version: versionOf(body.markdown) }
}

export const versionOf = (markdown: string) => createHash('sha256').update(markdown, 'utf8').digest('hex')

/** The draft: the doc's current saved text, as it would be published. */
export async function draftMarkdown(uid: string, doc: SiteDoc): Promise<string> {
  return publishable((await docText(uid, doc.id)).markdown)
}

const langOf = (site: string): Lang => (/-no$/.test(site) ? 'no' : 'en')

async function docOf(uid: string, site: unknown): Promise<SiteDoc & { site: string }> {
  if (!validSite(site)) throw new ChainError('A site key is lower-case letters, digits and dashes, up to 32 (like cc)')
  const doc = await siteDoc(uid, site)
  if (!doc) throw new ChainError(`Nothing of yours is published to ${site} from a doc that still exists`, 404)
  return { ...doc, site }
}

function keyOf(v: unknown): SectionKey {
  const key = parseKey(v)
  if (!key) throw new ChainError('Which section? hero, about, what i do, freelance or project:N')
  return key
}

export interface SectionView {
  key: SectionKey
  exists: boolean
  text: string
  version: string
  docId: string
  docTitle: string
}

/** One section of the site's doc, to edit. */
export async function sectionForEdit(uid: string, site: unknown, key: unknown): Promise<SectionView> {
  const doc = await docOf(uid, site)
  const k = keyOf(key)
  const { markdown, version } = await docText(uid, doc.id)
  try {
    const s = sectionText(markdown, k, langOf(doc.site))
    return { key: k, exists: s.exists, text: s.text, version, docId: doc.id, docTitle: doc.title }
  } catch (err) {
    if (err instanceof SectionError) throw new ChainError(err.message, 409)
    throw err
  }
}

export type SectionSave = { conflict: 'changed'; message: string } | { version: string; changed: boolean }

/** Writes one section's new text into the site's doc, or refuses because the doc moved on. */
export async function saveSection(uid: string, site: unknown, input: { key?: unknown; text?: unknown; version?: unknown }): Promise<SectionSave> {
  const doc = await docOf(uid, site)
  const k = keyOf(input.key)
  if (typeof input.text !== 'string') throw new ChainError('The section text must be text')
  if (input.text.length > 100_000) throw new ChainError('That is too long for one section')
  if (typeof input.version !== 'string') throw new ChainError('Which version of the doc was this edited from?')
  const current = await docText(uid, doc.id)
  if (current.version !== input.version) {
    return { conflict: 'changed', message: `“${doc.title}” changed since this section was opened.` }
  }
  let next: string
  try {
    next = replaceSection(current.markdown, k, input.text, langOf(doc.site))
  } catch (err) {
    if (err instanceof SectionError) throw new ChainError(err.message)
    throw err
  }
  if (next === current.markdown) return { version: current.version, changed: false }
  let saved
  try {
    saved = await saveBody(uid, doc.id, { markdown: next, expectedSha: current.sha })
  } catch (err) {
    if (err instanceof PorcupinError) throw new ChainError(err.message, err.status)
    throw err
  }
  if ('conflict' in saved) return saved
  return { version: versionOf(next), changed: true }
}
