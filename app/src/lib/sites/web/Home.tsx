/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
// The front page, ported from cliffordcoulter.com's src/Home.tsx, as blocks
// (blocks.ts): the sections it always had, in the order of the published
// layout, with pictures beside them and blocks of its own between them. With
// no layout the blocks are DEFAULT_SHOWN, which is the page exactly as it was.
import { Art, type ArtLike } from './Art'
import { DEFAULT_SHOWN, type LinksSet, type Look, type SectionId, type ShownBlock, type ShownCard, type ShownItem } from './blocks'
import { BlockFrame, CardView, CollectionView, DrawingView, Heading, ImageView, LinksBlockView, LinksView, PlainCard, ProjectCard, say, Sec, TextView, type SideOf } from './PageBlocks'
import type { Post } from './checks.mjs'
import type { Child } from './html/jsx-runtime'
import { Footer, TopBar } from './Chrome'
import { cvRequest, EMAIL, GITHUB, type PageCopy } from './content'
import { formatDate, isoDay } from './dates'
import { Gallery, type GalleryEntry } from './Gallery'
import { ui, type Lang } from './i18n'
import { OwnEdit, OwnerBar, OwnLink, type OwnerView } from './Owner'
import { plainText, safeHref, siteOwnHref } from './parse'
import { Rich } from './Rich'
import { postPath, sitePath, type Where } from './where'

export interface HomeData {
  w: Where
  lang: Lang
  copy: PageCopy
  slot: (key: string) => ArtLike & { key: string }
  gallery: GalleryEntry[]
  posts: Post[]
  year: number
  own?: OwnerView
  /** The page's blocks, pictures resolved to URLs; DEFAULT_SHOWN when there is no layout. */
  blocks?: readonly ShownBlock[]
}

/**
 * A section's heading and note in this language: the look's own when it has
 * them (the Norwegian page its Norwegian ones), the built-in ones otherwise.
 */
function wordsOf(d: HomeData, look: Look | undefined, heading: string, note?: string) {
  const own = (en?: string, no?: string) => (d.lang === 'no' ? no : en)?.trim() || undefined
  return { heading: own(look?.heading, look?.headingNo) ?? heading, note: own(look?.note, look?.noteNo) ?? note }
}

/** The look's style around a block: a band of a soft wash, inverted, or orange. Plain: the block as it is. */
function Band({ look, children }: { look?: Look; children: Child }) {
  if (!look?.style || look.style === 'plain') return children
  return <div className={`band band-${look.style}`}>{children}</div>
}

interface SectionProps {
  d: HomeData
  side?: SideOf
  links?: LinksSet
  look?: Look
  projects?: ShownCard[]
  cards?: ShownCard[]
}

/** A section's own plain cards, in What I do's grid. */
function OwnCards({ d, cards }: { d: HomeData; cards: ShownCard[] }) {
  return (
    <div className="skills">
      {cards.length === 0 && d.own?.editing && <div className="own-missing">No cards yet: add one in the editor</div>}
      {cards.map((c) => (
        <PlainCard b={c} d={d} />
      ))}
    </div>
  )
}

/** The posts in this language, newest first: title, date, summary. Not shown when there are none. */
function Writing({ d, side, look }: SectionProps) {
  const t = ui[d.lang]
  if (!d.posts.length) return null
  const w = wordsOf(d, look, t.writing, t.writingNote)
  return (
    <Sec d={d} side={side}>
      <Heading id="writing" note={w.note}>
        {w.heading}
      </Heading>
      <ol className="writing-list">
        {d.posts.map((p) => (
          <li>
            <a className="writing-title" href={postPath(d.w, d.lang, p.slug)}>
              {p.title}
            </a>
            <time className="writing-date" dateTime={isoDay(p.firstPublishedAt)}>
              {formatDate(p.firstPublishedAt, d.lang)}
            </time>
            {p.summary && <p className="writing-summary">{p.summary}</p>}
            <OwnLink to={d.own?.posts.get(p.slug)} />
          </li>
        ))}
      </ol>
    </Sec>
  )
}

/**
 * Where a project card's link goes: a post of the site's own (/writing/slug)
 * under this page's base, so it works in janki and on the domain alike; an
 * outside link as it is; anything else nowhere (the card says "coming soon").
 */
const cardHref = (w: Where, href: string) => (siteOwnHref(href) ? sitePath(w, href) : safeHref(href) ? href : null)

/** A price of "email" (or "e-post") becomes a mailto link. */
const isEmailPrice = (price: string) => ['email', 'e-post', 'epost'].includes(price.trim().toLowerCase())

/** A drawing slot, and for the owner where to draw it. */
function Slot({ d, slotKey, className }: { d: HomeData; slotKey: string; className?: string }) {
  return (
    <>
      <Art art={d.slot(slotKey)} w={d.w} className={className} />
      <OwnLink to={d.own?.slots.get(slotKey)} />
    </>
  )
}

