/**
 * The front page as blocks: the shape of a layout, its checks, and the page
 * the site had before there were layouts (DEFAULT_LAYOUT). Pure, so the check
 * scripts test it without a database.
 *
 * A layout belongs to a site family (cc), so the English and the Norwegian
 * page share it: the copy blocks still read each language's own copy, and a
 * block's own words (a caption, a collection's title) may have a Norwegian
 * form, which the Norwegian page shows when it is not empty.
 *
 * Blocks:
 *
 *   section     one of the page's sections (hero, about, …) with, for those
 *               that have no drawing of their own, an optional side picture:
 *               a Porcupin pin or a published Sketch drawing, left or right
 *               (above or below the text on a phone);
 *   image       one Porcupin pin, with a caption, alt text and a width;
 *   drawing     one published Sketch drawing (a slot's or a gallery entry's
 *               current rev), mono ink following the text colour;
 *   collection  a Porcupin board as a grid: photos, videos as their
 *               thumbnail linking out, links as cards. NSFW pins never;
 *   text        a heading and words of the block's own (Markdown, as in a
 *               writing post: never HTML);
 *   card        a picture (pin or drawing, optional), a title, words, and in
 *               the project style a small line under them (the stack) and
 *               a link or "coming soon": the project card's look, in a
 *               pencil border; or plain, as What I do's items are. A row of
 *               columns of cards is a grid of them;
 *   links       a row of links, each with an icon (icons.ts) and words: as
 *               buttons, or as icons only (the words then for screen readers
 *               and the tooltip). Hero and Contact may take such a row in
 *               place of their built-in buttons (email, GitHub, CV);
 *   columns     a row of 1 to 4 columns side by side (stacked on a phone),
 *               (with a heading it is a section of your own: see Look)
 *               each as wide as its share (span: 2 + 1 is two thirds and
 *               one third) and holding blocks in order: sections (About in
 *               two thirds, a picture in the last), images, drawings,
 *               collections and text. A row never holds another row.
 *
 * Every section and row has a Look: its heading and handwritten note (in
 * place of the built-in ones; a row's are its own) and a style: plain, a
 * soft wash, inverted (dark on a light page, light on a dark one) or the
 * site's orange. Projects may hold its own list of project cards in place of
 * the copy doc's; a card in the feature style is a big picture beside its
 * story, for a section about one project.
 *
 * The draft names its sources (pin, board, drawing). Publishing resolves
 * them into frozen blocks (FrozenBlock) whose pictures are frozen files, so a
 * published page never depends on the pin, board or drawing afterwards.
 */

import { ICONS, isIcon, type IconName } from './icons'
import { safeHref, siteOwnHref } from './parse'

export const SECTION_IDS = ['hero', 'about', 'what-i-do', 'projects', 'writing', 'sketches', 'freelance', 'contact'] as const
export type SectionId = (typeof SECTION_IDS)[number]

export const SECTION_LABEL: Record<SectionId, string> = {
  hero: 'Hero',
  about: 'About',
  'what-i-do': 'What I do',
  projects: 'Projects',
  writing: 'Writing',
  sketches: 'Sketches (gallery)',
  freelance: 'Freelance',
  contact: 'Contact',
}

/** Hero and Contact have a drawing beside them already (cc/hero, cc/contact): no side picture. */
export const HAS_OWN_ART: readonly SectionId[] = ['hero', 'contact']

export type Side = 'left' | 'right'
export type Width = 'narrow' | 'normal' | 'full'
export const WIDTHS: readonly Width[] = ['narrow', 'normal', 'full']

export type DrawingRef = { from: 'slot'; key: string } | { from: 'gallery'; id: string }
export type MediaRef = { kind: 'pin'; pinId: string } | { kind: 'drawing'; drawing: DrawingRef }

export type LinksStyle = 'buttons' | 'icons'
export interface LinkItem {
  icon?: IconName
  /** http(s), mailto, or a post on the site: /writing/<slug>. */
  href: string
  label: string
  labelNo?: string
  /** A filled button (buttons only); the rest are outlined. */
  solid?: boolean
}
export interface LinksSet {
  style: LinksStyle
  items: LinkItem[]
}
export const MAX_LINKS = 12
/** The sections with links of their own, which a row of links may stand in for. */
export const LINK_SECTIONS: readonly SectionId[] = ['hero', 'contact']

