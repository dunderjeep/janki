import { NextRequest } from 'next/server'
import { asUser } from '@/lib/porcupin/route'
import { createBoard, ensureBoard } from '@/lib/porcupin/store'

/** { name, ensure? } — with ensure, the project already called that is returned rather than refused. */
export async function POST(req: NextRequest) {
  return asUser(async (uid) => {
    const body = await req.json()
    return body.ensure ? ensureBoard(uid, body.name) : createBoard(uid, body.name)
  })
}
