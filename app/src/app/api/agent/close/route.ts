import type { NextRequest } from 'next/server'
import { asAgent, jsonBody } from '@/lib/agent/route'
import { closeToday, closingPlan, teeUp } from '@/lib/dough/close'
import { ChainError } from '@/lib/chains/store'

export const dynamic = 'force-dynamic'

/** Dough's closing plan: what got done today, and the step proposed for tomorrow in each active project. */
export function GET(req: NextRequest) {
  return asAgent(req, 'chains', (uid) => closingPlan(uid))
}

/**
 * { picks: [{ frontId, stepId }] } closes the day: each step teed up for tomorrow.
 * { stepId, day? } tees up one step (day YYYY-MM-DD, default tomorrow).
 */
export function POST(req: NextRequest) {
  return asAgent(req, 'chains', async (uid) => {
    const body = await jsonBody(req)
    if (Array.isArray(body.picks)) return { ok: true, ...(await closeToday(uid, body.picks)) }
    if (typeof body.stepId !== 'string') throw new ChainError('Give picks, or a stepId')
    if (body.day != null && typeof body.day !== 'string') throw new ChainError('day is YYYY-MM-DD')
    return { ok: true, ...(await teeUp(uid, body.stepId, (body.day as string | undefined) ?? undefined)) }
  })
}
