/**
 * Middleware: site domains, and the sign-in gate on janki's private apps.
 * Uses only the edge-safe authConfig — no Node.js modules, no DB access.
 * The JWT in the session cookie is validated cryptographically (no DB round-trip).
 *
 * Site domains (SITE_HOSTS, lib/sites/web/hosts.ts): a request whose Host is a
 * site's is rewritten into that site's public pages, and nothing else of janki
 * answers there. Every other host is janki, as below.
 *
 * /radio is gated because the Koch trainer's streak and level now live in the
 * account. Signed out it could only reach localStorage, which is exactly the
 * storage that kept losing the streak.
 *
 * /banki holds bank statements and the books built from them; /bokki the
 * business's books and receipt images; /porcupin personal photos;
 * /scatterbrain private writing and the org files it edits; /joblowski résumés and
 * the record of where they were sent; /nutrilabel the business's recipes;
 * /mail your mailboxes; /reading what you keep to read; /sheets your spreadsheets; /wishlist
 * your wishlists and who they are for; /cyber your security checks and rehearsal grades.
 *
 * Of the DunderJeep apps, Food Pairing Lab and NaNo keep one person's records,
 * and a Leopardy game is hosted from an account. Leopardy play and Babble are
 * open to guests (the API gives them a cookie identity).
 */
import NextAuth from 'next-auth'
import { authConfig } from './auth.config'
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server'
import { hostName, parseSiteHosts, SITE_HOST_HEADER, siteRedirect, siteRewrite, starcadeRewrite, trailingSlashRedirect } from '@/lib/sites/web/hosts'
import { isApi, isOpen, lockedDown } from '@/lib/lockdown'

const { auth } = NextAuth(authConfig)

const PROTECTED = ['/srs', '/site-editor', '/radio', '/banki', '/bokki', '/porcupin', '/sketch', '/scatterbrain', '/joblowski', '/nutrilabel', '/dough', '/next', '/project', '/daily', '/org', '/mail', '/reading', '/watching', '/listening', '/sheets', '/wishlist', '/thinki', '/cyber', '/gopher', '/food-pairing', '/nanoking', '/leopardy/host']

const SITE_HOSTS = parseSiteHosts(process.env.SITE_HOSTS)

const signInGate = auth((req) => {
  if (!req.auth) {
    const loginUrl = new URL('/login', req.url)
    loginUrl.searchParams.set('callbackUrl', req.url)
    return NextResponse.redirect(loginUrl)
  }
})

const LOCKED = lockedDown()

const lockedApi = auth((req) => {
  if (!req.auth) {
    return NextResponse.json({ error: 'Sign in first' }, { status: 401, headers: { 'Cache-Control': 'no-store' } })
  }
})

const notFound = () =>
  new NextResponse('Not found\n', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })

export default async function middleware(req: NextRequest, event: NextFetchEvent) {
  const { pathname } = req.nextUrl
  const host = hostName(req.headers.get('host'))
  const site = SITE_HOSTS.get(host)

  if (site) {
    // A site only shows pages: nothing on its domain takes a write.
    if (req.method !== 'GET' && req.method !== 'HEAD') return notFound()
    const to = siteRedirect(site, pathname)
    if (to) return NextResponse.redirect(new URL(to + req.nextUrl.search, req.url), 308)
    const headers = new Headers(req.headers)
    headers.set(SITE_HOST_HEADER, host)
    return NextResponse.rewrite(new URL(siteRewrite(site, pathname) + req.nextUrl.search, req.url), { request: { headers } })
  }

  // Next's trailing-slash redirect is off (next.config.ts): it's done here, for all but STARCADE.
  const unslashed = trailingSlashRedirect(pathname)
  if (unslashed) return NextResponse.redirect(new URL(unslashed + req.nextUrl.search, req.url), 308)

  // STARCADE in janki: /site/cc/starcade/… as on the site's domain (open to all, as the site is).
  if (pathname === '/site/cc/starcade') return NextResponse.redirect(new URL('/site/cc/starcade/' + req.nextUrl.search, req.url), 308)
  const game = pathname.startsWith('/site/cc/starcade/') ? starcadeRewrite('cc', pathname.slice('/site/cc'.length)) : null
  if (game) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return notFound()
    return NextResponse.rewrite(new URL(game + req.nextUrl.search, req.url))
  }

  // Only the rewrite above may say a request came by a site's domain (the site's pages read it).
  if ((pathname === '/site' || pathname.startsWith('/site/')) && req.headers.has(SITE_HOST_HEADER)) {
    const headers = new Headers(req.headers)
    headers.delete(SITE_HOST_HEADER)
    return NextResponse.next({ request: { headers } })
  }

  // On the internet (lib/lockdown.ts): everything but the published and the
  // sign-in pages needs a session. An API call gets a 401, a page the sign-in.
  if (LOCKED && !isOpen(req.method, pathname)) {
    if (isApi(pathname)) return lockedApi(req as Parameters<typeof lockedApi>[0], event as never)
    return signInGate(req as Parameters<typeof signInGate>[0], event as never)
  }

  if (PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return signInGate(req as Parameters<typeof signInGate>[0], event as never)
  }
  return NextResponse.next()
}

// Every path: on a site's domain nothing may slip past to janki.
export const config = {
  matcher: '/:path*',
}
