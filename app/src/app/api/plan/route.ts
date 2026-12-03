import { NextRequest } from 'next/server'
import { planDay } from '@/lib/plan'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from '../routine/day'

export const dynamic = 'force-dynamic'

/** The Plan tab for a day: goals, schedule, horizons, experiments. */
export async function GET(req: NextRequest) {
  return notesRoute((did) => planDay(did, dayParam(req.nextUrl.searchParams.get('date'))))
}
