import type { NextRequest } from 'next/server'
import { asAgent } from '@/lib/agent/route'
import { agentProjects } from '@/lib/agent/view'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ domain: string }> }

export function GET(req: NextRequest, { params }: Params) {
  return asAgent(req, 'chains', async (uid) =>
    agentProjects(uid, (await params).domain, req.nextUrl.searchParams.get('done') === '1'))
}
