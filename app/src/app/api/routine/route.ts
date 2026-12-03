import { NextRequest } from 'next/server'
import { isList, routineDay } from '@/lib/routine'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from './day'

export const dynamic = 'force-dynamic'

/** The routine for a day (?date=YYYY-MM-DD, else today): each habit, today's ticks, two weeks back. */
export async function GET(req: NextRequest) {
  const date = dayParam(req.nextUrl.searchParams.get('date'))
  const l = req.nextUrl.searchParams.get('list')
  return notesRoute((did) => routineDay(did, date, isList(l) ? l : 'routine'))
}
