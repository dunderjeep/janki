/** Railway's health check: the server is up. Says nothing else; open under lockdown. */
export const dynamic = 'force-dynamic'

export function GET() {
  return new Response('ok\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
}
