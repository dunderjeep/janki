import { NextResponse, type NextRequest } from 'next/server'
import { verifyToken } from '@/lib/agent/tokens'

export const dynamic = 'force-dynamic'

/** Whether the token works, and what it may do. */
export async function GET(req: NextRequest) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')
  const who = m ? await verifyToken(m[1]) : null
  if (!who) return NextResponse.json({ error: 'A valid agent token is needed (Settings → Agent access)' }, { status: 401, headers: { 'Cache-Control': 'no-store' } })
  return NextResponse.json({
    ok: true,
    scopes: who.scopes,
    routes: {
      'GET /api/agent/projects/{money|life}?done=1': 'projects with open steps, next actions, waiting (chains)',
      'POST /api/agent/chains/{money|life}': 'one edit: {op:add,place:first|last|after,anchor?,title} | {op:set,id,field,value} | {op:move,id,parent?,index} | {op:delete,id} (chains)',
      'GET /api/agent/next': 'every domain\'s next actions in your order (chains)',
      'GET|POST /api/agent/close': 'Dough close-today plan; {picks:[{frontId,stepId}]} tees each up for tomorrow, or {stepId,day?} tees up one (chains)',
      'GET|PUT|POST /api/agent/sites/{site}/layout': 'front page layout draft; PUT {blocks,version} saves, POST {version} publishes (sites)',
      'GET|PUT|POST /api/agent/sites/{site}/copy': 'the site copy doc; PUT {markdown,expectedSha} saves, POST publishes (sites)',
      'GET|POST /api/agent/bills': 'list bills; add one {payee,what?,amount?,currency?,due,repeat?,payOn?,kid?,account?,invoice?,books?,notes?} (bills)',
    },
  }, { headers: { 'Cache-Control': 'no-store' } })
}
