/**
 * Site domains: SITE_HOSTS names the hosts that are a website rather than
 * janki, as `host=site` pairs:
 *
 *     SITE_HOSTS=cliffordcoulter.com=cc,www.cliffordcoulter.com=cc,blackriver.studio=cc,dunderjeep.com=cc
 *
 * On such a host the middleware rewrites every request into the site's pages
 * (/ → /site/cc, /no → /site/cc/no, /writing/x → /site/cc/writing/x) or to
 * the public file routes its pages use (/art/…, /writing/_files/… and the
 * page layout's /page-files/…), and
 * nothing else of janki can be reached there: /next, /login, /api/… all land
 * on the site's own 404 page. Other hosts are janki as before.
 *
 * Pure and dependency-free: the middleware runs it on the edge runtime.
 */

/** The request header the middleware sets on a rewrite: the site's host. Stripped from every other request. */
export const SITE_HOST_HEADER = 'x-janki-site-host'

export type SiteHosts = ReadonlyMap<string, string>

const HOST = /^[a-z0-9.-]{1,253}$/
const SITE = /^[a-z0-9-]{1,32}$/

/** `host=site,…` → host → site. Malformed pairs are left out. */
export function parseSiteHosts(env: string | undefined): SiteHosts {
  const out = new Map<string, string>()
  for (const pair of (env ?? '').split(',')) {
    const [host, site, extra] = pair.split('=').map((s) => s.trim().toLowerCase())
    if (extra === undefined && host && site && HOST.test(host) && SITE.test(site)) out.set(host, site)
  }
  return out
}

/** The Host header's name, lower-case, without a port. */
export const hostName = (host: string | null) => (host ?? '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')

/**
 * STARCADE (lib/sites/starcade.ts) is cc's: /starcade/<path> → its route.
 * The folder itself only with its slash (siteRedirect), as the game's
 * files load each other by relative paths.
 */
const STARCADE = /^\/starcade\/((?:[A-Za-z0-9][A-Za-z0-9._-]*\/)*(?:[A-Za-z0-9][A-Za-z0-9._-]*)?)$/
export function starcadeRewrite(site: string, pathname: string): string | null {
  const m = site === 'cc' ? STARCADE.exec(pathname) : null
  // The folder itself: the route with no path (index.html).
  return m ? (m[1] ? `/api/sites/cc/starcade/${m[1]}` : '/api/sites/cc/starcade') : null
}

/**
 * A path answered with a redirect instead: /starcade → /starcade/ (on cc),
 * and any other path with a trailing slash → without it (what Next did
 * itself before STARCADE needed its slash: next.config.ts).
 */
export function siteRedirect(site: string, pathname: string): string | null {
  if (site === 'cc' && pathname === '/starcade') return '/starcade/'
  return trailingSlashRedirect(pathname)
}

/** /about/ → /about, as Next does by default; never the root, never STARCADE's folders. */
export function trailingSlashRedirect(pathname: string): string | null {
  if (pathname.length <= 1 || !pathname.endsWith('/')) return null
  if (/^(?:\/site\/cc)?\/starcade\//.test(pathname)) return null
  const to = pathname.replace(/\/+$/, '')
  return to || '/'
}

/** The writing site keys whose images a site's pages show (cc and cc-no for cc). */
const writingKeys = (site: string) => [site, `${site}-no`]

/**
 * Where a request on a site's host goes: a path inside janki to rewrite to.
 * Anything that is not the site's or its files' goes to the site's pages too,
 * which answer it with their 404 page.
 */
export function siteRewrite(site: string, pathname: string): string {
  const game = starcadeRewrite(site, pathname)
  if (game) return game
  const art = /^\/art\/([^/]+\/[^/]+)$/.exec(pathname)
  if (art) return `/api/sketch/art/files/${art[1]}`
  const files = /^\/writing\/_files\/([a-z0-9-]{1,32})\/(writing\/[^/]+)$/.exec(pathname)
  if (files && writingKeys(site).includes(files[1])) return `/api/sites/${files[1]}/files/${files[2]}`
  const page = /^\/page-files\/([0-9a-f]{32}\.(?:jpg|png|gif|webp|svg))$/.exec(pathname)
  if (page) return `/api/sites/${site}/page-files/${page[1]}`
  return `/site/${site}${pathname === '/' ? '' : pathname}`
}
