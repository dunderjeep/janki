import { NextRequest } from 'next/server'
import { asUser, deleteDrawing, getDrawing, MAX_SCENE_BYTES, saveDrawing, SketchError } from '@/lib/sketch/store'

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => getDrawing(uid, (await params).id))
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const text = await req.text()
    if (text.length > MAX_SCENE_BYTES) throw new SketchError('This drawing is too big to save (over 25 MB)', 413)
    return saveDrawing(uid, (await params).id, JSON.parse(text))
  })
}

export async function DELETE(_: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    await deleteDrawing(uid, (await params).id)
    return { ok: true }
  })
}
