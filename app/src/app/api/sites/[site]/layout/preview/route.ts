/**
 * The sites owner, signed in: POST {url} — what that link shows when shared
 * (title, description, preview image), the image saved as a pin of theirs.
 * For the layout editor's "Fill from the link" on a card (lib/sites/linkPreview.ts).
 */
import { NextRequest, NextResponse } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { ChainError } from '@/lib/chains/errors'
import { PorcupinError } from '@/lib/porcupin/store'
import { linkPreview } from '@/lib/sites/linkPreview'
import { isSiteOwner } from '@/lib/sites/web/data'
import { webSite } from '@/lib/sites/web/where'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ site: string }> }) {
  return asUser(async (uid) => {
    if (!webSite((await params).site) || !isSiteOwner(uid)) throw new ChainError('Not found', 404)
    const body = (await req.json().catch(() => ({}))) as { url?: unknown }
    try {
      return NextResponse.json(await linkPreview(uid, body.url as string), { headers: { 'Cache-Control': 'no-store' } })
    } catch (err) {
      if (err instanceof PorcupinError) throw new ChainError(err.message, err.status === 415 ? 422 : (err.status ?? 422))
      throw err
    }
  })
}
