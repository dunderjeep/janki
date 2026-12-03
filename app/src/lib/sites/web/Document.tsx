/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
// The whole HTML document around a page: cliffordcoulter.com's index.html,
// post.html and 404.html in one (fonts, colour scheme, the wobble filters).
// It links only the site's own stylesheet and script, never janki's.
import { createHash } from 'node:crypto'
import { HEAD_ORANGE } from './clientJs'
import { raw, render, type Child } from './html/jsx-runtime'
import { htmlLang, type Lang } from './i18n'
import { OWNER_CSS } from './Owner'
import { SITE_CSS } from './siteCss'
import { SITE_JS, OWNER_JS } from './clientJs'
import { assetPath, type Where } from './where'

const short = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 12)

/** Each asset's content hash: its address changes when it does, so it is cached for good. */
export const ASSET_VERSION = { 'site.css': short(SITE_CSS), 'site.js': short(SITE_JS), 'owner.js': short(OWNER_JS) } as const

const versioned = (w: Where, name: keyof typeof ASSET_VERSION) => `${assetPath(w, name)}?v=${ASSET_VERSION[name]}`

export interface Head {
  title: string
  description?: string
  /** Absolute, on the site's public origin. */
  canonical?: string
  /** hreflang → absolute URL. */
  alternates?: { lang: string; href: string }[]
  /** property/name → content, in order. */
  meta?: { attr: 'name' | 'property'; key: string; value: string | number | undefined }[]
  noindex?: boolean
}

export interface Page {
  html: string
  /** The inline scripts' hashes, for the Content-Security-Policy. */
  scriptHashes: string[]
}

const hash = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`

export function documentHtml({
  w,
  lang,
  head,
  body,
  owner = false,
  explicitLang,
  headScript = '',
}: {
  w: Where
  lang: Lang
  head: Head
  body: Child
  owner?: boolean
  /** The address names the language (/no, ?lang=en): remembered as the visitor's choice. */
  explicitLang?: Lang
  /** More for the inline head script (the English front page's language rule). */
  headScript?: string
}): Page {
  const inline = HEAD_ORANGE + headScript
  const doc = (
    <html lang={htmlLang(lang)} data-lang-explicit={explicitLang}>
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="icon" type="image/svg+xml" href={assetPath(w, 'favicon.svg')} />
        <meta name="color-scheme" content="light dark" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Caveat:wght@500;700&display=swap" />
        <script>{raw(inline)}</script>
        <title>{head.title}</title>
        {head.description && <meta name="description" content={head.description} />}
        {head.noindex && <meta name="robots" content="noindex" />}
        {head.canonical && <link rel="canonical" href={head.canonical} />}
        {head.alternates?.map((a) => <link rel="alternate" hrefLang={a.lang} href={a.href} />)}
        {head.meta
          ?.filter((m) => m.value !== undefined && m.value !== '')
          .map((m) => (m.attr === 'name' ? <meta name={m.key} content={String(m.value)} /> : <meta property={m.key} content={String(m.value)} />))}
        <link rel="stylesheet" href={versioned(w, 'site.css')} />
        <noscript>
          <style>{raw('.art .art-mask,.art img.art-fill{opacity:1}')}</style>
        </noscript>
        {owner && <style>{raw(OWNER_CSS)}</style>}
      </head>
      <body>
        {/* Shared hand-drawn wobble, used by dashed slot boxes and rules */}
        <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
          <filter id="wobble" x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="3.5" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <filter id="wobble-line" x="-2%" y="-200%" width="104%" height="500%">
            <feTurbulence type="fractalNoise" baseFrequency="0.012 0.05" numOctaves="1" seed="3" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="2.5" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
        <div id="root">{body}</div>
        <script src={versioned(w, 'site.js')} defer="" />
        {owner && <script src={versioned(w, 'owner.js')} defer="" />}
      </body>
    </html>
  )
  return { html: '<!doctype html>\n' + render(doc), scriptHashes: [hash(inline)] }
}
