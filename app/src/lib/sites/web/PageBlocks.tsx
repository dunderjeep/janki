/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
// The front page's own blocks (blocks.ts): a section's side picture, and the
// image, drawing and collection blocks. Every picture comes as a URL already
// (a frozen file of the published layout, or for the owner's draft janki's
// own routes), so nothing here knows where files live.
import { ArtAt } from './Art'
import type { CollectionItem, LinksSet, Shown, ShownBlock, ShownCard, Side } from './blocks'
import type { Pin } from './checks.mjs'
import { Gallery } from './Gallery'
import type { HomeData } from './Home'
import type { Child } from './html/jsx-runtime'
import { ui, type Lang } from './i18n'
import { ICONS, type IconName } from './icons'
import { parsePost } from './markdown'
import { safeHref, siteOwnHref } from './parse'
import { Markdown } from './Post'
import { sitePath } from './where'

export type SideOf = { media: Shown; at: Side }

export function Heading({ id, children, note }: { id?: string; children: Child; note?: string }) {
  return (
    <div className="heading" id={id}>
      <h2>{children}</h2>
      {note && <span className="hand note">{note}</span>}
      <div className="rule" />
    </div>
  )
}

/** A block's words in the page's language: the Norwegian form when there is one. */
export const say = (lang: Lang, en: string, no?: string) => (lang === 'no' && no ? no : en)

/** A picture of any kind: a photo, a drawing, or (the owner's draft only) a note that its source is gone. */
function Picture({ media, d, className }: { media: Shown; d: HomeData; className?: string }) {
  if (media.kind === 'missing') return d.own ? <div className="own-missing">{media.label}</div> : null
  if (media.kind === 'drawing') return <ArtAt svg={media.svg} line={media.line} ink={media.ink} aspect={media.aspect} alt={media.alt} className={className} />
  const sized = media.width && media.height
  return (
    <img
      className={`pin-img${className ? ` ${className}` : ''}`}
      src={media.src}
      width={media.width ?? undefined}
      height={media.height ?? undefined}
      style={sized ? { aspectRatio: `${media.width} / ${media.height}` } : undefined}
      alt={media.alt}
      loading="lazy"
      decoding="async"
    />
  )
}

/**
 * A section, with its side picture if it has one: beside the text from
 * tablet width, above it (left) or below it (right) on a phone. Without one
 * it is the section exactly as it always was.
 */
export function Sec({ d, side, className, children }: { d: HomeData; side?: SideOf; className?: string; children: Child }) {
  if (!side) return <section className={className}>{children}</section>
  const pic = (
    <div className="side-media">
      <Picture media={side.media} d={d} />
    </div>
  )
  return (
    <section className={`${className ? `${className} ` : ''}has-side side-${side.at}`}>
      <div className="side-grid">
        {side.at === 'left' && pic}
        <div className="side-main">{children}</div>
        {side.at === 'right' && pic}
      </div>
    </section>
  )
}

/** In the owner's layout editor each block is marked, so a click on it selects it there. Nothing for anyone else. */
export function BlockFrame({ b, d, children }: { b: ShownBlock; d: HomeData; children: Child }) {
  if (!d.own?.editing) return children
  return (
    <div className="own-block" data-own-block={b.id}>
      {children}
    </div>
  )
}

type Of<T extends ShownBlock['type']> = Extract<ShownBlock, { type: T }>

function Caption({ text }: { text: string }) {
  return text ? <figcaption>{text}</figcaption> : null
}

export function ImageView({ b, d }: { b: Of<'image'>; d: HomeData }) {
  return (
    <section className={`blk blk-image blk-${b.width}`}>
      <figure>
        <Picture media={b.media} d={d} />
        <Caption text={say(d.lang, b.caption, b.captionNo)} />
      </figure>
    </section>
  )
}

export function DrawingView({ b, d }: { b: Of<'drawing'>; d: HomeData }) {
  return (
    <section className={`blk blk-drawing blk-${b.width}`}>
      <figure>
        <Picture media={b.media} d={d} />
        <Caption text={say(d.lang, b.caption, b.captionNo)} />
      </figure>
    </section>
  )
}

/** A collection's pins as the gallery's entries; their images are URLs already. */
function asPin(item: CollectionItem, id: string): Pin {
  const base = { id, rev: 1, publishedAt: '', title: item.title, caption: item.caption, alt: item.alt }
  if (item.kind === 'photo') return { ...base, kind: 'photo', width: item.width, height: item.height, animated: item.animated, files: { image: item.src } }
  const size = item.src && item.width && item.height ? { width: item.width, height: item.height } : {}
  if (item.kind === 'video') return { ...base, kind: 'video', youtubeId: item.youtubeId, url: `https://www.youtube.com/watch?v=${item.youtubeId}`, ...size, files: { image: item.src } }
  return { ...base, kind: 'link', url: item.url, host: item.host, ...size, files: { image: item.src } }
}

const asIs = (file: string) => file

export function CollectionView({ b, d }: { b: Of<'collection'>; d: HomeData }) {
  const t = ui[d.lang]
  const title = say(d.lang, b.title, b.titleNo)
  const intro = say(d.lang, b.intro, b.introNo)
  return (
    <section className="blk blk-collection">
      {title && <Heading>{title}</Heading>}
      {intro && <p className="collection-intro">{intro}</p>}
      {b.missing && d.own && <div className="own-missing">{b.missing}</div>}
      {b.items.length > 0 && <Gallery entries={b.items.map((item, i) => asPin(item, `${b.id}-${i}`))} ctx={{ w: d.w, t, fileUrl: asIs }} />}
    </section>
  )
}

