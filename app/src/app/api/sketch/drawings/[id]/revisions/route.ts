import { NextRequest } from 'next/server'
import { asUser, getDrawing } from '@/lib/sketch/store'
import { listRevisions } from '@/lib/sketch/history'

/** The drawing's history, newest first (the drawing itself is the current state). */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asUser(async (uid) => {
    const id = (await params).id
    await getDrawing(uid, id) // 404 if it isn't theirs
    return listRevisions(uid, id)
  })
}
