import { NextRequest } from 'next/server'
import { asUser } from '@/lib/sketch/store'
import { drawForSlot } from '@/lib/sketch/art'

/** The slot's drawing: a new one with a frame at the slot's aspect, or the one it already has. */
export async function POST(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asUser(async (uid) => drawForSlot(uid, (await params).id))
}
