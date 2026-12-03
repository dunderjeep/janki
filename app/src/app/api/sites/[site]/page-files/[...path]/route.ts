/**
 * PUBLIC, no sign-in: one frozen file of a site's published page layout
 * (lib/sites/layout.ts), by the exact name the page uses: 32 hex of its
 * sha256 and its extension. The name is matched against that pattern, looked
 * up in the published revs that are not withdrawn, and only then read from
 * the bucket by the key the rev recorded; nothing touches a filesystem. Every
 * failure is the same 404. A name is its content, so it is cached for good.
 */
import { NextRequest } from 'next/server'
import { pageFile } from '@/lib/sites/layout'
import { notFound } from '@/lib/sites/http'
import { SVG_CSP } from '@/lib/sketch/artHttp'

export const dynamic = 'force-dynamic'

export async function GET(_: NextRequest, { params }: { params: Promise<{ site: string; path?: string[] }> }) {
  try {
    const { site, path } = await params
    // Exactly one segment; an encoded slash or backslash is not a path separator here either.
    if (path?.length !== 1 || /[/\\]/.test(path[0])) return notFound()
    const file = await pageFile(site, path[0])
    if (!file) return notFound()
    return new Response(new Uint8Array(file.body), {
      headers: {
        'Content-Type': file.type === 'image/svg+xml' ? 'image/svg+xml; charset=utf-8' : file.type,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': file.type === 'image/svg+xml' ? SVG_CSP : "default-src 'none'; sandbox",
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch (err) {
    console.error('[sites] page file', err)
    return new Response('Unavailable\n', { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
  }
}
