import { NextRequest } from 'next/server'
import { asUser } from '@/lib/sketch/store'
import { clearSlot } from '@/lib/sketch/art'

/** Empties the slot: sites get the dashed box again and its files stop being served. */
export async function POST(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asUser(async (uid) => clearSlot(uid, (await params).id))
}
