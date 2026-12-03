/**
 * What a link shows when it is shared: a page's title, description and
 * preview image (Open Graph, then Twitter's tags, then the plain <title> and
 * description), for the layout editor's "Fill from the link" on a card.
 *
 * The page is fetched as Porcupin fetches a dragged link (public addresses
 * only, checked at every redirect). The preview image, when the page names
 * one, becomes a pin of the owner's, so the card's picture is a pin like any
 * other: frozen when the layout is published, never hot-linked.
 */
import sharp from 'sharp'
import { fetchPublicPage, fetchRemoteImage } from '@/lib/porcupin/fetchRemote'
import { createPin, PorcupinError } from '@/lib/porcupin/store'

export interface LinkPreview {
  url: string
  host: string
  title: string
  description: string
  /** The preview image's address, absolute; null when the page names none. */
  image: string | null
  siteName: string
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
const decode = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+|#39);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim()

/** A tag's attribute, quoted either way. */
const attr = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined)

/** The preview from a page's HTML (only its head is read). */
export function previewOf(html: string, pageUrl: string): LinkPreview {
  const head = html.slice(0, 512 * 1024).split(/<\/head>/i)[0]
  const meta = new Map<string, string>()
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = (attr(tag, 'property') ?? attr(tag, 'name'))?.toLowerCase()
    const content = attr(tag, 'content')
    if (key && content && !meta.has(key)) meta.set(key, decode(content))
  }
  const first = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v) ?? ''
  const url = new URL(pageUrl)
  let image: string | null = first('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src') || null
  if (image) {
    try {
      const abs = new URL(image, url)
      image = abs.protocol === 'https:' || abs.protocol === 'http:' ? abs.href : null
    } catch {
      image = null
    }
  }
  const titleTag = /<title[^>]*>([^<]*)<\/title>/i.exec(head)?.[1]
  return {
    url: url.href,
    host: url.hostname.replace(/^www\./, ''),
    title: (first('og:title', 'twitter:title') || decode(titleTag ?? '')).slice(0, 200),
    description: first('og:description', 'twitter:description', 'description').slice(0, 1000),
    image,
    siteName: first('og:site_name').slice(0, 200),
  }
}

/**
 * A link's preview; with its image saved as one of the owner's pins (the
 * same pin again for the same picture). An image that will not load is
 * reported, not fatal: the words are still worth having.
 */
export async function linkPreview(uid: string, raw: string): Promise<LinkPreview & { pinId: string | null; imageError?: string }> {
  if (typeof raw !== 'string' || raw.length > 2000 || !/^https?:\/\//i.test(raw.trim())) throw new PorcupinError('A preview needs an https:// (or http://) link')
  const page = await fetchPublicPage(raw.trim())
  const preview = previewOf(page, raw.trim())
  if (!preview.image) return { ...preview, pinId: null }
  try {
    const img = await fetchRemoteImage(preview.image)
    const meta = await sharp(img.bytes, { animated: true }).metadata()
    const thumb = await sharp(img.bytes).rotate().resize(480, 480, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()
    const { pin } = await createPin(uid, {
      filename: img.filename,
      bytes: img.bytes,
      thumb,
      width: meta.width ?? null,
      height: meta.pageHeight ?? meta.height ?? null,
      boardId: null,
      sourceUrl: preview.url,
      title: preview.title || preview.host,
    })
    return { ...preview, pinId: pin.id }
  } catch (err) {
    if (err instanceof PorcupinError) return { ...preview, pinId: null, imageError: err.message }
    throw err
  }
}
