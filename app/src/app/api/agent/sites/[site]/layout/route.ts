/**
 * Agent (scope "sites"): the front page's layout, as the site editor has it.
 *
 *   GET                       the draft blocks, their version, and the published rev
 *   PUT  {blocks, version}    saves the draft; 409 (nothing written) when it changed since `version`
 *   POST {version}            publishes the draft, which must still be at `version`
 */
import { NextResponse, type NextRequest } from 'next/server'
import { asAgent, jsonBody } from '@/lib/agent/route'
import { layoutState, publishLayout, saveLayout } from '@/lib/sites/layout'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ site: string }> }

export function GET(req: NextRequest, { params }: Ctx) {
  return asAgent(req, 'sites', async (uid) => layoutState(uid, (await params).site))
}

export function PUT(req: NextRequest, { params }: Ctx) {
  return asAgent(req, 'sites', async (uid) => {
    const result = await saveLayout(uid, (await params).site, await jsonBody(req))
    return 'conflict' in result ? NextResponse.json(result, { status: 409, headers: { 'Cache-Control': 'no-store' } }) : result
  })
}

export function POST(req: NextRequest, { params }: Ctx) {
  return asAgent(req, 'sites', async (uid) => publishLayout(uid, (await params).site, await jsonBody(req)))
}
