import type { NextRequest } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { addAttachment, listAttachments } from '@/lib/dough/frontAttachments'
import { frontId } from '@/lib/dough/frontFiles'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** The Porcupin pins and Scatterbrain items on a front's or project's page. */
export function GET(_req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => ({ attachments: await listAttachments(uid, frontId((await params).id)) }))
}

/** { kind: 'pin' | 'scatterbrain', refId } */
export function POST(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => ({
    attachments: await addAttachment(uid, frontId((await params).id), (await req.json().catch(() => ({}))) ?? {}),
  }))
}
