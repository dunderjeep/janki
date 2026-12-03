import { NextRequest } from 'next/server'
import { asUser, SketchError } from '@/lib/sketch/store'
import { getRevision } from '@/lib/sketch/history'
import { SVG_CSP } from '@/lib/sketch/artHttp'

/** An earlier state of the drawing as an image. */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string; rid: string }> }) {
  return asUser(async (uid) => {
    const { id, rid } = await params
    const rev = await getRevision(uid, id, rid)
    if (!rev?.svg) throw new SketchError('No picture of that revision', 404)
    return new Response(rev.svg, {
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Security-Policy': SVG_CSP,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    })
  })
}
