/**
 * What a product link says about itself: its name, picture, price and shop.
 *
 * Read from the page's head, best first:
 *   schema.org Product (JSON-LD)   most shops: name, image, offers.price and priceCurrency, brand
 *   Open Graph / product: meta     og:title, og:image, product:price:amount
 *   Twitter's tags, <title>, itemprop="price", <link rel="image_src">
 *
 * Many big shops refuse a server's request, so a link that will not load
 * still makes an item: named from its address, with no picture.
 */
import { wishlistHost } from './host'

export type LinkPreview = {
  url: string
  /** "ikea.com", or the shop's own name when the page gives it. */
  site: string
  title: string
  description: string
  /** The picture's address, absolute; null when the page names none. */
  image: string | null
  price: number | null
  currency: string
  /** Why the page could not be read, when it could not: the item is still made from the address. */
  error?: string
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
const decode = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+|#39);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim()

const attr = (tag: string, name: string) =>
  new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined)

/** "1 299,00", "1,299.00", "kr 499,-", 49.9 → a number. */
export function parsePrice(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null
  if (typeof v !== 'string') return null
  let s = v.replace(/[^\d.,]/g, '')
  if (!s) return null
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.')
  // The later of , and . is the decimal mark when one or two digits follow it; otherwise both group thousands.
  const at = Math.max(lastComma, lastDot)
  if (at >= 0 && s.length - at - 1 <= 2 && s.length - at - 1 > 0) {
    s = s.slice(0, at).replace(/[.,]/g, '') + '.' + s.slice(at + 1)
  } else {
    s = s.replace(/[.,]/g, '')
  }
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null
}

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)

/** Every schema.org Product on the page, wherever it sits (a list, @graph, a ProductGroup's variants). */
function products(html: string): Json[] {
  const found: Json[] = []
  const walk = (v: unknown, depth: number) => {
    if (depth > 6) return
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1))
    if (!isObj(v)) return
    const t = v['@type']
    const types = Array.isArray(t) ? t : [t]
    if (types.some((x) => x === 'Product' || x === 'ProductGroup' || x === 'IndividualProduct')) found.push(v)
    for (const k of ['@graph', 'mainEntity', 'itemListElement', 'hasVariant', 'item']) if (k in v) walk(v[k], depth + 1)
  }
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1].trim()), 0)
    } catch {
      // Shops' JSON-LD is often broken; the meta tags are still there.
    }
  }
  return found
}

const imageOf = (v: unknown): string | null => {
  if (typeof v === 'string') return v
  if (Array.isArray(v)) return imageOf(v[0])
  if (isObj(v)) return imageOf(v.url ?? v.contentUrl)
  return null
}

function offerOf(p: Json): { price: number | null; currency: string } {
  const offers = Array.isArray(p.offers) ? p.offers : p.offers ? [p.offers] : []
  for (const o of offers) {
    if (!isObj(o)) continue
    const spec = isObj(o.priceSpecification) ? o.priceSpecification : Array.isArray(o.priceSpecification) && isObj(o.priceSpecification[0]) ? o.priceSpecification[0] : {}
    const price = parsePrice(o.price ?? o.lowPrice ?? spec.price)
    if (price != null) return { price, currency: String(o.priceCurrency ?? spec.priceCurrency ?? '').toUpperCase().slice(0, 3) }
  }
  return { price: null, currency: '' }
}

const hostOf = (u: URL) => u.hostname.replace(/^www\d*\./, '')

/** A readable name from an address alone: ".../products/kaffe-kopp-hvit-12345" → "Kaffe kopp hvit". */
export function titleFromUrl(raw: string): string {
  try {
    const u = new URL(raw)
    const parts = u.pathname.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p) } catch { return p } })
    const best = parts.filter((p) => /[a-zà-ÿ]{3}/i.test(p) && !/^(p|dp|product|products|item|produkt|produkter|shop|no|en|nb)$/i.test(p))
      .sort((a, b) => b.replace(/[^-_ ]/g, '').length - a.replace(/[^-_ ]/g, '').length)[0]
    if (!best) return hostOf(u)
    const words = best.replace(/\.(html?|aspx|php)$/i, '').replace(/[-_+]+/g, ' ').replace(/\b\d{5,}\b/g, '').replace(/\b(?=[A-Z\d]*\d)[A-Z\d]{10}\b/g, '').replace(/\s+/g, ' ').trim()
    return words ? words[0].toUpperCase() + words.slice(1, 120) : hostOf(u)
  } catch {
    return raw.slice(0, 120)
  }
}

