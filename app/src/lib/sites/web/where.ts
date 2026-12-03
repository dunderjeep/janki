/**
 * Where a site's page is being served, and the addresses on it. The same page
 * is at /site/cc/... inside janki and at /... on the site's own domain (the
 * middleware rewrites SITE_HOSTS there, hosts.ts), so every link and file URL
 * goes through here.
 */
import type { Lang } from './i18n'

export interface WebSite {
  key: string
  /** The public address: canonical links and og: tags point here. */
  origin: string
  name: string
  /** The site keys of the copy and writing for each language (SITE-COPY.md). */
  copy: Record<Lang, string>
  /** The art manifest's site key (ART-MANIFEST.md). */
  art: string
}

/** The sites janki renders itself. Only cc so far; blackriver.studio and dunderjeep.com show it too. */
export const WEB_SITES: Record<string, WebSite> = {
  cc: { key: 'cc', origin: 'https://cliffordcoulter.com', name: 'Clifford Coulter', copy: { en: 'cc', no: 'cc-no' }, art: 'cc' },
}

export const webSite = (key: string): WebSite | null => (Object.hasOwn(WEB_SITES, key) ? WEB_SITES[key] : null)

export interface Where {
  site: WebSite
  /** '' on the site's domain, '/site/cc' inside janki. */
  base: string
  /** Served on the site's own domain (a SITE_HOSTS rewrite). */
  onDomain: boolean
}

const enc = (path: string) => path.split('/').map(encodeURIComponent).join('/')

export const homePath = (w: Where, lang: Lang) => (lang === 'no' ? `${w.base}/no` : w.base || '/')

export const postPath = (w: Where, lang: Lang, slug: string) => `${w.base}${lang === 'no' ? '/no' : ''}/writing/${encodeURIComponent(slug)}`

/** A page of the site by its domain path ('/writing/x', '/no/writing/x'), as linked from here. */
export const sitePath = (w: Where, path: string) => `${w.base}${path}`

/** An asset of the site's own (site.css, site.js, favicon.svg). */
export const assetPath = (w: Where, name: string) => `${w.base}/${name}`

/** A published art file, by its manifest path. */
export const artUrl = (w: Where, path: string) => (w.onDomain ? `/art/${enc(path)}` : `/api/sketch/art/files/${enc(path)}`)

/** A writing image, by the name writing.json gives it, of the site key holding that post (cc, cc-no). */
export const writingImageUrl = (w: Where, writingSite: string, file: string) =>
  w.onDomain ? `/writing/_files/${encodeURIComponent(writingSite)}/${enc(file)}` : `/api/sites/${encodeURIComponent(writingSite)}/files/${enc(file)}`

/** A frozen file of the page's published layout, by its name (blocks.ts PAGE_FILE). */
export const pageFileUrl = (w: Where, file: string) =>
  w.onDomain ? `/page-files/${encodeURIComponent(file)}` : `/api/sites/${encodeURIComponent(w.site.key)}/page-files/${encodeURIComponent(file)}`

/** The public address of a path as the domain has it ('/', '/no', '/writing/x'). */
export const publicUrl = (w: Where, path: string) => w.site.origin + path

/** The domain form of a page's path, whatever the base. */
export const publicPath = (lang: Lang, slug?: string) => (slug ? `${lang === 'no' ? '/no' : ''}/writing/${slug}` : lang === 'no' ? '/no' : '/')
