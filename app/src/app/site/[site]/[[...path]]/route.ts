/**
 * PUBLIC, no sign-in: a website janki serves itself (lib/sites/web/serve.tsx).
 * A route handler rather than a page, so the site gets none of janki's root
 * layout (its shell, Tailwind and theme) and none of Next's browser runtime:
 * the HTML is the site's own, as it was when it was a static site.
 * On a SITE_HOSTS domain the middleware rewrites every request here.
 */
import { NextRequest } from 'next/server'
import { serveSite } from '@/lib/sites/web/serve'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ site: string; path?: string[] }> }

export async function GET(req: NextRequest, { params }: Ctx) {
  const { site, path } = await params
  try {
    return await serveSite(req, site, path ?? [])
  } catch (err) {
    console.error('[sites] page', err)
    return new Response('Unavailable\n', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '30' } })
  }
}