/** A heading and words of the block's own, as Markdown (never HTML). */
export function TextView({ b, d }: { b: Of<'text'>; d: HomeData }) {
  const heading = say(d.lang, b.heading, b.headingNo)
  const body = say(d.lang, b.body, b.bodyNo)
  if (!heading && !body) return d.own ? <div className="own-missing">An empty text block</div> : null
  return (
    <section className="blk blk-text">
      {heading && <Heading>{heading}</Heading>}
      {body && (
        <div className="prose post-body">
          <Markdown tree={parsePost(body)} ctx={{ w: d.w, site: '', images: [] }} />
        </div>
      )}
    </section>
  )
}

/** Where a card's link goes: a page of the site's own under this page's base; an outside link as it is; else nowhere. */
const hrefOf = (d: HomeData, href: string) => (siteOwnHref(href) ? sitePath(d.w, href) : safeHref(href) ? href : null)

const cardWords = (b: ShownCard, d: HomeData) => {
  const body = say(d.lang, b.body, b.bodyNo)
  return {
    title: say(d.lang, b.title, b.titleNo),
    words: body && <Markdown tree={parsePost(body)} ctx={{ w: d.w, site: '', images: [] }} />,
    meta: say(d.lang, b.meta, b.metaNo),
    href: b.link ? hrefOf(d, b.link.href) : null,
    linkText: b.link ? say(d.lang, b.link.text, b.link.textNo) : '',
  }
}

/** The project card: pencil border, the picture, title, words, the stack line, a link or "coming soon". Projects' own list is these. */
export function ProjectCard({ b, d }: { b: ShownCard; d: HomeData }) {
  const t = ui[d.lang]
  const c = cardWords(b, d)
  return (
    <article className="card">
      {b.media && <Picture media={b.media} d={d} />}
      <div className="card-body">
        {c.title && <h3>{c.title}</h3>}
        {c.words && <div className="card-words">{c.words}</div>}
        {c.meta && <p className="stack">{c.meta}</p>}
        {c.href ? (
          <a className="card-link" href={c.href}>
            {c.linkText} →
          </a>
        ) : (
          b.soon && <span className="hand soon">{t.comingSoon}</span>
        )}
      </div>
    </article>
  )
}

/** A plain card's insides, as What I do's items look: a picture above if it has one, a title with a stroke under it, words. */
function PlainWords({ b, d }: { b: ShownCard; d: HomeData }) {
  const c = cardWords(b, d)
  return (
    <>
      {b.media && (
        <div className="card-media">
          <Picture media={b.media} d={d} />
        </div>
      )}
      {c.title && <h3>{c.title}</h3>}
      {c.words && <div className="card-words">{c.words}</div>}
      {c.meta && <p className="stack">{c.meta}</p>}
      {c.href && (
        <a className="card-link" href={c.href}>
          {c.linkText} →
        </a>
      )}
    </>
  )
}

/** A plain card in a section's own grid (What I do, Freelance). */
export function PlainCard({ b, d }: { b: ShownCard; d: HomeData }) {
  return (
    <div className="skill">
      <PlainWords b={b} d={d} />
    </div>
  )
}

/**
 * A card: the project card's look; plain, as What I do's items are; or a
 * feature: a big picture beside the story (above it on a phone), the link a
 * button. The picture is optional.
 */
export function CardView({ b, d }: { b: Of<'card'>; d: HomeData }) {
  const c = cardWords(b, d)
  if (b.style === 'feature') {
    const at = b.at === 'right' ? 'right' : 'left'
    return (
      <section className={`blk blk-card blk-feature feature-${b.media ? at : 'none'}`}>
        {b.media && (
          <div className="feature-media">
            <Picture media={b.media} d={d} />
          </div>
        )}
        <div className="feature-words">
          {c.title && <h3 className="feature-title">{c.title}</h3>}
          {c.words && <div className="card-words prose">{c.words}</div>}
          {c.meta && <p className="stack">{c.meta}</p>}
          {c.href && (
            <p>
              <a className="btn" href={c.href}>
                {c.linkText} →
              </a>
            </p>
          )}
        </div>
      </section>
    )
  }
  if (b.style === 'plain')
    return (
      <section className="blk blk-card skill">
        <PlainWords b={b} d={d} />
      </section>
    )
  return (
    <section className="blk blk-card">
      <ProjectCard b={b} d={d} />
    </section>
  )
}

function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={ICONS[name].path} />
    </svg>
  )
}

/**
 * A row of links: buttons with their icon and words, or icons only (round,
 * the words for screen readers and the tooltip). A post's path is the site's.
 */
export function LinksView({ set, d, className }: { set: LinksSet; d: HomeData; className?: string }) {
  return (
    <p className={`links links-${set.style}${className ? ` ${className}` : ''}`}>
      {set.items.map((it) => {
        const href = siteOwnHref(it.href) ? sitePath(d.w, it.href) : safeHref(it.href) ? it.href : null
        if (!href) return null
        const label = say(d.lang, it.label, it.labelNo)
        const ext = /^https?:/i.test(href) ? { rel: 'me noopener' } : {}
        if (set.style === 'icons')
          return (
            <a className="icon-link" href={href} aria-label={label} title={label} {...ext}>
              {it.icon ? <Icon name={it.icon} /> : <span>{label}</span>}
            </a>
          )
        return (
          <a className={`btn${it.solid ? '' : ' ghost'}${it.icon ? ' has-icon' : ''}`} href={href} {...ext}>
            {it.icon && <Icon name={it.icon} />}
            {label}
          </a>
        )
      })}
    </p>
  )
}

export function LinksBlockView({ b, d }: { b: Of<'links'>; d: HomeData }) {
  return (
    <section className="blk blk-links">
      <LinksView set={b} d={d} />
    </section>
  )
}