type SectionView = (p: SectionProps) => ReturnType<typeof Writing>

function Hero({ d, links }: SectionProps) {
  const { lang, w, own } = d
  const t = ui[lang]
  const cv = cvRequest(lang)
  return (
        <section className="hero">
          <div className="hero-text">
            <p className="hand hello">{t.hello}</p>
            <h1>
              Clifford <span className="coulter">Coulter</span>
            </h1>
            <OwnEdit own={own} section="hero" />
            <p className="lede">
              <Rich text={d.copy.hero.lede} />
            </p>
            {links ? (
              <LinksView set={links} d={d} className="hero-links" />
            ) : (
              <p className="hero-links">
                <a className="btn" href={`mailto:${EMAIL}`}>
                  {EMAIL}
                </a>
                <a className="btn ghost" href={GITHUB}>
                  GitHub
                </a>
                <a className="btn ghost" href={cv}>
                  {t.cvOnRequest}
                </a>
              </p>
            )}
          </div>
          {own ? (
            <div className="hero-art">
              <Slot d={d} slotKey="cc/hero" />
            </div>
          ) : (
            <Art art={d.slot('cc/hero')} w={w} className="hero-art" />
          )}
        </section>
  )
}

function About({ d, side, look }: SectionProps) {
  const t = ui[d.lang]
  const w = wordsOf(d, look, t.about, t.aboutNote)
  return (
        <Sec d={d} side={side} className="about">
          <Heading note={w.note}>{w.heading}</Heading>
          <OwnEdit own={d.own} section="about" />
          <div className="prose">
            {d.copy.about.map((p) => (
              <p>
                <Rich text={p} />
              </p>
            ))}
          </div>
        </Sec>
  )
}

function WhatIDo({ d, side, look, cards }: SectionProps) {
  const t = ui[d.lang]
  const w = wordsOf(d, look, t.whatIDo)
  return (
        <Sec d={d} side={side}>
          <Heading note={w.note}>{w.heading}</Heading>
          {!cards && <OwnEdit own={d.own} section="what i do" />}
          {cards ? (
            <OwnCards d={d} cards={cards} />
          ) : (
          <div className="skills">
            {d.copy.skills.map((s) => (
              <div className="skill">
                <h3>
                  <Rich text={s.title} />
                </h3>
                <p>
                  <Rich text={s.body} />
                </p>
              </div>
            ))}
          </div>
          )}
        </Sec>
  )
}

function Projects({ d, side, look, projects }: SectionProps) {
  const t = ui[d.lang]
  const { own } = d
  const w = wordsOf(d, look, t.projects, t.projectsNote)
  return (
        <Sec d={d} side={side}>
          <Heading id="projects" note={w.note}>
            {w.heading}
          </Heading>
          {projects ? (
            <div className="cards">
              {projects.length === 0 && own?.editing && <div className="own-missing">No projects yet: add one in the editor</div>}
              {projects.map((c) => (
                <ProjectCard b={c} d={d} />
              ))}
            </div>
          ) : (
          <div className="cards">
            {d.copy.projects.map((p, i) => (
              <article className="card">
                <Slot d={d} slotKey={p.slot} />
                <div className="card-body">
                  <OwnEdit own={own} section={`project:${i}`} />
                  <h3>
                    <Rich text={p.name} />
                  </h3>
                  <p>
                    <Rich text={p.line} />
                  </p>
                  {p.stack && (
                    <p className="stack">
                      <Rich text={p.stack} />
                    </p>
                  )}
                  {p.link && cardHref(d.w, p.link.href) ? (
                    <a className="card-link" href={cardHref(d.w, p.link.href)!}>
                      <Rich text={p.link.text} /> →
                    </a>
                  ) : (
                    <span className="hand soon">{t.comingSoon}</span>
                  )}
                </div>
              </article>
            ))}
          </div>
          )}
        </Sec>
  )
}

function Sketches({ d, side, look }: SectionProps) {
  const t = ui[d.lang]
  const w = wordsOf(d, look, t.sketches, t.sketchesNote)
  return (
        <Sec d={d} side={side}>
          <Heading id="sketches" note={w.note}>
            {w.heading}
          </Heading>
          {d.gallery.length ? <Gallery entries={d.gallery} ctx={{ w: d.w, t, own: d.own?.gallery }} /> : <p className="hand gentle">{t.sketchesEmpty}</p>}
        </Sec>
  )
}

