/**
 * The sites owner, signed in: the front page's layout draft (lib/sites/layout.ts).
 *
 *   GET                  the draft, its version, and the published rev
 *   PUT {blocks, version} saves it; 409 (nothing written) when the draft changed since
 */
import { NextRequest, NextResponse } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { layoutState, saveLayout } from '@/lib/sites/layout'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ site: string }> }

const PRIVATE = { 'Cache-Control': 'private, no-store' }

export async function GET(_: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => NextResponse.json(await layoutState(uid, (await params).site), { headers: PRIVATE }))
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const body = (await req.json().catch(() => ({}))) as { blocks?: unknown; version?: unknown }
    const result = await saveLayout(uid, (await params).site, body)
    return NextResponse.json(result, { status: 'conflict' in result ? 409 : 200, headers: PRIVATE })
  })
}
