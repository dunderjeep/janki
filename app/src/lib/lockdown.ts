/**
 * Lockdown: janki on the open internet (JANKI_LOCKDOWN=1, on Railway).
 *
 * On the laptop the sign-in gate covers a list of private apps and leaves the
 * rest open. On the internet that list is the wrong way round: everything needs
 * a sign-in except what is published on purpose. This is that short list.
 * Edge-safe: no Node imports (middleware uses it).
 */

export const lockedDown = (raw = process.env.JANKI_LOCKDOWN) => raw === '1' || raw === 'true'

/** Paths anyone may load, whatever the method. */
const OPEN_ANY = [
  /^\/login(\/|$)/,
  /^\/api\/auth(\/|$)/, // sign-in itself; link-bluesky and linked-accounts check the session
  /^\/api\/agent(\/|$)/, // agent tokens, no session: every route checks its bearer token (lib/agent/route.ts)
]

/** Paths anyone may GET (or HEAD): static files and what is published for the sites. */
const OPEN_GET = [
  /^\/_next\//,
  /^\/favicon\.ico$/,
  /^\/apple-icon\.png$/,
  /^\/manifest\.webmanifest$/,
  /^\/sw\.js$/, // the service worker that shows push notifications
  /^\/icons\/[A-Za-z0-9._-]+$/,
  /^\/logo-icon\.svg$/,
  /^\/robots\.txt$/,
  /^\/api\/health$/, // Railway's health check
  /^\/signed-out$/, // after sign-out: sends you on to the public site
  /^\/site(\/|$)/, // the public sites (the owner bar checks the session itself)
  /^\/api\/sites\/[a-z0-9-]{1,32}\/(copy\.json|writing\.json|files\/.+|page-files\/.+)$/,
  /^\/api\/sketch\/art\/.+$/,
  /^\/api\/sites\/cc\/starcade(\/.*)?$/, // STARCADE, the published game (lib/sites/starcade.ts)
]

export function isOpen(method: string, pathname: string): boolean {
  if (OPEN_ANY.some((r) => r.test(pathname))) return true
  if (method !== 'GET' && method !== 'HEAD') return false
  return OPEN_GET.some((r) => r.test(pathname))
}

export const isApi = (pathname: string) => pathname === '/api' || pathname.startsWith('/api/')
