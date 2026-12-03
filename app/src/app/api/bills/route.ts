import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { AppError } from '@janki/app-kit/api'
import { auth } from '@/auth'
import { ChainError } from '@/lib/chains/errors'
import { didForUser, syncNotes } from '@/lib/notesHost'
import { addBill, listBills, payBill, setPayOn, updateBill, type BillInput, type BillRef } from '@/lib/bills'

export const dynamic = 'force-dynamic'

/**
 * GET                                       { today, open, paid, bokkiAccounts }
 * POST { op: 'add', bill }                  a new bill under * Bills in tasks.org
 *      { op: 'update', ref, bill }
 *      { op: 'payOn', ref, date | null }    the day you mean to pay (SCHEDULED)
 *      { op: 'pay', ref, paidOn }           { bokkiUrl }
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
    console.error('[bills]', err)
    return NextResponse.json({ error: 'Something went wrong on the server' }, { status: 500 })
  }
}

export async function GET() {
  return run((did) => listBills(did))
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const ref = body.ref as BillRef
  const bill = body.bill as BillInput
  return run(async (did) => {
    switch (body.op) {
      case 'add': return addBill(did, bill)
      case 'update': return updateBill(did, ref, bill)
      case 'payOn': return setPayOn(did, ref, body.date ?? null)
      case 'pay': return payBill(did, ref, body.paidOn)
      default: throw new ChainError('What should happen to the bill?')
    }
  })
}