export type SectionStyle = 'plain' | 'soft' | 'inverse' | 'orange'
export const SECTION_STYLES: readonly SectionStyle[] = ['plain', 'soft', 'inverse', 'orange']
/** A section's or a row's heading, note and style. Empty words: the built-in ones (a row: none). */
export interface Look {
  heading?: string
  headingNo?: string
  note?: string
  noteNo?: string
  /** Left out: plain. */
  style?: SectionStyle
}
/** Most cards Projects' own list holds (and What I do's or Freelance's). */
export const MAX_PROJECTS = 24
/** The sections whose items may be cards of your own (plain: a picture, a title, words). */
export const CARD_SECTIONS: readonly SectionId[] = ['what-i-do', 'freelance']

export interface SectionBlock extends Look {
  id: string
  type: 'section'
  section: SectionId
  side?: { media: MediaRef; at: Side } | null
  /** Hero and Contact: these links in place of the built-in ones. */
  links?: LinksSet | null
  /** Projects: these cards in place of the copy doc's. */
  projects?: CardBlock[] | null
  /** What I do and Freelance: these plain cards in place of the copy doc's items. */
  cards?: CardBlock[] | null
}
export interface LinksBlock extends LinksSet {
  id: string
  type: 'links'
}
export interface ImageBlock {
  id: string
  type: 'image'
  pinId: string
  caption: string
  captionNo?: string
  alt: string
  width: Width
}
export interface DrawingBlock {
  id: string
  type: 'drawing'
  drawing: DrawingRef
  caption: string
  captionNo?: string
  alt: string
  width: Width
}
export interface CollectionBlock {
  id: string
  type: 'collection'
  boardId: string
  title: string
  titleNo?: string
  intro: string
  introNo?: string
}
export interface TextBlock {
  id: string
  type: 'text'
  heading: string
  headingNo?: string
  /** Markdown, as in a writing post. */
  body: string
  bodyNo?: string
}
export type CardStyle = 'project' | 'plain' | 'feature'
export const CARD_STYLES: readonly CardStyle[] = ['project', 'plain', 'feature']
export interface CardLink {
  /** http(s), mailto, or a post on the site: /writing/<slug> (or /no/writing/<slug>). */
  href: string
  text: string
  textNo?: string
}
export interface CardBlock {
  id: string
  type: 'card'
  style: CardStyle
  media?: MediaRef | null
  alt: string
  title: string
  titleNo?: string
  /** Markdown, as a text block's. */
  body: string
  bodyNo?: string
  /** The small line under the words (a project's stack). */
  meta: string
  metaNo?: string
  link?: CardLink | null
  /** With no link, "coming soon" (project style only). */
  soon: boolean
  /** Feature style: the picture's side (left when left out). */
  at?: Side
}
/** What a column holds. */
export type ColumnItem = SectionBlock | ImageBlock | DrawingBlock | CollectionBlock | TextBlock | CardBlock | LinksBlock
export const ITEM_TYPES: readonly ColumnItem['type'][] = ['section', 'image', 'drawing', 'collection', 'text', 'card', 'links']
export type Align = 'top' | 'center'
export interface Column {
  id: string
  /** Its share of the row's width: 1 to MAX_SPAN. */
  span: number
  items: ColumnItem[]
}
export interface ColumnsBlock extends Look {
  id: string
  type: 'columns'
  columns: Column[]
  align: Align
}
export type Block = ColumnItem | ColumnsBlock
export type BlockType = Block['type']

export const MAX_COLUMNS = 4
export const MAX_SPAN = 3

/** Today's page: every section, in the order the site always had them. */
export const DEFAULT_LAYOUT: readonly SectionBlock[] = SECTION_IDS.map((section) => ({ id: section, type: 'section', section }))

