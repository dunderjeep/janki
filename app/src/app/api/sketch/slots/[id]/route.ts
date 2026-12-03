import { NextRequest } from 'next/server'
import { asUser } from '@/lib/sketch/store'
import { updateSlot } from '@/lib/sketch/art'

type Ctx = { params: Promise<{ id: string }> }

/** { label?, alt? } — a slot's key and aspect are what sites rely on, so they don't change here. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => updateSlot(uid, (await params).id, await req.json().catch(() => ({}))))
}
