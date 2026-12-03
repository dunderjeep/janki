/**
 * PUBLIC, no sign-in: one published art file, by the exact path its manifest
 * names (cc/hero.r3.svg, gallery/k3j2abcd12.r1.png, ….line.svg). Paths are
 * matched against a strict pattern and looked up in the database — nothing
 * touches a filesystem — and only published, not withdrawn, revisions of the
 * art owner's slots and gallery exist here. A revision never changes, so the
 * files are cached for good.
 */
import { NextRequest } from 'next/server'
import { artOwner } from '@/lib/sketch/art'
import { serveArtFile } from '@/lib/sketch/artHttp'

export const dynamic = 'force-dynamic'

export async function GET(_: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  try {
    return await serveArtFile((await params).path, artOwner(), 'public, max-age=31536000, immutable')
  } catch (err) {
    console.error('[sketch art] file', err)
    return new Response('Unavailable\n', { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
