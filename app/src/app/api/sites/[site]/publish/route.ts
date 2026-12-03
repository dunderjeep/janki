/**
 * Signed in: publish a doc as a site's copy, or take the site's copy down.
 *
 *   POST   {doc}  freezes the doc's current text as the site's next rev
 *   DELETE        unpublishes: the site gets a 404 and keeps its built-in text
 */
import { NextRequest } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { publishCopy, unpublishCopy } from '@/lib/sites/copy'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ site: string }> }

export async function POST(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const body = (await req.json().catch(() => ({}))) as { doc?: unknown }
    return publishCopy(uid, (await params).site, body.doc)
  })
}

export async function DELETE(_: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => unpublishCopy(uid, (await params).site))
}
