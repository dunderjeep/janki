import type { NextRequest } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { frontId } from '@/lib/dough/frontFiles'
import { linkFrontSheet, listFrontSheets } from '@/lib/dough/frontSheets'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** The Sheets workbooks linked to a front's or project's page. Unlink with DELETE /api/dough/attachments/:id. */
export function GET(_req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => ({ sheets: await listFrontSheets(uid, frontId((await params).id)) }))
}

/** { workbookId } */
export function POST(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => ({
    sheets: await linkFrontSheet(uid, frontId((await params).id), (await req.json().catch(() => ({}))) ?? {}),
  }))
}
