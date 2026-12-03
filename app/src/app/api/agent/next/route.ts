import type { NextRequest } from 'next/server'
import { asAgent } from '@/lib/agent/route'
import { agentNext } from '@/lib/agent/view'

export const dynamic = 'force-dynamic'

export function GET(req: NextRequest) {
  return asAgent(req, 'chains', (uid) => agentNext(uid))
}
