import { NextRequest } from 'next/server'
import { asUser } from '@/lib/sketch/store'
import { galleryFor, updateGalleryText, withdrawDrawingGallery } from '@/lib/sketch/art'

type Ctx = { params: Promise<{ id: string }> }

/** { title?, caption?, alt? } for a public drawing, without new art. (Making it public is a publish.) */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => ({ gallery: await updateGalleryText(uid, (await params).id, await req.json().catch(() => ({}))) }))
}

/** Makes it private again: off the gallery, and its files stop being served. */
export async function DELETE(_: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const id = (await params).id
    await withdrawDrawingGallery(uid, id)
    return { gallery: await galleryFor(uid, id) }
  })
}
