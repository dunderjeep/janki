/**
 * Close today: tee up tomorrow's step for each front you pick. Teeing up is
 * setting the step's SCHEDULED to tomorrow (Next's snooze), so tomorrow those
 * steps are what the Dough badge counts.
 */
import 'server-only'
import { domainFor } from '@/lib/chains/domains'
import { applyOp, ChainError, domainView } from '@/lib/chains/store'
import { findNode } from '@/lib/chains/tree'
import { today } from '@/lib/chains/route'
import { doughView } from './view'
import { addDays, closePlan, staleTeeUps, type ClosePlan } from './rhythm'

const money = () => domainFor('money')!

export async function closingPlan(uid: string): Promise<ClosePlan> {
  const v = await doughView(uid)
  return closePlan(v.fronts, (id) => v.signals.fronts[id]?.lastMoved ?? null, v.today)
}

export type Pick = { frontId: string; stepId: string }

const ID = /^[0-9a-f-]{8,64}$/i

/** Checks the picks against the outline: each step must be an open step inside its front. */
function parsePicks(raw: unknown): Pick[] {
  if (!Array.isArray(raw) || raw.length > 100) throw new ChainError('picks must be a list of { frontId, stepId }')
  return raw.map((p) => {
    const frontId = (p as Pick)?.frontId, stepId = (p as Pick)?.stepId
    if (typeof frontId !== 'string' || !ID.test(frontId) || typeof stepId !== 'string' || !ID.test(stepId)) {
      throw new ChainError('Each pick needs a frontId and a stepId')
    }
    return { frontId, stepId }
  })
}

/** Tees up one step for `day` (default tomorrow). The same as snoozing it to that day. */
export async function teeUp(uid: string, stepId: string, day?: string): Promise<{ id: string; day: string }> {
  const when = day ?? addDays(today(), 1)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(when)) throw new ChainError('day is YYYY-MM-DD')
  await applyOp(uid, money(), { op: 'set', id: stepId, field: 'snooze', value: when })
  return { id: stepId, day: when }
}

/**
 * Tees up each picked step for tomorrow and clears the front's other
 * date-only tee-ups for today or earlier. Fronts not picked are left alone.
 */
export async function closeToday(uid: string, raw: unknown): Promise<{ tomorrow: string; teed: { front: string; step: string }[]; cleared: number }> {
  const picks = parsePicks(raw)
  const view = await domainView(uid, money())
  const day = today()
  const tomorrow = addDays(day, 1)
  const plan: { front: string; step: string; stepId: string; stale: string[] }[] = []
  for (const p of picks) {
    const found = findNode(view.fronts, p.stepId)
    if (!found || found.front.id !== p.frontId) throw new ChainError('A picked step is not in that project any more; reload and try again', 409)
    if (!found.node.todo || found.node.done || found.node.someday) throw new ChainError(`"${found.node.title}" is not an open step`, 409)
    plan.push({ front: found.front.title, step: found.node.title, stepId: p.stepId, stale: staleTeeUps(found.front, p.stepId, day) })
  }
  let cleared = 0
  for (const p of plan) {
    await applyOp(uid, money(), { op: 'set', id: p.stepId, field: 'snooze', value: tomorrow })
    for (const id of p.stale) {
      await applyOp(uid, money(), { op: 'set', id, field: 'snooze', value: '' })
      cleared++
    }
  }
  return { tomorrow, teed: plan.map(({ front, step }) => ({ front, step })), cleared }
}
