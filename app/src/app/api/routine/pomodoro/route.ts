import { NextRequest } from 'next/server'
import { countPomodoro } from '@/lib/routine'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from '../day'

export const dynamic = 'force-dynamic'

/** A pomodoro focus session finished: count it towards the habit marked POMODORO. */
export async function POST(req: NextRequest) {
  const { date } = await req.json().catch(() => ({}))
  const day = dayParam(date)
  return notesRoute((did) => countPomodoro(did, day))
}
