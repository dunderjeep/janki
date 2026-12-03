import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { AppError } from '@janki/app-kit/api'
import { ChainError } from '@/lib/chains/errors'
import { PorcupinError } from '@/lib/porcupin/store'
import { verifyToken, type Scope } from './tokens'

const NO_STORE = { 'Cache-Control': 'no-store' }

/**
 * Runs an /api/agent route as the owner of the request's agent token
 * ("Authorization: Bearer jk_…"), if the token has `scope`. Browser sessions
 * do not count here: these routes are only for tokens.
 */
export async function asAgent(req: NextRequest, scope: Scope, run: (uid: string) => Promise<Response | object>): Promise<Response> {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')
  const who = m ? await verifyToken(m[1]) : null
  if (!who) return NextResponse.json({ error: 'A valid agent token is needed (Settings → Agent access)' }, { status: 401, headers: NO_STORE })
  if (!who.scopes.includes(scope)) return NextResponse.json({ error: `This token may not use ${scope}` }, { status: 403, headers: NO_STORE })
  try {
    const result = await run(who.uid)
    return result instanceof Response ? result : NextResponse.json(result, { headers: NO_STORE })
  } catch (err) {
    if (err instanceof ChainError || err instanceof AppError || err instanceof PorcupinError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE })
    if (err instanceof AgentError) return NextResponse.json({ error: err.message }, { status: 400, headers: NO_STORE })
    console.error('[agent]', err)
    return NextResponse.json({ error: 'Something went wrong on the server' }, { status: 500, headers: NO_STORE })
  }
}

/** A refusal to show the caller (400). */
export class AgentError extends Error {}

export async function jsonBody(req: NextRequest): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AgentError('Expected a JSON object')
  return body as Record<string, unknown>
}
