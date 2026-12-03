import { NextRequest } from 'next/server'
import { asUser, getSvg, SketchError } from '@/lib/sketch/store'

type Ctx = { params: Promise<{ id: string }> }

/**
 * The drawing as an image, for <img src> anywhere in janki. Served with a
 * locked-down CSP so the SVG can never run script even if opened directly.
 */
export async function GET(_: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const svg = await getSvg(uid, (await params).id)
    if (!svg) throw new SketchError('This drawing has not been saved yet', 404)
    return new Response(svg, {
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:",
        'Cache-Control': 'private, no-cache',
      },
    })
  })
}
