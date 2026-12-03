/**
 * The sites owner, signed in: publish the front page's layout draft.
 *
 *   POST {version}  freezes the draft (which must still be at that version) as the next rev
 *   DELETE          withdraws every rev: the page has its built-in order again
 */
import { NextRequest, NextResponse } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { publishLayout, unpublishLayout } from '@/lib/sites/layout'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ site: string }> }

export async function POST(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const body = (await req.json().catch(() => ({}))) as { version?: unknown }
    return NextResponse.json(await publishLayout(uid, (await params).site, body), { headers: { 'Cache-Control': 'no-store' } })
  })
}

export async function DELETE(_: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => NextResponse.json(await unpublishLayout(uid, (await params).site), { headers: { 'Cache-Control': 'no-store' } }))
}
