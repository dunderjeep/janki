import type { NextRequest } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { searchAttachables } from '@/lib/dough/frontAttachments'

export const dynamic = 'force-dynamic'

/** ?q= finds pins and Scatterbrain items to attach; empty q gives the latest of each. */
export function GET(req: NextRequest) {
  return asUser(async (uid) => ({ hits: await searchAttachables(uid, (req.nextUrl.searchParams.get('q') ?? '').slice(0, 200)) }))
}
