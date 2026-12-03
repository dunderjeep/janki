/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
/**
 * A site's pages and assets, served by janki (app/site/[site]/[[...path]]):
 *
 *     /site/cc                     front page, English     (/ on the domain)
 *     /site/cc/no                  front page, Norwegian   (/no)
 *     /site/cc/writing/<slug>      a post, English         (/writing/<slug>)
 *     /site/cc/no/writing/<slug>   a post, Norwegian       (/no/writing/<slug>)
 *     /site/cc/site.css, site.js, favicon.svg, robots.txt, sitemap.xml
 *
 * and the site's 404 page for anything else. Visitors get the published copy
 * and the published layout (blocks.ts) and nothing else. The sites owner, signed in to janki and on janki's own
 * host (never on the site's domain, which has no sign-in), also gets the owner
 * bar and Draft (lib/sites/web/Owner.tsx); those pages are never cached.
 * With ?blocks=1 the owner's page is the layout editor's preview: its blocks
 * are marked for owner.js, and janki's own pages may frame it.
 */
import { auth } from '@/auth'
import { draftShown, layoutState, publishedLayout } from '@/lib/sites/layout'
import { notFound as plainNotFound } from '@/lib/sites/http'
import { headLangRedirect, OWNER_JS, SITE_JS } from './clientJs'
import { copyOf, artOf, isSiteOwner, ownerView, postsOf } from './data'
import { mapFiles, type ShownBlock } from './blocks'
import { ASSET_VERSION, documentHtml, type Head, type Page } from './Document'
import { FAVICON_SVG } from './favicon'
import { Home } from './Home'
import { SITE_HOST_HEADER } from './hosts'
import { isLang, type Lang } from './i18n'
import { excerpt } from './markdown'
import { NotFound } from './NotFound'
import type { OwnerView } from './Owner'
import { PostPage, treeOf, writingSiteOf } from './Post'
import { SITE_CSS } from './siteCss'
import { artUrl, homePath, pageFileUrl, postPath, publicPath, publicUrl, webSite, writingImageUrl, type Where } from './where'

const SLUG = /^[a-z0-9-]{1,60}$/

const DESCRIPTION: Record<Lang, string> = {
  en: 'Clifford Coulter: data migration, PostgreSQL and full-stack TypeScript, in Oslo. Projects, sketches and freelance web, data and IT help.',
  no: 'Clifford Coulter: datamigrering, PostgreSQL og fullstack TypeScript, i Oslo. Prosjekter, skisser og frilanshjelp med nett, data og IT.',
}

