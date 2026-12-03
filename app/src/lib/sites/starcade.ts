/**
 * STARCADE on the site (cliffordcoulter.com/starcade/): the public web build
 * of ~/code/starcade (its `tools/web.sh public`), played in the browser.
 *
 * scripts/publish-starcade.ts uploads a build to the storage bucket under
 * sites/starcade/<build>/…, with a gzipped copy beside each file that
 * shrinks (the engine's .wasm goes from about 40 MB to 10), and then points
 * sites/starcade/current.json at it: the manifest, which lists every file.
 * Only paths in the manifest are ever read, so nothing else in the bucket
 * can be reached through the route; a new build replaces the old one in one
 * write.
 *
 * Served by /api/sites/cc/starcade/<path> (the route), which the site's
 * domain reaches as /starcade/<path> and janki's as /site/cc/starcade/<path>
 * (middleware). The build's pages load each other by relative paths, so
 * the folder is always asked for with its slash (/starcade → /starcade/).
 */
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { MEDIA_BUCKET, s3 } from '@/lib/storage'

export const STARCADE_SITE = 'cc'
export const STARCADE_KEY = 'sites/starcade'
export const STARCADE_MANIFEST = `${STARCADE_KEY}/current.json`

export interface StarcadeFile {
  type: string
  size: number
  /** The gzipped copy's size, when there is one (`<path>.gz`). */
  gz?: number
}
export interface StarcadeManifest {
  build: string
  publishedAt: string
  files: Record<string, StarcadeFile>
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  webmanifest: 'application/manifest+json',
  wasm: 'application/wasm',
  pck: 'application/octet-stream',
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  webm: 'video/webm',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  woff2: 'font/woff2',
  txt: 'text/plain; charset=utf-8',
}

/** A file's type by its extension; null for any the build has no business holding. */
export function starcadeType(path: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase()
  return (ext && TYPES[ext]) || null
}

/** Worth a gzipped copy: text and the engine (pictures and sounds are compressed already). */
export const starcadeCompressible = (path: string) => /\.(wasm|pck|js|mjs|html|css|json|svg|webmanifest|txt)$/i.test(path)

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/

/**
 * The file a request names, from the route's path segments: '' (the folder)
 * is index.html. Null for anything that is not plain segments: no `..`, no
 * dot files, no encoded slashes, at most 8 deep.
 */
export function starcadePath(segments: readonly string[] | undefined): string | null {
  const parts = segments ?? []
  if (parts.length === 0) return 'index.html'
  if (parts.length > 8) return null
  for (const p of parts) if (!SEGMENT.test(p) || p.includes('..')) return null
  return parts.join('/')
}

let cached: { at: number; manifest: StarcadeManifest | null } | null = null
const FRESH_MS = 30_000

/** The current build's manifest (looked at again every 30 s), or null when nothing is published. */
export async function starcadeManifest(now = Date.now()): Promise<StarcadeManifest | null> {
  if (cached && now - cached.at < FRESH_MS) return cached.manifest
  let manifest: StarcadeManifest | null = null
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: MEDIA_BUCKET, Key: STARCADE_MANIFEST }))
    const parsed = JSON.parse(await obj.Body!.transformToString()) as StarcadeManifest
    if (parsed && typeof parsed.build === 'string' && /^[0-9a-f]{16}$/.test(parsed.build) && parsed.files && typeof parsed.files === 'object') manifest = parsed
  } catch (err) {
    const name = (err as { name?: string }).name
    if (name !== 'NoSuchKey' && name !== 'NotFound') throw err
  }
  cached = { at: now, manifest }
  return manifest
}

/** Forgets the manifest, so the next request reads it (the check script, after publishing). */
export const forgetStarcadeManifest = () => {
  cached = null
}

export interface StarcadeHit {
  path: string
  key: string
  type: string
  size: number
  gzip: boolean
  etag: string
}

/** What to send for a path: its key in the bucket (the gzipped copy when the browser takes gzip). Null: not in the build. */
export async function starcadeLookup(path: string, acceptsGzip: boolean): Promise<StarcadeHit | null> {
  const m = await starcadeManifest()
  if (!m || !Object.prototype.hasOwnProperty.call(m.files, path)) return null
  const f = m.files[path]
  const type = starcadeType(path)
  if (!type) return null
  const gzip = acceptsGzip && typeof f.gz === 'number'
  return {
    path,
    key: `${STARCADE_KEY}/${m.build}/${path}${gzip ? '.gz' : ''}`,
    type,
    size: gzip ? f.gz! : f.size,
    gzip,
    etag: `"${m.build}${gzip ? '-gz' : ''}"`,
  }
}
