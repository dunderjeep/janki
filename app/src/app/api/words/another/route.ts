import { NextRequest } from 'next/server'
import { addWordFor, wordsFor } from '@/lib/words'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from '../../routine/day'

export const dynamic = 'force-dynamic'

/** One more word for the day: { date }. The first one stays; this one joins it. */
export async function POST(req: NextRequest) {
  const { date } = await req.json().catch(() => ({}))
  const day = dayParam(date)
  return notesRoute(async (did) => {
    await addWordFor(did, day)
    return wordsFor(did, day)
  })
}
