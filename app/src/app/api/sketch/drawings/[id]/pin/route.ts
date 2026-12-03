import { NextRequest } from 'next/server'
import { asUser } from '@/lib/sketch/store'
import { pinSketch } from '@/lib/sketch/pin'

type Ctx = { params: Promise<{ id: string }> }

/** Puts the drawing in Porcupin (once), optionally on a project: { boardId? } → { pin }. */
export async function POST(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const body = await req.json().catch(() => ({}))
    const boardId = typeof body.boardId === 'string' && body.boardId ? body.boardId : null
    return { pin: await pinSketch(uid, (await params).id, boardId) }
  })
}
