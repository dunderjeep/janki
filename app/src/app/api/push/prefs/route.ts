import { NextRequest, NextResponse } from 'next/server'
import { notesRoute } from '@/lib/notesHost'
import { prefsOf, setPref } from '@/lib/push/prefs'

export const dynamic = 'force-dynamic'

/** The opt-in messages and whether each is on. */
export async function GET() {
  return notesRoute((did) => prefsOf(did))
}

/** { key: 'dough', enabled, at: 'HH:MM' } */
export async function PUT(req: NextRequest) {
  const { key, enabled, at } = await req.json().catch(() => ({})) as { key?: unknown; enabled?: unknown; at?: unknown }
  return notesRoute(async (did) => {
    try { await setPref(did, key, enabled, at) } catch (err) {
      return NextResponse.json({ error: (err as Error).message }, { status: 400 })
    }
    return prefsOf(did)
  })
}
