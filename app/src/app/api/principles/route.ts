import { NextRequest, NextResponse } from 'next/server'
import { editPrinciple, principlesDay } from '@/lib/principles'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from '../routine/day'

export const dynamic = 'force-dynamic'

/** The principle for a day (?date=), and all of them with two weeks of practice. */
export async function GET(req: NextRequest) {
  return notesRoute((did) => principlesDay(did, dayParam(req.nextUrl.searchParams.get('date'))))
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

/**
 * One change to principles.org:
 * { op: 'add', raw, when?, then? } · { op: 'update', id, raw?, when?, then?, paused? }
 * { op: 'delete', id } · { op: 'pick', id } · { op: 'log', id, ok, note? }
 * Each with the day it is about as `date`.
 */
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null) as Record<string, unknown> | null
  if (!b || !['add', 'update', 'delete', 'pick', 'log'].includes(String(b.op))) {
    return NextResponse.json({ error: 'op must be add, update, delete, pick or log' }, { status: 400 })
  }
  const date = dayParam(b.date)
  if (b.op !== 'add' && !str(b.id)) return NextResponse.json({ error: 'id is required' }, { status: 400 })
  if (b.op === 'add' && !str(b.raw)?.trim()) return NextResponse.json({ error: 'A principle needs a name' }, { status: 400 })
  if (b.op === 'log' && typeof b.ok !== 'boolean') return NextResponse.json({ error: 'ok must be true or false' }, { status: 400 })
  return notesRoute(async (did) => {
    const id = str(b.id)!
    if (b.op === 'add') await editPrinciple(did, { op: 'add', raw: str(b.raw)!, when: str(b.when), then: str(b.then) })
    else if (b.op === 'update') await editPrinciple(did, { op: 'update', id, raw: str(b.raw), when: str(b.when), then: str(b.then), paused: typeof b.paused === 'boolean' ? b.paused : undefined })
    else if (b.op === 'delete') await editPrinciple(did, { op: 'delete', id })
    else if (b.op === 'pick') await editPrinciple(did, { op: 'pick', id, date })
    else await editPrinciple(did, { op: 'log', id, date, ok: b.ok as boolean, note: str(b.note) })
    return principlesDay(did, date)
  })
}
