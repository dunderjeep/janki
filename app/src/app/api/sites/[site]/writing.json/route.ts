/**
 * PUBLIC, no sign-in: a site's writing pages (lib/sites/WRITING-AND-PINS.md).
 * SITES_OWNER's posts for that site at their current rev, newest first, and
 * nothing else. A valid key with nothing published is an empty list; a bad
 * key or no owner is the same plain 404 as everything else here.
 */
import { NextRequest } from 'next/server'
import { writingFor } from '@/lib/sites/writing'
import { notFound } from '@/lib/sites/http'

export const dynamic = 'force-dynamic'

export async function GET(_: NextRequest, { params }: { params: Promise<{ site: string }> }) {
  try {
    const feed = await writingFor((await params).site)
    if (!feed) return notFound()
    return new Response(JSON.stringify(feed, null, 2) + '\n', {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch (err) {
    // Not a 404: a site's pull keeps what it has while janki is unwell.
    console.error('[sites] writing', err)
    return new Response('Unavailable\n', { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
  }
}
