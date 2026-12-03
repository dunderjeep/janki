import { NextRequest, NextResponse } from 'next/server'
import { notesRoute } from '@/lib/notesHost'
import { devices, publicKey, subscribe, unsubscribe, type Subscription } from '@/lib/push'

export const dynamic = 'force-dynamic'

/** The key to subscribe with, and this person's devices. */
export async function GET() {
  return notesRoute(async (did) => ({
    publicKey: publicKey(),
    devices: (await devices(did)).map((d) => ({ endpoint: d.endpoint, label: d.label, tz: d.tz, since: d.created_at })),
  }))
}

/** A device says yes: { subscription, tz, label }. */
export async function POST(req: NextRequest) {
  const { subscription, tz, label } = await req.json() as { subscription?: Subscription; tz?: string; label?: string }
  if (!publicKey()) return NextResponse.json({ error: 'Push is not set up on this server (VAPID keys)' }, { status: 503 })
  return notesRoute(async (did) => {
    try { await subscribe(did, subscription as Subscription, tz, label) } catch (err) {
      return NextResponse.json({ error: (err as Error).message }, { status: 400 })
    }
    return { ok: true }
  })
}

/** A device stops: { endpoint }. */
export async function DELETE(req: NextRequest) {
  const { endpoint } = await req.json() as { endpoint?: string }
  if (typeof endpoint !== 'string') return NextResponse.json({ error: 'endpoint is required' }, { status: 400 })
  return notesRoute(async (did) => { await unsubscribe(did, endpoint); return { ok: true } })
}
