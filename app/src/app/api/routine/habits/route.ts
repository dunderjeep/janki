import { NextRequest, NextResponse } from 'next/server'
import { editRoutine, isList, routineDay } from '@/lib/routine'
import type { HabitEdit } from '@/lib/routine/text'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from '../day'

export const dynamic = 'force-dynamic'

const OPS = new Set(['add', 'update', 'delete', 'move'])

/** Adds, changes, removes or moves a habit in routine.org: { date, edit }. */
export async function POST(req: NextRequest) {
  const { date, edit, list: l } = await req.json() as { date?: string; edit?: HabitEdit; list?: unknown }
  const list = isList(l) ? l : 'routine'
  if (!edit || !OPS.has(edit.op)) return NextResponse.json({ error: 'edit.op must be add, update, delete or move' }, { status: 400 })
  if (edit.op === 'add' && typeof edit.raw !== 'string') return NextResponse.json({ error: 'A new habit needs raw text' }, { status: 400 })
  if (edit.op !== 'add' && typeof edit.key !== 'string') return NextResponse.json({ error: 'key is required' }, { status: 400 })
  if (edit.op === 'move' && edit.by !== 1 && edit.by !== -1) return NextResponse.json({ error: 'by must be 1 or -1' }, { status: 400 })
  const day = dayParam(date)
  return notesRoute(async (did) => {
    await editRoutine(did, edit, day, list)
    return routineDay(did, day, list)
  })
}
