/**
 * Peeking at an ad: its text, readable, for a quick first pass through new
 * jobs without leaving Joblowski. Translation is left to the browser: the
 * text goes out marked with its language, and the browser's own "Translate
 * to English" does the rest.
 *
 * Many sources give only a summary, so the ad's page is read once (public
 * addresses only, see fetchPage) and kept in memory for a while.
 */
import { eq } from 'drizzle-orm'
import { db } from '../host'
import { joblowskiListings } from '../schema'
import { JoblowskiError } from './errors'
import { fetchPublicPage } from './fetchPage'
import { detectLanguage } from './language'

export type Peek = {
  id: string
  /** The ad's own text, paragraphs and bullets kept. */
  text: string
  /** Where the text came from: the ad's page, or the source's summary when the page would not give it up. */
  from: 'page' | 'summary'
  language: string | null
}

const KEEP = 300
const cache = new Map<string, Peek>()

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', aring: 'å', Aring: 'Å', oslash: 'ø', Oslash: 'Ø', aelig: 'æ', AElig: 'Æ' }
const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name] ?? m)

/** HTML as text a person can skim: headings, paragraphs and list items on lines of their own. */
export function readable(html: string): string {
  const text = html
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|button)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<(br)\b[^>]*\/?>/gi, '\n')
    .replace(/<\/?(p|div|section|article|h[1-6]|ul|ol|tr|table|li|dl|dt|dd)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
  return decode(text)
    .split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 30_000)
}

function findPosting(node: unknown): { description?: string } | null {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const n of node) { const f = findPosting(n); if (f) return f }
    return null
  }
  const o = node as Record<string, unknown>
  if (o['@type'] === 'JobPosting' || (Array.isArray(o['@type']) && o['@type'].includes('JobPosting'))) return o as { description?: string }
  return findPosting(o['@graph'])
}

/** The ad from its page: its structured JobPosting when the page has one, else the page's main text. */
export function adFromHtml(html: string): string {
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const job = findPosting(JSON.parse(m[1]))
      if (job?.description) return readable(decode(job.description))
    } catch { /* a malformed block is common; the page text below still works */ }
  }
  const main = /<main\b[\s\S]*?<\/main>/i.exec(html)?.[0] ?? /<article\b[\s\S]*?<\/article>/i.exec(html)?.[0] ?? html
  return readable(main)
}

export async function peekListing(listingId: string): Promise<Peek> {
  const hit = cache.get(listingId)
  if (hit) return hit
  const [l] = await db
    .select({ id: joblowskiListings.id, url: joblowskiListings.url, description: joblowskiListings.description, language: joblowskiListings.language })
    .from(joblowskiListings)
    .where(eq(joblowskiListings.id, listingId))
  if (!l) throw new JoblowskiError('That job is no longer here', 404)
  // The page keeps the ad's paragraphs and bullets; a source's stored description is one long line.
  let peek: Peek = { id: l.id, text: l.description, from: 'summary', language: l.language }
  try {
    const text = adFromHtml(await fetchPublicPage(l.url))
    if (text.length >= Math.min(400, l.description.length)) peek = { ...peek, text, from: 'page' }
  } catch (err) {
    console.error('[joblowski] peek:', err instanceof Error ? err.message : err)
  }
  // Said here, so the browser knows what it is translating from.
  peek.language = detectLanguage(peek.text.slice(0, 3000)) ?? peek.language
  cache.set(listingId, peek)
  if (cache.size > KEEP) cache.delete(cache.keys().next().value!)
  return peek
}
