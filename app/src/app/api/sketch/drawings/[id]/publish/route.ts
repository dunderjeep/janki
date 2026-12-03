import { NextRequest } from 'next/server'
import { asUser, SketchError } from '@/lib/sketch/store'
import { MAX_ART_SVG_BYTES } from '@/lib/sketch/svgArt'
import { publicationsOf, publish } from '@/lib/sketch/art'

type Ctx = { params: Promise<{ id: string }> }

/** Where this drawing is published, and the slots it could go to. */
export async function GET(_: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => publicationsOf(uid, (await params).id))
}

/**
 * Freezes the drawing into a new published revision.
 * { version, svg, origin: {x, y}, frameId?, slotId, alt? } publishes to a slot;
 * { version, svg, origin, frameId?, gallery: { title, caption?, alt? } } makes it public.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const text = await req.text()
    if (text.length > MAX_ART_SVG_BYTES + 100_000) throw new SketchError('This drawing is too big to publish', 413)
    let body
    try {
      body = JSON.parse(text)
    } catch {
      throw new SketchError('Not JSON')
    }
    const id = (await params).id
    if (typeof body.slotId === 'string') return publish(uid, id, body, { slotId: body.slotId })
    if (body.gallery && typeof body.gallery === 'object') return publish(uid, id, body, { gallery: body.gallery })
    throw new SketchError('Publish to a slot (slotId) or to the gallery (gallery)')
  })
}
