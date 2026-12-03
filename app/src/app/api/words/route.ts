import { NextRequest } from 'next/server'
import { wordsFor } from '@/lib/words'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from '../routine/day'

export const dynamic = 'force-dynamic'

/** The day's random word (fetched the first time the day is asked for) and every word before it. */
export async function GET(req: NextRequest) {
  const date = dayParam(req.nextUrl.searchParams.get('date'))
  return notesRoute((did) => wordsFor(did, date))
}