/** Every block on the page, those in columns included. */
export const MAX_BLOCKS = 100
const MAX_BODY = 8000
const ID = /^[a-z0-9-]{1,40}$/
const PIN_ID = /^[A-Za-z0-9_-]{1,64}$/
const SLOT_KEY = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?\/[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/
const GALLERY_ID = /^[0-9a-z]{10}$/

export class LayoutError extends Error {}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function text(v: unknown, max: number, what: string): string {
  if (v === undefined || v === null) return ''
  if (typeof v !== 'string') throw new LayoutError(`The ${what} must be text`)
  const t = v.replace(/\s+/g, ' ').trim()
  if (t.length > max) throw new LayoutError(`The ${what} is longer than ${max} characters`)
  return t
}

/** Words over several lines (Markdown): line breaks and blank lines kept, trailing spaces and runs of blank lines not. */
function body(v: unknown, what: string): string {
  if (v === undefined || v === null) return ''
  if (typeof v !== 'string') throw new LayoutError(`The ${what} must be text`)
  const t = v
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')
  if (t.length > MAX_BODY) throw new LayoutError(`The ${what} is longer than ${MAX_BODY} characters`)
  return t
}

/** An optional Norwegian form: left out when empty. */
const no = (v: unknown, max: number, what: string) => text(v, max, `Norwegian ${what}`) || undefined

function drawingRef(v: unknown): DrawingRef {
  if (isObj(v) && v.from === 'slot' && typeof v.key === 'string' && SLOT_KEY.test(v.key)) return { from: 'slot', key: v.key }
  if (isObj(v) && v.from === 'gallery' && typeof v.id === 'string' && GALLERY_ID.test(v.id)) return { from: 'gallery', id: v.id }
  throw new LayoutError('A drawing is a Sketch slot (from "slot", key) or gallery entry (from "gallery", id)')
}

function pinId(v: unknown): string {
  if (typeof v !== 'string' || !PIN_ID.test(v)) throw new LayoutError('Which pin?')
  return v
}

function mediaRef(v: unknown): MediaRef {
  if (isObj(v) && v.kind === 'pin') return { kind: 'pin', pinId: pinId(v.pinId) }
  if (isObj(v) && v.kind === 'drawing') return { kind: 'drawing', drawing: drawingRef(v.drawing) }
  throw new LayoutError('A side picture is a pin or a drawing')
}

const LINK_RULE = 'A link goes to https://…, mailto:…, a post on the site (/writing/<slug>) or /starcade/'
const linkHref = (v: unknown, what: string) => {
  const href = text(v, 2000, what)
  if (href && !safeHref(href) && !siteOwnHref(href)) throw new LayoutError(LINK_RULE)
  return href
}

/** A row of links: those with no address yet are left out; each has words (its icon's name if none were given). */
function linksSet(v: unknown): LinksSet {
  if (!isObj(v) || !Array.isArray(v.items)) throw new LayoutError('Links are a list')
  const items = v.items.flatMap((x): LinkItem[] => {
    if (!isObj(x)) throw new LayoutError('A link must be an object')
    const href = linkHref(x.href, 'link address')
    if (!href) return []
    const icon = isIcon(x.icon) ? x.icon : undefined
    const label = text(x.label, 120, 'link words') || (icon ? ICONS[icon].label : '')
    if (!label) throw new LayoutError('A link needs words or an icon')
    return [{ icon, href, label, labelNo: no(x.labelNo, 120, 'link words'), solid: x.solid === true || undefined }]
  })
  if (items.length > MAX_LINKS) throw new LayoutError(`A row holds at most ${MAX_LINKS} links`)
  return { style: v.style === 'icons' ? 'icons' : 'buttons', items }
}

/** A section's or row's look; empty words and plain style left out. */
function look(v: Obj): Look {
  const out: Look = {
    heading: text(v.heading, 200, 'heading') || undefined,
    headingNo: no(v.headingNo, 200, 'heading'),
    note: text(v.note, 200, 'note') || undefined,
    noteNo: no(v.noteNo, 200, 'note'),
  }
  if (SECTION_STYLES.includes(v.style as SectionStyle) && v.style !== 'plain') out.style = v.style as SectionStyle
  return out
}

const width = (v: unknown): Width => (WIDTHS.includes(v as Width) ? (v as Width) : 'normal')

function idOf(v: Obj, what = 'A block id'): string {
  const id = v.id
  if (typeof id !== 'string' || !ID.test(id)) throw new LayoutError(`${what} is lower-case letters, digits and dashes, up to 40`)
  return id
}

const span = (v: unknown) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_SPAN ? (v as number) : 1)

