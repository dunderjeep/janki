import { NextRequest } from 'next/server'
import { asUser } from '@/lib/sketch/store'
import { listSlots, upsertSlot } from '@/lib/sketch/art'

export async function GET() {
  return asUser(async (uid) => listSlots(uid))
}

/** Adds a slot { key: "site/name", label, aspect: "W:H", alt?, sort? } (or updates the one with that key). */
export async function POST(req: NextRequest) {
  return asUser(async (uid) => upsertSlot(uid, await req.json().catch(() => ({}))))
}