/** The preview from a page's HTML. */
export function previewOf(html: string, pageUrl: string): LinkPreview {
  const page = html.slice(0, 2 * 1024 * 1024)
  const head = page.split(/<\/head>/i)[0]
  const meta = new Map<string, string>()
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = (attr(tag, 'property') ?? attr(tag, 'name') ?? attr(tag, 'itemprop'))?.toLowerCase()
    const content = attr(tag, 'content')
    if (key && content && !meta.has(key)) meta.set(key, decode(content))
  }
  const first = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v) ?? ''
  const url = new URL(pageUrl)

  // JSON-LD often sits in the body, so the whole page is read for it.
  const product = products(page)[0]
  const offer = product ? offerOf(product) : { price: null, currency: '' }

  const abs = (v: string | null | undefined) => {
    if (!v) return null
    try {
      const a = new URL(decode(v), url)
      return a.protocol === 'https:' || a.protocol === 'http:' ? a.href : null
    } catch {
      return null
    }
  }
  const imageSrc = /<link\b[^>]*rel\s*=\s*["']image_src["'][^>]*>/i.exec(head)?.[0]
  // Amazon names no og:image; its main picture carries the full-size one.
  const landing = /<img\b[^>]*id\s*=\s*["']landingImage["'][^>]*>/i.exec(page)?.[0]
  const image = abs(first('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'))
    ?? abs(product ? imageOf(product.image) : null)
    ?? abs(imageSrc ? attr(imageSrc, 'href') : null)
    ?? abs(landing ? attr(landing, 'data-old-hires') || attr(landing, 'src') : null)

  const titleTag = /<title[^>]*>([^<]*)<\/title>/i.exec(head)?.[1]
  const productName = product && typeof product.name === 'string' ? decode(product.name) : ''
  const price = offer.price ?? parsePrice(first('product:price:amount', 'og:price:amount', 'price'))
  const currency = (offer.currency || first('product:price:currency', 'og:price:currency', 'pricecurrency')).toUpperCase().slice(0, 3)

  // A page that renders in the browser often has only the shop's own title; the link's words are then the better name.
  let title = productName || first('og:title', 'twitter:title') || decode(titleTag ?? '')
  const fromUrl = titleFromUrl(url.href)
  const words = (t: string) => new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3))
  const linkWords = [...words(fromUrl)]
  if (!productName && linkWords.length >= 2 && fromUrl !== hostOf(url) && !linkWords.some((w) => words(title).has(w))) title = fromUrl

  return {
    url: url.href,
    site: (first('og:site_name') || hostOf(url)).slice(0, 80),
    title: (title || fromUrl).slice(0, 200),
    description: (first('og:description', 'twitter:description', 'description') || (product && typeof product.description === 'string' ? decode(product.description) : '')).slice(0, 1000),
    image,
    price,
    currency: /^[A-Z]{3}$/.test(currency) ? currency : '',
  }
}

/** A link's address, made sound: https:// added when left off. Throws when it is not a web address. */
export function normalUrl(raw: string): string {
  const s = raw.trim()
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(s) ? s : `https://${s}`
  let u: URL
  try {
    u = new URL(withScheme)
  } catch {
    throw new Error('That is not a web address')
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http and https links')
  if (!u.hostname.includes('.')) throw new Error('That is not a web address')
  return u.href
}

/** A page a shop sends a server instead of the product: a robot check, or its front page. */
export function notTheProduct(html: string, asked: string, landed: string): string | null {
  if (html.length < 60_000 && /captcha|are you a (human|robot)|just a moment\.\.\.|access denied|enable javascript and cookies/i.test(html)) {
    return 'The shop asked for a robot check'
  }
  const a = new URL(asked), l = new URL(landed)
  if (a.pathname.length > 1 && l.pathname.replace(/\/(\w\w(-\w\w)?\/?)?$/, '/') === '/') return 'The shop sent its front page instead'
  return null
}

/** What a link says about itself; when its page will not load, what its address says. */
export async function preview(raw: string): Promise<LinkPreview> {
  const url = normalUrl(raw)
  try {
    const page = await wishlistHost().fetchPage(url)
    const wrong = notTheProduct(page.html, url, page.url || url)
    if (wrong) throw new Error(wrong)
    return previewOf(page.html, page.url || url)
  } catch (e) {
    const u = new URL(url)
    return {
      url, site: hostOf(u), title: titleFromUrl(url), description: '', image: null, price: null, currency: '',
      error: e instanceof Error ? e.message : 'That page would not load',
    }
  }
}
