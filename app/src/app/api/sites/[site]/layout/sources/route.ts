/** The sites owner, signed in: the pins, boards and published drawings the layout editor picks from. */
import { NextRequest, NextResponse } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { layoutSources } from '@/lib/sites/layout'
import { webSite } from '@/lib/sites/web/where'

export const dynamic = 'force-dynamic'

export async function GET(_: NextRequest, { params }: { params: Promise<{ site: string }> }) {
  return asUser(async (uid) => {
    if (!webSite((await params).site)) return NextResponse.json({ error: 'There is no such site' }, { status: 404 })
    return NextResponse.json(await layoutSources(uid, (await params).site), { headers: { 'Cache-Control': 'private, no-store' } })
  })
}
