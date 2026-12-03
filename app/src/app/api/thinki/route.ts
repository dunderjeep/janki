import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { AppError } from '@janki/app-kit/api'
import { auth } from '@/auth'
import { ChainError } from '@/lib/chains/errors'
import { didForUser, syncNotes } from '@/lib/notesHost'
import {
  addItem, addThought, changeItem, defineCode, deleteThought, fromInbox, fromSource, fromTask, inboxInputs, listCodes, listThoughts, sendAction,
  setCodes, setPlace, toInbox, updateThought,
} from '@/lib/thinki/store'
import { otherInputs } from '@/lib/thinki/sources'
import { spar } from '@/lib/thinki/spar'

export const dynamic = 'force-dynamic'

/**
 * GET                                              { thoughts, inputs, codes }
 * POST { op: 'add', title, detail }                into the hopper
 *      { op: 'fromInbox', inboxId }                Next's inbox item into the hopper
 *      { op: 'update', id, title, detail }
 *      { op: 'place', id, place }                  IN | TO | LO | PO | SO | GO | DONE
 *      { op: 'delete', id }
 *      { op: 'item', id, stage, tool?, word?, text }
 *      { op: 'change', id, stage, index, kept? | text? | remove? }
 *      { op: 'send', id, index }                   a GO item to Next's inbox
 *      { op: 'fromSource', source, ref, title }    a pin or reading item into the hopper (it stays where it is)
 *      { op: 'fromTask', place, taskId }          a Next/Dough task into the hopper (it stays where it is)
 *      { op: 'toInbox', id }                       a hopper thought back to Next's inbox, to process there
 *      { op: 'codes', id, codes, meanings }        the thought's codes; new ones go in the code book
 *      { op: 'define', code, meaning }             what a code means
 *      { op: 'spar', id, stage, tool, word? }      { items }: Claude's suggestions, nothing written
 */
async function run(fn: (did: string, uid: string) => Promise<object | void>) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const did = await didForUser(session.user.id)
    if (!did) throw new ChainError('Link a Bluesky account to use your notes', 403)
    await syncNotes(did)
    return NextResponse.json((await fn(did, session.user.id)) ?? { ok: true })
  } catch (err) {
    if (err instanceof ChainError || err instanceof AppError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[thinki]', err)
    return NextResponse.json({ error: 'Something went wrong on the server' }, { status: 500 })
  }
}

export async function GET() {
  return run(async (did, uid) => {
    const [thoughts, inbox, codes] = await Promise.all([listThoughts(did), inboxInputs(did), listCodes(did)])
    return { thoughts, inputs: [...inbox, ...(await otherInputs(uid, thoughts))], codes }
  })
}

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}))
  const id = String(b.id ?? '')
  return run(async (did) => {
    switch (b.op) {
      case 'add': return addThought(did, b.title, b.detail)
      case 'fromInbox': return fromInbox(did, String(b.inboxId ?? ''))
      case 'update': return updateThought(did, id, b.title, b.detail)
      case 'place': return setPlace(did, id, b.place)
      case 'delete': return deleteThought(did, id)
      case 'item': return addItem(did, id, b.stage, b)
      case 'change': return changeItem(did, id, b.stage, Number(b.index), b)
      case 'send': return sendAction(did, id, Number(b.index))
      case 'fromSource':
        if (b.source !== 'porcupin' && b.source !== 'reading') throw new ChainError('From where?')
        return fromSource(did, b.source, String(b.ref ?? ''), b.title)
      case 'fromTask': return fromTask(did, String(b.place ?? ''), String(b.taskId ?? ''))
      case 'toInbox': return toInbox(did, id)
      case 'codes': return setCodes(did, id, b.codes, b.meanings ?? {})
      case 'define': return defineCode(did, b.code, b.meaning)
      case 'spar': return spar(did, id, b.stage, b.tool, b.word)
      default: throw new ChainError('What should happen to the thought?')
    }
  })
}
