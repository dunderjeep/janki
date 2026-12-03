import type { NextRequest } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { closeToday, closingPlan } from '@/lib/dough/close'

export const dynamic = 'force-dynamic'

/** What got done today, and the step proposed for tomorrow in each active front. */
export function GET() {
  return asUser((uid) => closingPlan(uid))
}

/** { picks: [{ frontId, stepId }] }: tees each step up for tomorrow. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  return asUser(async (uid) => ({ ok: true, ...(await closeToday(uid, (body as { picks?: unknown }).picks)) }))
}