const csp = (page: Page, owner: boolean) =>
  [
    "default-src 'self'",
    `script-src 'self' ${page.scriptHashes.join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "img-src 'self' data:",
    "connect-src 'self'",
    // The owner's pages show in the layout editor's preview, on janki's own host; nobody frames a visitor's.
    owner ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ')

function htmlResponse(page: Page, { status = 200, owner, onDomain }: { status?: number; owner: boolean; onDomain: boolean }): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': csp(page, owner),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // The owner's pages hold the draft: never kept anywhere. A visitor's are the same for everyone, for a minute.
    'Cache-Control': owner ? 'private, no-store' : 'public, max-age=60',
  }
  // Inside janki the same address is the owner's page for the owner, so a shared cache must tell them apart.
  if (!onDomain) headers.Vary = 'Cookie'
  return new Response(page.html, { status, headers })
}

const ASSETS: Record<string, { type: string; body: string; version?: string; ownerOnly?: boolean }> = {
  'site.css': { type: 'text/css; charset=utf-8', body: SITE_CSS, version: ASSET_VERSION['site.css'] },
  'site.js': { type: 'text/javascript; charset=utf-8', body: SITE_JS, version: ASSET_VERSION['site.js'] },
  'owner.js': { type: 'text/javascript; charset=utf-8', body: OWNER_JS, version: ASSET_VERSION['owner.js'], ownerOnly: true },
  'favicon.svg': { type: 'image/svg+xml', body: FAVICON_SVG },
}

function asset(name: string, v: string | null, onDomain: boolean): Response | null {
  const a = Object.hasOwn(ASSETS, name) ? ASSETS[name] : null
  if (!a || (a.ownerOnly && onDomain)) return null
  return new Response(a.body, {
    headers: {
      'Content-Type': a.type,
      'X-Content-Type-Options': 'nosniff',
      // Linked by content hash, so a matching ?v= never changes.
      'Cache-Control': a.version && v === a.version ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
    },
  })
}

type Route = { kind: 'home'; lang: Lang } | { kind: 'post'; lang: Lang; slug: string } | { kind: 'lost'; lang: Lang }

function route(segments: string[]): Route {
  const [a, b, c, ...rest] = segments
  if (rest.length) return { kind: 'lost', lang: a === 'no' ? 'no' : 'en' }
  if (a === undefined) return { kind: 'home', lang: 'en' }
  if (a === 'no' && b === undefined) return { kind: 'home', lang: 'no' }
  if (a === 'writing' && b !== undefined && c === undefined && SLUG.test(b)) return { kind: 'post', lang: 'en', slug: b }
  if (a === 'no' && b === 'writing' && c !== undefined && SLUG.test(c)) return { kind: 'post', lang: 'no', slug: c }
  return { kind: 'lost', lang: a === 'no' ? 'no' : 'en' }
}

const meta = (attr: 'name' | 'property', key: string, value: string | number | undefined) => ({ attr, key, value })

/** The public addresses of the front page in each language, for hreflang. */
const alternates = (w: Where) => [
  { lang: 'en', href: publicUrl(w, '/') },
  { lang: 'nb', href: publicUrl(w, '/no') },
  { lang: 'x-default', href: publicUrl(w, '/') },
]

/** The domain's form of a file URL, for og:image (it must be absolute and public). */
const domain = (w: Where): Where => ({ ...w, onDomain: true, base: '' })

function sitemap(w: Where, posts: Record<Lang, { slug: string; publishedAt: string }[]>): string {
  const urls = [publicPath('en'), publicPath('no'), ...(['en', 'no'] as const).flatMap((l) => posts[l].map((p) => publicPath(l, p.slug)))]
  const last = new Map((['en', 'no'] as const).flatMap((l) => posts[l].map((p) => [publicPath(l, p.slug), p.publishedAt.slice(0, 10)] as const)))
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => `  <url><loc>${esc(publicUrl(w, u))}</loc>${last.has(u) ? `<lastmod>${last.get(u)}</lastmod>` : ''}</url>`).join('\n') +
    '\n</urlset>\n'
  )
}

/** The front page's blocks: the owner's draft as it stands, else the published rev's frozen files; none, the built-in order. */
async function blocksOf(w: Where, draft?: { uid: string; blocks: Parameters<typeof draftShown>[1] }): Promise<ShownBlock[] | undefined> {
  if (draft) return draftShown(draft.uid, draft.blocks)
  const pub = await publishedLayout(w.site.key)
  return pub ? mapFiles(pub.blocks, (file) => pageFileUrl(w, file)) : undefined
}

export async function serveSite(req: Request, siteKey: string, segments: string[]): Promise<Response> {
  const site = webSite(siteKey)
  if (!site) return plainNotFound()
  const onDomain = req.headers.has(SITE_HOST_HEADER)
  const w: Where = { site, base: onDomain ? '' : `/site/${site.key}`, onDomain }
  const url = new URL(req.url)

  if (segments.length === 1) {
    const a = asset(segments[0], url.searchParams.get('v'), onDomain)
    if (a) return a
    if (segments[0] === 'robots.txt') {
      return new Response(`User-agent: *\nAllow: /\nSitemap: ${publicUrl(w, '/sitemap.xml')}\n`, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
      })
    }
    if (segments[0] === 'sitemap.xml') {
      const [en, no] = await Promise.all([postsOf(w, 'en'), postsOf(w, 'no')])
      return new Response(sitemap(w, { en, no }), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' } })
    }
  }

  const r = route(segments)
  // The old site's ?lang=no on the front page is the Norwegian front page now.
  const asked = url.searchParams.get('lang')
  if (r.kind === 'home' && r.lang === 'en' && asked === 'no') {
    return new Response(null, { status: 302, headers: { Location: homePath(w, 'no'), 'Cache-Control': 'public, max-age=300' } })
  }

  // Owner mode: janki's own host only (the site's domain has no sign-in), and only the sites owner.
  const uid = onDomain ? null : ((await auth())?.user?.id ?? null)
  const owner = isSiteOwner(uid)
  const draft = owner && url.searchParams.get('draft') === '1'
  const year = new Date().getFullYear()
  const here = r.kind === 'post' ? postPath(w, r.lang, r.slug) : r.kind === 'home' ? homePath(w, r.lang) : `${w.base}/${segments.map(encodeURIComponent).join('/')}`
  let own: OwnerView | undefined
  let doc = null
  if (owner) ({ own, doc } = await ownerView(uid!, w, r.lang, draft, { published: here, draft: `${here}?draft=1` }))
  const layout = owner ? await layoutState(uid!, site.key) : null
  if (own && layout) {
    own.layout = { editorHref: `/site-editor/${encodeURIComponent(site.key)}`, rev: layout.published?.rev ?? null, differs: layout.differs }
    own.editing = url.searchParams.get('blocks') === '1'
  }

  if (r.kind === 'home') {
    const [{ copy }, art, posts, blocks] = await Promise.all([
      copyOf(w, r.lang, draft ? { uid: uid!, doc } : undefined),
      artOf(w),
      postsOf(w, r.lang),
      blocksOf(w, draft && layout ? { uid: uid!, blocks: layout.blocks } : undefined),
    ])
    const hero = art.slot('cc/hero')
    const image = hero.published && hero.files?.png ? publicUrl(w, artUrl(domain(w), hero.files.png)) : undefined
    const head: Head = {
      title: 'Clifford Coulter',
      description: DESCRIPTION[r.lang],
      canonical: publicUrl(w, publicPath(r.lang)),
      alternates: alternates(w),
      meta: [
        meta('property', 'og:type', 'website'),
        meta('property', 'og:site_name', site.name),
        meta('property', 'og:locale', r.lang === 'no' ? 'nb_NO' : 'en_GB'),
        meta('property', 'og:title', 'Clifford Coulter'),
        meta('property', 'og:description', DESCRIPTION[r.lang]),
        meta('property', 'og:url', publicUrl(w, publicPath(r.lang))),
        meta('property', 'og:image', image),
        meta('property', 'og:image:alt', image ? hero.alt || hero.label : undefined),
        meta('name', 'twitter:card', 'summary'),
      ],
    }
    const explicit: Lang | undefined = r.lang === 'no' ? 'no' : isLang(asked) ? asked : undefined
    const page = documentHtml({
      w,
      lang: r.lang,
      head,
      owner,
      explicitLang: explicit,
      headScript: r.lang === 'en' && !owner ? headLangRedirect(homePath(w, 'no')) : '',
      body: <Home d={{ w, lang: r.lang, copy, slot: art.slot, gallery: art.gallery, posts, year, own, blocks }} />,
    })
    return htmlResponse(page, { owner, onDomain })
  }

  if (r.kind === 'post') {
    const post = (await postsOf(w, r.lang)).find((p) => p.slug === r.slug)
    if (post) {
      const u = publicUrl(w, publicPath(r.lang, post.slug))
      const description = post.summary || excerpt(treeOf(post))
      const image = post.images[0]
      const head: Head = {
        title: `${post.title} · Clifford Coulter`,
        description,
        canonical: u,
        meta: [
          meta('property', 'og:type', 'article'),
          meta('property', 'og:site_name', site.name),
          meta('property', 'og:locale', r.lang === 'no' ? 'nb_NO' : 'en_GB'),
          meta('property', 'og:title', post.title),
          meta('property', 'og:description', description),
          meta('property', 'og:url', u),
          ...(image
            ? [
                meta('property', 'og:image', publicUrl(w, writingImageUrl(domain(w), writingSiteOf(w, r.lang), image.file))),
                meta('property', 'og:image:width', image.width),
                meta('property', 'og:image:height', image.height),
                meta('property', 'og:image:alt', image.alt),
              ]
            : []),
          meta('name', 'twitter:card', image ? 'summary_large_image' : 'summary'),
          meta('property', 'article:published_time', post.firstPublishedAt),
          meta('property', 'article:modified_time', post.publishedAt),
        ],
      }
      const page = documentHtml({ w, lang: r.lang, head, owner, body: <PostPage post={post} lang={r.lang} w={w} year={year} own={own} /> })
      return htmlResponse(page, { owner, onDomain })
    }
  }

  const { slot } = await artOf(w)
  const t = r.lang === 'no' ? 'Fant ikke siden' : 'Page not found'
  const page = documentHtml({
    w,
    lang: r.lang,
    head: { title: `${t} · Clifford Coulter`, noindex: true },
    owner,
    body: <NotFound w={w} lang={r.lang} art={slot('cc/404')} year={year} own={own} />,
  })
  return htmlResponse(page, { status: 404, owner, onDomain })
}