/** One block as the editor sent it, checked; unknown fields are dropped. In a column, only what a column holds. */
function block(v: unknown, inColumn = false): Block {
  if (!isObj(v)) throw new LayoutError('A block must be an object')
  const id = idOf(v)
  if (inColumn && v.type === 'columns') throw new LayoutError('A column cannot hold another row of columns')
  switch (v.type) {
    case 'section': {
      if (!SECTION_IDS.includes(v.section as SectionId)) throw new LayoutError(`There is no section ${String(v.section)}`)
      const section = v.section as SectionId
      const out: SectionBlock = { id, type: 'section', section, ...look(v) }
      if (v.side !== undefined && v.side !== null) {
        if (HAS_OWN_ART.includes(section)) throw new LayoutError(`${SECTION_LABEL[section]} has its own drawing beside it`)
        const s = v.side as Obj
        if (!isObj(s) || (s.at !== 'left' && s.at !== 'right')) throw new LayoutError('A side picture goes left or right')
        out.side = { media: mediaRef(s.media), at: s.at }
      }
      if (v.links !== undefined && v.links !== null) {
        if (!LINK_SECTIONS.includes(section)) throw new LayoutError(`${SECTION_LABEL[section]} has no links of its own to replace`)
        out.links = linksSet(v.links)
      }
      if (v.projects !== undefined && v.projects !== null) {
        if (section !== 'projects') throw new LayoutError(`${SECTION_LABEL[section]} has no projects of its own`)
        if (!Array.isArray(v.projects)) throw new LayoutError('Projects are a list of cards')
        if (v.projects.length > MAX_PROJECTS) throw new LayoutError(`Projects holds at most ${MAX_PROJECTS} cards`)
        out.projects = v.projects.map((x) => {
          if (!isObj(x) || x.type !== 'card') throw new LayoutError('Each of Projects’ own is a card')
          return { ...(block(x, true) as CardBlock), style: 'project' }
        })
      }
      if (v.cards !== undefined && v.cards !== null) {
        if (!CARD_SECTIONS.includes(section)) throw new LayoutError(`${SECTION_LABEL[section]} has no cards of its own`)
        if (!Array.isArray(v.cards)) throw new LayoutError('Cards are a list')
        if (v.cards.length > MAX_PROJECTS) throw new LayoutError(`${SECTION_LABEL[section]} holds at most ${MAX_PROJECTS} cards`)
        out.cards = v.cards.map((x) => {
          if (!isObj(x) || x.type !== 'card') throw new LayoutError(`Each of ${SECTION_LABEL[section]}’s own is a card`)
          const c = block(x, true) as CardBlock
          delete c.at
          return { ...c, style: 'plain' }
        })
      }
      return out
    }
    case 'image':
      return { id, type: 'image', pinId: pinId(v.pinId), caption: text(v.caption, 500, 'caption'), captionNo: no(v.captionNo, 500, 'caption'), alt: text(v.alt, 500, 'alt text'), width: width(v.width) }
    case 'drawing':
      return { id, type: 'drawing', drawing: drawingRef(v.drawing), caption: text(v.caption, 500, 'caption'), captionNo: no(v.captionNo, 500, 'caption'), alt: text(v.alt, 500, 'alt text'), width: width(v.width) }
    case 'collection': {
      if (typeof v.boardId !== 'string' || !PIN_ID.test(v.boardId)) throw new LayoutError('Which board?')
      return { id, type: 'collection', boardId: v.boardId, title: text(v.title, 200, 'title'), titleNo: no(v.titleNo, 200, 'title'), intro: text(v.intro, 500, 'intro'), introNo: no(v.introNo, 500, 'intro') }
    }
    case 'text':
      return { id, type: 'text', heading: text(v.heading, 200, 'heading'), headingNo: no(v.headingNo, 200, 'heading'), body: body(v.body, 'text'), bodyNo: body(v.bodyNo, 'Norwegian text') || undefined }
    case 'links':
      return { id, type: 'links', ...linksSet(v) }
    case 'card': {
      const out: CardBlock = {
        id,
        type: 'card',
        style: CARD_STYLES.includes(v.style as CardStyle) ? (v.style as CardStyle) : 'project',
        alt: text(v.alt, 500, 'alt text'),
        title: text(v.title, 200, 'title'),
        titleNo: no(v.titleNo, 200, 'title'),
        body: body(v.body, 'text'),
        bodyNo: body(v.bodyNo, 'Norwegian text') || undefined,
        meta: text(v.meta, 300, 'small line'),
        metaNo: no(v.metaNo, 300, 'small line'),
        soon: v.soon !== false,
      }
      if (out.style === 'feature') out.at = v.at === 'right' ? 'right' : 'left'
      if (v.media !== undefined && v.media !== null) out.media = mediaRef(v.media)
      if (v.link !== undefined && v.link !== null) {
        const l = v.link as Obj
        if (!isObj(l)) throw new LayoutError('A link is an address and its words')
        const href = text(l.href, 2000, 'link address')
        if (href) {
          if (!safeHref(href) && !siteOwnHref(href)) throw new LayoutError(LINK_RULE)
          out.link = { href, text: text(l.text, 200, 'link words') || 'Read more', textNo: no(l.textNo, 200, 'link words') }
        }
      }
      return out
    }
    case 'columns': {
      if (!Array.isArray(v.columns) || v.columns.length < 1) throw new LayoutError('A row has at least one column')
      if (v.columns.length > MAX_COLUMNS) throw new LayoutError(`A row has at most ${MAX_COLUMNS} columns`)
      const columns = v.columns.map((c): Column => {
        if (!isObj(c)) throw new LayoutError('A column must be an object')
        if (c.items !== undefined && !Array.isArray(c.items)) throw new LayoutError('A column holds a list of blocks')
        return { id: idOf(c, 'A column id'), span: span(c.span), items: ((c.items as unknown[] | undefined) ?? []).map((x) => block(x, true) as ColumnItem) }
      })
      return { id, type: 'columns', ...look(v), columns, align: v.align === 'center' ? 'center' : 'top' }
    }
    default:
      throw new LayoutError(`There is no block type ${String(v.type)}`)
  }
}

