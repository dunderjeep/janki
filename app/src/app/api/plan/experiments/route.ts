import { NextRequest, NextResponse } from 'next/server'
import { judge, noteExperiment, planDay, startExperiment } from '@/lib/plan'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from '../../routine/day'

export const dynamic = 'force-dynamic'

const VERDICTS = new Set(['keep', 'adjust', 'drop'])
const str = (v: unknown) => (typeof v === 'string' ? v : '')

/**
 * { date, op: 'start', title, hypothesis, nextAction, days }
 * { date, op: 'note', id, note }
 * { date, op: 'judge', id, verdict, note, days }
 */
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null) as Record<string, unknown> | null
  if (!b) return NextResponse.json({ error: 'Expected a JSON body' }, { status: 400 })
  const date = dayParam(b.date)
  if (b.op !== 'start' && !str(b.id)) return NextResponse.json({ error: 'id is required' }, { status: 400 })
  if (b.op === 'judge' && !VERDICTS.has(str(b.verdict))) return NextResponse.json({ error: 'verdict must be keep, adjust or drop' }, { status: 400 })
  if (!['start', 'note', 'judge'].includes(str(b.op))) return NextResponse.json({ error: 'op must be start, note or judge' }, { status: 400 })
  return notesRoute(async (did) => {
    if (b.op === 'start') await startExperiment(did, date, { title: str(b.title), hypothesis: str(b.hypothesis), nextAction: str(b.nextAction), days: Number(b.days) })
    else if (b.op === 'note') await noteExperiment(did, date, str(b.id), str(b.note))
    else await judge(did, date, str(b.id), str(b.verdict) as 'keep' | 'adjust' | 'drop', str(b.note), Number(b.days))
    return planDay(did, date)
  })
}
