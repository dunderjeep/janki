/**
 * PUBLIC, no sign-in: STARCADE's published web build (lib/sites/starcade.ts),
 * file by file. Only a path the current build's manifest lists is read from
 * the bucket; every other request is the same 404. The browser gets the
 * gzipped copy when it takes gzip, and a 304 when it has this build already.
 *
 * Pages (index.html, the classics' pages) are checked each time (no-cache,
 * with the build as their ETag); the rest for an hour, then the same way.
 */
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { NextRequest } from 'next/server'
import { notFound } from '@/lib/sites/http'
import { STARCADE_SITE, starcadeLookup, starcadePath } from '@/lib/sites/starcade'
import { MEDIA_BUCKET, s3 } from '@/lib/storage'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ site: string; path?: string[] }> }

async function serve(req: NextRequest, { params }: Ctx, head: boolean) {
  try {
    const { site, path: segments } = await params
    const path = site === STARCADE_SITE ? starcadePath(segments) : null
    if (!path) return notFound()
    const hit = await starcadeLookup(path, /\bgzip\b/.test(req.headers.get('accept-encoding') ?? ''))
    if (!hit) return notFound()
    const headers: Record<string, string> = {
      'Content-Type': hit.type,
      'Cache-Control': hit.type.startsWith('text/html') ? 'no-cache' : 'public, max-age=3600',
      ETag: hit.etag,
      Vary: 'Accept-Encoding',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    }
    if (hit.gzip) headers['Content-Encoding'] = 'gzip'
    if (req.headers.get('if-none-match') === hit.etag) return new Response(null, { status: 304, headers })
    headers['Content-Length'] = String(hit.size)
    if (head) return new Response(null, { headers })
    const obj = await s3.send(new GetObjectCommand({ Bucket: MEDIA_BUCKET, Key: hit.key }))
    return new Response(obj.Body!.transformToWebStream(), { headers })
  } catch (err) {
    const name = (err as { name?: string }).name
    if (name === 'NoSuchKey') return notFound()
    console.error('[starcade]', err)
    return new Response('Unavailable\n', { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
  }
}

export const GET = (req: NextRequest, ctx: Ctx) => serve(req, ctx, false)
export const HEAD = (req: NextRequest, ctx: Ctx) => serve(req, ctx, true)