/** Drops undefined fields, so a layout compares and stores the same however it was made. */
const tidy = <T extends object>(b: T): T => JSON.parse(JSON.stringify(b)) as T

/** A whole layout from the editor, checked. Throws LayoutError with a message for the person. */
export function parseLayout(v: unknown): Block[] {
  if (!Array.isArray(v)) throw new LayoutError('A layout is a list of blocks')
  if (v.length > MAX_BLOCKS) throw new LayoutError(`A page holds at most ${MAX_BLOCKS} blocks`)
  const out = v.map((x) => block(x)).map(tidy)
  if (allBlocks(out).length > MAX_BLOCKS) throw new LayoutError(`A page holds at most ${MAX_BLOCKS} blocks, those in columns included`)
  const ids = new Set<string>()
  const sections = new Set<SectionId>()
  const own = (id: string) => {
    if (ids.has(id)) throw new LayoutError(`Two blocks have the id ${id}`)
    ids.add(id)
  }
  for (const b of out) if (b.type === 'columns') b.columns.forEach((c) => own(c.id))
  for (const b of allBlocks(out)) {
    own(b.id)
    if (b.type === 'section') {
      if (sections.has(b.section)) throw new LayoutError(`${SECTION_LABEL[b.section]} is on the page twice`)
      sections.add(b.section)
    }
  }
  return out
}

/** Every block of a layout, those in columns after their row. */
export function allBlocks(blocks: readonly Block[]): Block[]
export function allBlocks(blocks: readonly ShownBlock[]): ShownBlock[]
export function allBlocks(blocks: readonly (Block | ShownBlock)[]): (Block | ShownBlock)[] {
  const withCards = (b: Block | ShownBlock): (Block | ShownBlock)[] =>
    b.type === 'section' ? [b, ...((b.projects ?? []) as (Block | ShownBlock)[]), ...((b.cards ?? []) as (Block | ShownBlock)[])] : [b]
  return blocks.flatMap((b) => (b.type === 'columns' ? [b, ...b.columns.flatMap((c) => (c.items as (Block | ShownBlock)[]).flatMap(withCards))] : withCards(b)))
}

/** The same layout, whatever the order of its keys. */
export const sameLayout = (a: readonly Block[], b: readonly Block[]) => JSON.stringify(a.map(canonical)) === JSON.stringify(b.map(canonical))

function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical)
  if (isObj(v)) return Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, canonical(v[k])]))
  return v
}

// ── Resolved blocks: what the page renders ──────────────────────────────────

/** A picture of a pin. `src` is a URL when rendering, a frozen file's name when stored. */
export interface ShownPhoto {
  kind: 'photo'
  src: string
  width: number | null
  height: number | null
  animated: boolean
  alt: string
}
/** A drawing: its SVG (a mask for mono ink) and the centre-line file for the draw-on, if it has one. */
export interface ShownDrawing {
  kind: 'drawing'
  svg: string
  line: string | null
  ink: 'mono' | 'color'
  aspect: string
  alt: string
}
/** Only in the owner's draft: a source that is gone or cannot be published. */
export interface ShownMissing {
  kind: 'missing'
  label: string
}
export type Shown = ShownPhoto | ShownDrawing | ShownMissing

