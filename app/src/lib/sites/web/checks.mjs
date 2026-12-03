// Checks on what a site is given: gallery pins (art manifest) and writing.
// Contract: ../WRITING-AND-PINS.md. Copied as it is from cliffordcoulter.com's
// src/contract/checks.mjs, so the pages janki serves drop exactly what the
// static site dropped, even though the data now comes from janki's own
// database. Types are in checks.d.mts.

export const SITE_KEY = /^[a-z0-9-]{1,32}$/
/** A post's slug (WRITING-AND-PINS.md): lower-case ASCII letters, digits and dashes, at most 60. */
export const SLUG = /^[a-z0-9-]{1,60}$/
const SEGMENT = /^[A-Za-z0-9._-]+$/

/**
 * A relative file path from janki: segments of letters, digits, dot, dash and
 * underscore, no empty, "." or ".." segment, nothing absolute.
 */
export function safeRel(p) {
  if (typeof p !== 'string' || !p || p.length > 300) return false
  return p.split('/').every((seg) => SEGMENT.test(seg) && seg !== '.' && seg !== '..')
}

/** Only http: and https: URLs, well formed. */
export function httpUrl(u) {
  if (typeof u !== 'string' || u.length > 2000 || !/^https?:\/\//i.test(u)) return false
  try {
    const { protocol } = new URL(u)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

const str = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '')
const posInt = (v) => Number.isInteger(v) && v > 0 && v < 100_000
const isDate = (v) => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v))
const ID = /^[A-Za-z0-9_-]{1,64}$/
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/

// ---------- gallery ----------------------------------------------------------

/** The gallery entry kinds this site renders; an entry with no kind is a drawing. */
export const GALLERY_KINDS = ['drawing', 'photo', 'video', 'link']

/**
 * Why a pin (photo, video or link) can't be used, or null. Drawings are checked
 * as they always were (their file paths, by the caller).
 */
export function pinProblem(e) {
  if (!ID.test(e.id ?? '')) return `id ${JSON.stringify(e.id)} is not [A-Za-z0-9_-]`
  if (!posInt(e.rev)) return 'rev is not a positive integer'
  if (!isDate(e.publishedAt)) return 'publishedAt is not a date'
  const files = e.files
  if (!files || typeof files !== 'object') return 'no files object'
  const image = files.image
  if (image != null && !safeRel(image)) return `unsafe image path ${JSON.stringify(image)}`
  if (e.kind === 'photo') {
    if (image == null) return 'a photo with no image'
    if (!posInt(e.width) || !posInt(e.height)) return 'a photo needs width and height'
  } else if (e.kind === 'video') {
    if (!YOUTUBE_ID.test(e.youtubeId ?? '')) return `youtubeId ${JSON.stringify(e.youtubeId)} is not a YouTube id`
    if (!httpUrl(e.url)) return `url ${JSON.stringify(e.url)} is not http(s)`
  } else if (e.kind === 'link') {
    if (!httpUrl(e.url)) return `url ${JSON.stringify(e.url)} is not http(s)`
  }
  if (image != null && (e.width != null || e.height != null) && (!posInt(e.width) || !posInt(e.height)))
    return 'width and height must be positive integers'
  return null
}

/** Only the contract's fields of a pin that passed pinProblem. */
function cleanPin(e) {
  const out = {
    kind: e.kind,
    id: e.id,
    rev: e.rev,
    publishedAt: e.publishedAt,
    title: str(e.title, 300),
    caption: str(e.caption, 2000),
    alt: str(e.alt, 1000),
  }
  if (e.kind === 'video') {
    out.youtubeId = e.youtubeId
    out.url = e.url
  }
  if (e.kind === 'link') {
    out.url = e.url
    out.host = str(e.host, 255) || new URL(e.url).host
  }
  if (posInt(e.width) && posInt(e.height)) {
    out.width = e.width
    out.height = e.height
  }
  if (e.kind === 'photo') out.animated = e.animated === true
  out.files = { image: e.files.image ?? null }
  return out
}

/**
 * The gallery as the site keeps it: entries of unknown kinds and pins that fail
 * their checks are left out (with a warning), drawings pass through as they are.
 */
