import type { NextRequest } from 'next/server'
import { AppError } from '@janki/app-kit/api'
import { notesRoute } from '@/lib/notesHost'
import { homeOf, setHome, tripFromHome } from '@/lib/transit'

export const dynamic = 'force-dynamic'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const HM = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * GET                                    { home }
 * GET ?place=&date=&time=&tz=            { home, to, trip }: from home, there by that time
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams
  const place = q.get('place')?.trim()
  return notesRoute(async (did) => {
    if (!place) return { home: await homeOf(did) }
    const date = q.get('date') ?? '', time = q.get('time') ?? '', tz = q.get('tz') || 'Europe/Oslo'
    if (!ISO.test(date) || !HM.test(time)) throw new AppError('A trip needs a day and a time')
    return tripFromHome(did, place.slice(0, 300), date, time, tz)
  })
}

/** PUT { address }: where home is; empty forgets it. */
export async function PUT(req: NextRequest) {
  const { address } = await req.json() as { address?: unknown }
  return notesRoute(async (did) => ({ home: await setHome(did, address) }))
}
