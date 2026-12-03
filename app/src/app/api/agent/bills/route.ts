import type { NextRequest } from 'next/server'
import { asAgent, jsonBody } from '@/lib/agent/route'
import { addBill, listBills, type BillInput } from '@/lib/bills'
import { ChainError } from '@/lib/chains/store'
import { didForUser, syncNotes } from '@/lib/notesHost'

export const dynamic = 'force-dynamic'

async function didOf(uid: string) {
  const did = await didForUser(uid)
  if (!did) throw new ChainError('Link a Bluesky account to use your notes', 403)
  await syncNotes(did)
  return did
}

export function GET(req: NextRequest) {
  return asAgent(req, 'bills', async (uid) => listBills(await didOf(uid)))
}

const FIELDS = ['payee', 'what', 'amount', 'currency', 'due', 'repeat', 'payOn', 'kid', 'account', 'invoice', 'books', 'notes'] as const

export function POST(req: NextRequest) {
  return asAgent(req, 'bills', async (uid) => {
    const body = await jsonBody(req)
    const input: Record<string, string | null> = {}
    for (const k of FIELDS) {
      const v = body[k]
      if (v != null && typeof v !== 'string') throw new ChainError(`${k} must be text`)
      input[k] = (v as string | undefined) ?? null
    }
    return { ok: true, ...(await addBill(await didOf(uid), input as unknown as BillInput)) }
  })
}
