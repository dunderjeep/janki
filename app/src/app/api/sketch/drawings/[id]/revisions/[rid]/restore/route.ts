import { NextRequest } from 'next/server'
import { asUser, restoreRevision } from '@/lib/sketch/store'

/** { baseVersion } — puts the revision back as a new save (the state it replaces joins the history). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; rid: string }> }) {
  return asUser(async (uid) => {
    const { id, rid } = await params
    const body = await req.json().catch(() => ({}))
    return restoreRevision(uid, id, rid, body.baseVersion)
  })
}
