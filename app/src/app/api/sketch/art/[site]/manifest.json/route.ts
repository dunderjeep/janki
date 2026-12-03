/**
 * PUBLIC, no sign-in: a site's art manifest (lib/sketch/ART-MANIFEST.md).
 * It lists the site's slots and the public gallery of SKETCH_ART_OWNER, and
 * nothing else; an unknown site (or no art owner) is a plain 404.
 */
import { NextRequest } from 'next/server'
import { manifestFor } from '@/lib/sketch/art'
import { notFound } from '@/lib/sketch/artHttp'

export const dynamic = 'force-dynamic'

export async function GET(_: NextRequest, { params }: { params: Promise<{ site: string }> }) {
  try {
    const manifest = await manifestFor((await params).site)
    if (!manifest) return notFound()
    return new Response(JSON.stringify(manifest, null, 2) + '\n', {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch (err) {
    console.error('[sketch art] manifest', err)
    return new Response('Unavailable\n', { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
