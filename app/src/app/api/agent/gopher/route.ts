import type { NextRequest } from 'next/server'
import { asAgent, jsonBody } from '@/lib/agent/route'
import { applyRules } from '@/lib/gopher/rules'
import { reportFinding } from '@/lib/gopher/store'

export const dynamic = 'force-dynamic'

/**
 * POST { source, ref, title, status: ok|warn|fail|error, summary, items?, ranWhere?, why?, steps? }
 *   A sensor's report on one thing. Opens, updates or resolves that thing's
 *   Gopher case. Needs an agent token with the gopher scope.
 *   Then the rules run, so a rule in auto mode may decide the new case.
 *   → { case, opened, changed, resolved, ruled }
 */
export async function POST(req: NextRequest) {
  return asAgent(req, 'gopher', async (uid) => {
    const out = await reportFinding(uid, await jsonBody(req))
    const ruled = await applyRules(uid)
    return { ...out, ruled }
  })
}
