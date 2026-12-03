import type { NextRequest } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { removeAttachment } from '@/lib/dough/frontAttachments'

export const dynamic = 'force-dynamic'

/** Takes a pin or document off the page; it stays in Porcupin or Scatterbrain. */
export function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asUser(async (uid) => removeAttachment(uid, (await params).id))
}
