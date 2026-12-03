import { NextRequest, NextResponse } from 'next/server'
import { isList, routineDay, tickHabit } from '@/lib/routine'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from '../day'

export const dynamic = 'force-dynamic'

/**
 * Sets how many times a habit is done on a day: { date, key, done }. The
 * count wanted is sent, not "toggle", so a double click can't undo itself.
 */
export async function POST(req: NextRequest) {
  const { date, key, done, list: l } = await req.json()
  const list = isList(l) ? l : 'routine'
  if (typeof key !== 'string' || !key || !Number.isInteger(done) || done < 0) {
    return NextResponse.json({ error: 'key and done are required' }, { status: 400 })
  }
  const day = dayParam(date)
  return notesRoute(async (did) => {
    await tickHabit(did, day, key, done, list)
    return routineDay(did, day, list)
  })
}