function Freelance({ d, side, look, cards }: SectionProps) {
  const t = ui[d.lang]
  const { pitch } = d.copy
  const w = wordsOf(d, look, t.freelance)
  return (
        <Sec d={d} side={side} className="freelance">
          <Heading id="freelance" note={w.note}>
            {w.heading}
          </Heading>
          <OwnEdit own={d.own} section="freelance" />
          <h3 className="pitch-head">
            <Rich text={pitch.headline} />
          </h3>
          {cards ? (
            <OwnCards d={d} cards={cards} />
          ) : (
          <div className="offers">
            {pitch.offers.map((o) => (
              <div>
                <p className="col-title">
                  <Rich text={o.title} />
                </p>
                <ul>
                  {o.items.map((item) => (
                    <li>
                      <Rich text={item} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div>
              <p className="col-title">{t.howItWorks}</p>
              <ol>
                {pitch.how.map((h) => (
                  <li>
                    <Rich text={h} />
                  </li>
                ))}
              </ol>
            </div>
            <div className="pricing">
              <p className="col-title">{t.pricing}</p>
              {pitch.pricing.map((p) => (
                <p>
                  <span>
                    <Rich text={p.size} />
                    {plainText(p.note) && (
                      <span className="muted">
                        {' '}
                        (<Rich text={p.note} />)
                      </span>
                    )}
                  </span>
                  <span>{isEmailPrice(plainText(p.price)) ? <a href={`mailto:${EMAIL}`}>{t.email}</a> : <Rich text={p.price} />}</span>
                </p>
              ))}
            </div>
          </div>
          )}
        </Sec>
  )
}

function Contact({ d, links, look }: SectionProps) {
  const { lang, w, own } = d
  const t = ui[lang]
  const cv = cvRequest(lang)
  const words = wordsOf(d, look, t.contact)
  return (
        <section className="contact">
          <Heading id="contact" note={words.note}>
            {words.heading}
          </Heading>
          <div className="contact-row">
            <div>
              <p className="hand contact-say">{t.sayHello}</p>
              {links ? (
                <LinksView set={links} d={d} className="contact-links" />
              ) : (
                <>
                  <p className="contact-email">
                    <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
                  </p>
                  <p className="muted">
                    {t.codeOn} <a href={GITHUB}>GitHub</a>. <a href={cv}>{t.cvOnRequest}</a>.
                  </p>
                </>
              )}
            </div>
            {own ? (
              <div className="contact-art">
                <Slot d={d} slotKey="cc/contact" />
              </div>
            ) : (
              <Art art={d.slot('cc/contact')} w={w} className="contact-art" />
            )}
          </div>
        </section>
  )
}

/** Each section of the page, by its id in a layout. */
export const SECTION_VIEWS: Record<SectionId, SectionView> = {
  hero: Hero,
  about: About,
  'what-i-do': WhatIDo,
  projects: Projects,
  writing: Writing,
  sketches: Sketches,
  freelance: Freelance,
  contact: Contact,
}

/** A block that stands on the page or in a column. */
function ItemView({ b, d }: { b: ShownItem; d: HomeData }) {
  if (b.type === 'section') {
    const View = SECTION_VIEWS[b.section]
    return (
      <Band look={b}>
        <View d={d} side={b.side} links={b.links} look={b} projects={b.projects} cards={b.cards} />
      </Band>
    )
  }
  if (b.type === 'image') return <ImageView b={b} d={d} />
  if (b.type === 'drawing') return <DrawingView b={b} d={d} />
  if (b.type === 'text') return <TextView b={b} d={d} />
  if (b.type === 'card') return <CardView b={b} d={d} />
  if (b.type === 'links') return <LinksBlockView b={b} d={d} />
  return <CollectionView b={b} d={d} />
}

/** One block of the page: a row of columns side by side (stacked on a phone), or a block on its own. */
function BlockView({ b, d }: { b: ShownBlock; d: HomeData }) {
  if (b.type !== 'columns')
    return (
      <BlockFrame b={b} d={d}>
        <ItemView b={b} d={d} />
      </BlockFrame>
    )
  const heading = say(d.lang, b.heading ?? '', b.headingNo)
  const note = say(d.lang, b.note ?? '', b.noteNo)
  return (
    <BlockFrame b={b} d={d}>
      <Band look={b}>
      <section className={`blk blk-columns cols-${b.align}`} id={heading ? b.id : undefined}>
        {heading && <Heading note={note || undefined}>{heading}</Heading>}
        <div className="cols" style={{ '--cols': b.columns.map((c) => `minmax(0, ${c.span}fr)`).join(' ') }}>
          {b.columns.map((c) => (
            <div className="col">
              {c.items.length === 0 && d.own?.editing && <div className="own-missing">An empty column</div>}
              {c.items.map((x) => (
                <BlockFrame b={x} d={d}>
                  <ItemView b={x} d={d} />
                </BlockFrame>
              ))}
            </div>
          ))}
        </div>
      </section>
      </Band>
    </BlockFrame>
  )
}

export function Home({ d }: { d: HomeData }) {
  const { lang, w, own } = d
  const t = ui[lang]
  return (
    <>
      <OwnerBar own={own} />
      <TopBar w={w} lang={lang} t={t} front />
      <main className="wrap">
        {(d.blocks ?? DEFAULT_SHOWN).map((b) => (
          <BlockView b={b} d={d} />
        ))}
      </main>
      <Footer year={d.year} />
    </>
  )
}
