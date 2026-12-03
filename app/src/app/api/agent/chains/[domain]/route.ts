import type { NextRequest } from 'next/server'
import { asAgent, jsonBody } from '@/lib/agent/route'
import { domainFor } from '@/lib/chains/domains'
import { applyOp, ChainError } from '@/lib/chains/store'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ domain: string }> }

/** One edit to a domain's outline, exactly as the Dough and Next pages make them. */
export function POST(req: NextRequest, { params }: Params) {
  return asAgent(req, 'chains', async (uid) => {
    const domain = domainFor((await params).domain)
    if (!domain) throw new ChainError('domain is money or life', 404)
    return { ok: true, id: await applyOp(uid, domain, await jsonBody(req)) }
  })
}
