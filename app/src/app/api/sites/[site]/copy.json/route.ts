/**
 * PUBLIC, no sign-in: a site's published copy (lib/sites/SITE-COPY.md).
 * It serves the current revision of SITES_OWNER's copy for that site and
 * nothing else; an unknown site, a bad key, nothing published or no owner
 * are all the same plain 404.
 */
import { NextRequest } from 'next/server'
import { copyFor } from '@/lib/sites/copy'

export const dynamic = 'force-dynamic'

function notFound(): Response {
  return new Response('Not found\n', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}

export async function GET(_: NextRequest, { params }: { params: Promise<{ site: string }> }) {
  try {
    const copy = await copyFor((await params).site)
    if (!copy) return notFound()
    return new Response(JSON.stringify(copy, null, 2) + '\n', {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch (err) {
    // Not a 404: a site's pull keeps its last copy while janki is unwell.
    console.error('[sites] copy', err)
    return new Response('Unavailable\n', { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
  }
}
