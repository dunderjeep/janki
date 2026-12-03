import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { AppError } from '@janki/app-kit/api'
import { auth } from '@/auth'
import { ChainError } from '@/lib/chains/errors'
import { didForUser, syncNotes } from '@/lib/notesHost'
import { calendarRange, createEvent, finishEntry, moveEntry, removeEntry, updateEntry, type EntryRef, type EventInput } from '@/lib/calendar'

export const dynamic = 'force-dynamic'

/**
 * GET  ?from=YYYY-MM-DD&to=YYYY-MM-DD        { entries, dailies }
 * POST { op: 'create', event }                a new event in schedule.org
 *      { op: 'update', ref, event, notesEditable? }
 *      { op: 'move', ref, to: { date, time, endTime } }   { series }
 *      { op: 'remove', ref }
 *      { op: 'done', ref }
 */
async function run(fn: (did: string) => Promise<object | void>) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const did = await didForUser(session.user.id)
    if (!did) throw new ChainError('Link a Bluesky account to use your notes', 403)
    await syncNotes(did)
    return NextResponse.json((await fn(did)) ?? { ok: true })
  } catch (err) {
    if (err instanceof ChainError || err instanceof AppError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[calendar]', err)
    return NextResponse.json({ error: 'Something went wrong on the server' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  const from = req.nextUrl.searchParams.get('from') ?? ''
  const to = req.nextUrl.searchParams.get('to') ?? ''
  return run((did) => calendarRange(did, from, to))
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const ref = body.ref as EntryRef
  const event = body.event as EventInput
  return run(async (did) => {
    switch (body.op) {
      case 'create': return createEvent(did, event)
      case 'update': return updateEntry(did, ref, event, { notesEditable: body.notesEditable === true })
      case 'move': return moveEntry(did, ref, body.to)
      case 'remove': return removeEntry(did, ref)
      case 'done': return { state: await finishEntry(did, ref) }
      default: throw new ChainError('What should the calendar do?')
    }
  })
}
