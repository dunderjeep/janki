/**
 * Where sign-out lands: SIGN_OUT_URL (on Railway, the public site,
 * https://example.com), else the sign-in page. Sign-out itself only
 * goes to janki's own origin, so it comes here and is sent on.
 */
export const dynamic = 'force-dynamic'

export function GET(req: Request) {
  const to = process.env.SIGN_OUT_URL?.trim()
  const target = to && /^https?:\/\//.test(to) ? to : new URL('/login', req.url).toString()
  return new Response(null, { status: 302, headers: { Location: target, 'Cache-Control': 'no-store' } })
}
