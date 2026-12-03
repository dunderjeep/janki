import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { AppError } from '@janki/app-kit/api'
import { auth } from '@/auth'
import { ChainError } from '@/lib/chains/errors'
import { didForUser, syncNotes } from '@/lib/notesHost'
import {
  addEvent, addNote, addReminder, createContact, deleteContact, finishReminder, listContacts, mostActive, removeItem, removePhoto, setDates,
  setPhoto, updateContact, updateEvent,
} from '@/lib/contacts'

export const dynamic = 'force-dynamic'

/**
 * GET  ?top=5                                   { contacts, today, file } (top: only the most active n)
 * POST { op: 'create', contact }                { id }
 *      { op: 'update', id, contact }
 *      { op: 'delete', id }
 *      { op: 'dates', id, dates }               birthdays and anniversaries
 *      { op: 'addEvent', id, event }            { id }
 *      { op: 'updateEvent', id, item, event }
 *      { op: 'addReminder', id, item, reminder } { id }   item is the event
 *      { op: 'reminderDone', id, item, done }
 *      { op: 'addNote', id, text }              { id }
 *      { op: 'remove', id, item }               an event, note or reminder
 *      { op: 'removePhoto', id }
 *      multipart: id, photo (an image file)     { photo } their picture's content ID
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
    console.error('[contacts]', err)
    return NextResponse.json({ error: 'Something went wrong on the server' }, { status: 500 })
  }
}

const id = (v: unknown, what = 'Which contact') => {
  if (typeof v !== 'string' || !v || v.length > 80) throw new ChainError(`${what}?`)
  return v
}

export async function GET(req: NextRequest) {
  const top = Number(req.nextUrl.searchParams.get('top'))
  return run(async (did) => {
    const all = await listContacts(did)
    return Number.isInteger(top) && top > 0 ? { ...all, contacts: mostActive(all.contacts, all.today, Math.min(top, 20)) } : all
  })
}

export async function POST(req: NextRequest) {
  if (req.headers.get('content-type')?.startsWith('multipart/form-data')) {
    const form = await req.formData().catch(() => null)
    const file = form?.get('photo')
    return run(async (did) => {
      if (!(file instanceof File)) throw new ChainError('Which picture?')
      return setPhoto(did, id(form?.get('id')), new Uint8Array(await file.arrayBuffer()), file.type)
    })
  }
  const b = await req.json().catch(() => ({}))
  return run(async (did) => {
    switch (b.op) {
      case 'create': return createContact(did, b.contact ?? {})
      case 'update': return updateContact(did, id(b.id), b.contact ?? {})
      case 'delete': return deleteContact(did, id(b.id))
      case 'dates': return setDates(did, id(b.id), b.dates)
      case 'addEvent': return addEvent(did, id(b.id), b.event ?? {})
      case 'updateEvent': return updateEvent(did, id(b.id), id(b.item, 'Which event'), b.event ?? {})
      case 'addReminder': return addReminder(did, id(b.id), id(b.item, 'Which event'), b.reminder ?? {})
      case 'reminderDone': return finishReminder(did, id(b.id), id(b.item, 'Which reminder'), b.done !== false)
      case 'addNote': return addNote(did, id(b.id), b.text)
      case 'removePhoto': return removePhoto(did, id(b.id))
      case 'remove': return removeItem(did, id(b.id), id(b.item, 'Which one'))
      default: throw new ChainError('What should happen?')
    }
  })
}
