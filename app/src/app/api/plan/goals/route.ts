import { NextRequest, NextResponse } from 'next/server'
import { goalOp, planDay, type GoalOp } from '@/lib/plan'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from '../../routine/day'

export const dynamic = 'force-dynamic'

/** Adds, ticks or removes one of the day's goals: { date, op, raw, line?, want? }. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as (GoalOp & { date?: string }) | null
  if (!body || typeof body.raw !== 'string' || !body.raw.trim()) return NextResponse.json({ error: 'raw is required' }, { status: 400 })
  if (body.op !== 'add' && !(Number.isInteger(body.line) && body.line > 0)) return NextResponse.json({ error: 'line is required' }, { status: 400 })
  if (body.op === 'tick' && body.want !== 'done' && body.want !== 'open') return NextResponse.json({ error: 'want must be done or open' }, { status: 400 })
  if (!['add', 'tick', 'delete'].includes(body.op)) return NextResponse.json({ error: 'op must be add, tick or delete' }, { status: 400 })
  const date = dayParam(body.date)
  return notesRoute(async (did) => {
    await goalOp(did, date, body)
    return planDay(did, date)
  })
}