/** A pin in a collection, as the gallery shows pins. */
export type CollectionItem =
  | { kind: 'photo'; src: string; width: number; height: number; animated: boolean; title: string; caption: string; alt: string }
  | { kind: 'video'; src: string | null; width: number | null; height: number | null; youtubeId: string; title: string; caption: string; alt: string }
  | { kind: 'link'; src: string | null; width: number | null; height: number | null; url: string; host: string; title: string; caption: string; alt: string }

/** A card, resolved. */
export type ShownCard = Omit<CardBlock, 'media' | 'alt'> & { media?: Shown }

/** A column's block, resolved. */
export type ShownItem =
  | ({ id: string; type: 'section'; section: SectionId; side?: { media: Shown; at: Side }; links?: LinksSet; projects?: ShownCard[]; cards?: ShownCard[] } & Look)
  | LinksBlock
  | { id: string; type: 'image'; media: ShownPhoto | ShownMissing; caption: string; captionNo?: string; width: Width }
  | { id: string; type: 'drawing'; media: ShownDrawing | ShownMissing; caption: string; captionNo?: string; width: Width }
  | { id: string; type: 'collection'; title: string; titleNo?: string; intro: string; introNo?: string; items: CollectionItem[]; missing?: string }
  | { id: string; type: 'text'; heading: string; headingNo?: string; body: string; bodyNo?: string }
  | ShownCard

export type ShownBlock =
  | ShownItem
  | ({ id: string; type: 'columns'; align: Align; columns: { id: string; span: number; items: ShownItem[] }[] } & Look)

/** What a published rev stores: shown blocks whose `src`, `svg` and `line` are frozen file names. */
export type FrozenBlock = ShownBlock

/** Every file name or URL in shown blocks, mapped (frozen names → URLs, as the page is served). */
export function mapFiles(blocks: readonly ShownBlock[], f: (file: string) => string): ShownBlock[] {
  const media = <M extends Shown>(m: M): M => {
    if (m.kind === 'photo') return { ...m, src: f(m.src) }
    if (m.kind === 'drawing') return { ...m, svg: f(m.svg), line: m.line ? f(m.line) : null }
    return m
  }
  const item = (b: ShownItem): ShownItem => {
    if (b.type === 'section') {
      const out = b.side ? { ...b, side: { ...b.side, media: media(b.side.media) } } : { ...b }
      if (b.projects) out.projects = b.projects.map((c) => (c.media ? { ...c, media: media(c.media) } : c))
      if (b.cards) out.cards = b.cards.map((c) => (c.media ? { ...c, media: media(c.media) } : c))
      return out
    }
    if (b.type === 'image' || b.type === 'drawing') return { ...b, media: media(b.media) } as ShownItem
    if (b.type === 'card') return b.media ? { ...b, media: media(b.media) } : b
    if (b.type === 'collection') return { ...b, items: b.items.map((i) => (i.src ? { ...i, src: f(i.src) } : i)) as CollectionItem[] }
    return b
  }
  return blocks.map((b) => {
    if (b.type === 'columns') return { ...b, columns: b.columns.map((c) => ({ ...c, items: c.items.map(item) })) }
    return item(b)
  })
}

/** The files a set of frozen blocks names. */
export function filesOf(blocks: readonly ShownBlock[]): string[] {
  const out = new Set<string>()
  mapFiles(blocks, (f) => (out.add(f), f))
  return [...out]
}

/** The page as it was before layouts. */
export const DEFAULT_SHOWN: readonly ShownBlock[] = DEFAULT_LAYOUT.map(({ id, section }) => ({ id, type: 'section', section }))

/** A frozen file's public name: 32 hex of its sha256 and its extension. */
export const PAGE_FILE = /^[0-9a-f]{32}\.(jpg|png|gif|webp|svg)$/

/** "960:1200" → "4:5", so cssAspect takes it. */
export function aspectOf(width: number, height: number): string {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
  if (!(width > 0 && height > 0)) return '1:1'
  const w = Math.round(width)
  const h = Math.round(height)
  const g = gcd(w, h)
  let [x, y] = [w / g, h / g]
  // cssAspect takes up to four digits a side.
  while (x > 9999 || y > 9999) [x, y] = [Math.round(x / 10) || 1, Math.round(y / 10) || 1]
  return `${x}:${y}`
}

/** A new block's id. */
export const newBlockId = (type: BlockType | 'col', taken: ReadonlySet<string>) => {
  for (let i = 0; ; i++) {
    const id = `${type}-${Math.random().toString(36).slice(2, 8)}${i ? `-${i}` : ''}`
    if (!taken.has(id)) return id
  }
}
