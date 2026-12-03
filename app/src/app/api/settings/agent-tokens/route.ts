import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/auth'
import { createToken, listTokens, revokeToken, SCOPE_LABELS, SCOPES } from '@/lib/agent/tokens'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

async function uid() {
  const session = await auth()
  return session?.user?.id ?? null
}

const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })

/** Your agent tokens (never the tokens themselves), and the scopes there are. */
export async function GET() {
  const id = await uid()
  if (!id) return unauthorized()
  return NextResponse.json({ tokens: await listTokens(id), scopes: SCOPES.map((s) => ({ key: s, label: SCOPE_LABELS[s] })) }, { headers: NO_STORE })
}

/** { name, scopes } → { token, info }. The token is shown this once. */
export async function POST(req: NextRequest) {
  const id = await uid()
  if (!id) return unauthorized()
  const body = await req.json().catch(() => ({}))
  try {
    const made = await createToken(id, String(body.name ?? ''), Array.isArray(body.scopes) ? body.scopes.map(String) : [])
    return NextResponse.json(made, { headers: NO_STORE })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400, headers: NO_STORE })
  }
}

/** ?id=… revokes that token at once. */
export async function DELETE(req: NextRequest) {
  const id = await uid()
  if (!id) return unauthorized()
  const tokenId = req.nextUrl.searchParams.get('id') ?? ''
  if (!(await revokeToken(id, tokenId))) return NextResponse.json({ error: 'No such token' }, { status: 404, headers: NO_STORE })
  return NextResponse.json({ ok: true }, { headers: NO_STORE })
}