export function cleanGallery(gallery, warn = () => {}) {
  if (!Array.isArray(gallery)) return []
  const out = []
  for (const e of gallery) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) {
      warn('gallery: skipped an entry that is not an object')
      continue
    }
    const kind = e.kind ?? 'drawing'
    if (!GALLERY_KINDS.includes(kind)) {
      warn(`gallery: skipped ${JSON.stringify(e.id)} of unknown kind ${JSON.stringify(kind)}`)
      continue
    }
    if (kind === 'drawing') {
      out.push(e)
      continue
    }
    const problem = pinProblem(e)
    if (problem) {
      warn(`gallery: skipped ${kind} ${JSON.stringify(e.id)}: ${problem}`)
      continue
    }
    out.push(cleanPin(e))
  }
  return out
}

// ---------- writing ----------------------------------------------------------

export const MAX_WRITING_BYTES = 5_000_000
export const MAX_MARKDOWN = 500_000

/** Why a post can't be used, or null. */
export function postProblem(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not an object'
  if (typeof p.slug !== 'string' || !SLUG.test(p.slug)) return `slug ${JSON.stringify(p.slug)} is not lower-case a-z, 0-9 and dashes`
  if (typeof p.title !== 'string' || !p.title.trim()) return 'no title'
  if (p.summary != null && typeof p.summary !== 'string') return 'summary is not a string'
  if (!posInt(p.rev)) return 'rev is not a positive integer'
  if (!isDate(p.firstPublishedAt) || !isDate(p.publishedAt)) return 'firstPublishedAt or publishedAt is not a date'
  if (typeof p.markdown !== 'string' || p.markdown.length > MAX_MARKDOWN) return 'no markdown string (or too long)'
  if (p.images != null && !Array.isArray(p.images)) return 'images is not a list'
  for (const im of p.images ?? []) {
    if (!im || typeof im !== 'object') return 'an image is not an object'
    if (!posInt(im.n)) return 'an image has no number n'
    if (!safeRel(im.file)) return `unsafe image path ${JSON.stringify(im.file)}`
    if (!posInt(im.width) || !posInt(im.height)) return `image ${im.n} needs width and height`
  }
  return null
}

const cleanPost = (p) => ({
  slug: p.slug,
  title: p.title.trim().slice(0, 300),
  summary: str(p.summary, 1000).trim(),
  rev: p.rev,
  firstPublishedAt: p.firstPublishedAt,
  publishedAt: p.publishedAt,
  markdown: p.markdown,
  words: Number.isInteger(p.words) && p.words >= 0 ? p.words : null,
  images: (p.images ?? []).map((im) => ({
    n: im.n,
    file: im.file,
    width: im.width,
    height: im.height,
    alt: str(im.alt, 1000),
    caption: str(im.caption, 2000),
  })),
})

/**
 * Check a writing.json body. Throws if the file as a whole is wrong (the site
 * then keeps what it has); posts that fail their own checks are left out with a
 * warning. Returns the file with only the contract's fields, newest first.
 */
export function cleanWriting(w, site, warn = () => {}) {
  if (!w || typeof w !== 'object' || Array.isArray(w)) throw new Error('writing.json is not an object')
  if (w.version !== 1) throw new Error(`unsupported writing version ${JSON.stringify(w.version)}`)
  if (w.site !== site) throw new Error(`writing is for site ${JSON.stringify(w.site)}, wanted ${JSON.stringify(site)}`)
  if (!Array.isArray(w.posts)) throw new Error('writing.json has no posts list')
  const posts = []
  const slugs = new Set()
  for (const p of w.posts) {
    const problem = postProblem(p)
    if (problem) {
      warn(`writing: ${site}: skipped post ${JSON.stringify(p?.slug)}: ${problem}`)
      continue
    }
    if (slugs.has(p.slug)) {
      warn(`writing: ${site}: skipped a second post with slug ${p.slug}`)
      continue
    }
    slugs.add(p.slug)
    posts.push(cleanPost(p))
  }
  posts.sort((a, b) => Date.parse(b.firstPublishedAt) - Date.parse(a.firstPublishedAt))
  return { version: 1, site, generatedAt: isDate(w.generatedAt) ? w.generatedAt : null, posts }
}

/** Every image file a cleaned writing file names. */
export const writingFiles = (w) => [...new Set(w.posts.flatMap((p) => p.images.map((im) => im.file)))]

/** Where a site's writing images live under public/: writing/_files/<site>/<file>. */
export const writingDir = (site) => `writing/_files/${site}`
