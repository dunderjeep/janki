/** Signed in: where this item is published as writing, the known sites, and the slug its title makes. */
import { NextRequest } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { writingOfItem } from '@/lib/sites/writing'

export const dynamic = 'force-dynamic'

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asUser(async (uid) => writingOfItem(uid, (await params).id))
}
