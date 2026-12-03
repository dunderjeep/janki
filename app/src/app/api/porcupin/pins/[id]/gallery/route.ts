/**
 * Signed in: a pin in the gallery of the art manifest (lib/sites/WRITING-AND-PINS.md).
 *
 *   GET                        whether it is in the gallery, and the form's text
 *   POST {title?, caption?, as?}  publishes it, or its next rev (as: photo | link)
 *   DELETE                     takes it out of the gallery
 */
import { NextRequest } from 'next/server'
import { asUser } from '@/lib/porcupin/route'
import { pinGallery, publishPin, unpublishPin } from '@/lib/sites/gallery'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => pinGallery(uid, (await params).id))
}

export async function POST(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => publishPin(uid, (await params).id, (await req.json().catch(() => ({}))) as object))
}

export async function DELETE(_: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => unpublishPin(uid, (await params).id))
}
