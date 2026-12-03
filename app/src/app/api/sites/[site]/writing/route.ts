/**
 * Signed in: publish a Scatterbrain item as a writing page on a site, or take
 * a post down (lib/sites/WRITING-AND-PINS.md).
 *
 *   POST   {item, summary?, slug?}  freezes the item's saved text and images as
 *                                   the post's next rev; slug only at the first
 *   DELETE {slug}                   unpublishes every rev of that post
 */
import { NextRequest } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { publishWriting, unpublishWriting } from '@/lib/sites/writing'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ site: string }> }

export async function POST(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const body = (await req.json().catch(() => ({}))) as { item?: unknown; summary?: unknown; slug?: unknown }
    return publishWriting(uid, (await params).site, body)
  })
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const body = (await req.json().catch(() => ({}))) as { slug?: unknown }
    return unpublishWriting(uid, (await params).site, body.slug)
  })
}
