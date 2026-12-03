// Parser for the site copy (../SITE-COPY.md, "The doc's format").
// A small Markdown subset: top-level `#` sections, `##`/`###` sub-headings,
// paragraphs, `-`/`1.` lists, and inline **bold**, *italic* and [links](https://...).
// It never produces HTML: the result is a tree of plain values that Rich.tsx
// turns into elements (html/jsx-runtime.ts). No dependencies, no DOM, so Node can test it.

/** Inline text: plain strings, bold, italic and links. */
export type Inline =
  | string
  | { b: Inline[] }
  | { i: Inline[] }
  | { href: string; c: Inline[] }

export type RichText = Inline[]

/** Text that is either a plain string (built-in copy) or parsed rich text (published copy). */
export type Text = string | RichText

export interface CopyProject {
  slot: string
  name: RichText
  line: RichText
  stack?: RichText
  link?: { href: string; text: RichText }
}

export interface CopyPitch {
  headline?: RichText
  offers?: { title: RichText; items: RichText[] }[]
  how?: RichText[]
  pricing?: { size: RichText; note: RichText; price: RichText }[]
}

/** Only the sections the doc had; anything missing keeps the site's built-in text. */
export interface SiteCopy {
  hero?: { lede: RichText }
  about?: RichText[]
  skills?: { title: RichText; body: RichText }[]
  projects?: CopyProject[]
  pitch?: CopyPitch
}

export interface ParseResult {
  copy: SiteCopy
  warnings: string[]
}

// ---------- inline -----------------------------------------------------------

const SAFE_HREF = /^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i

/** Can a link go to this href? Only http(s) and mailto. */
export const safeHref = (href: string) => SAFE_HREF.test(href.trim())

/**
 * A path to a post on the site itself, which only a project card's Link may
 * use: /writing/<slug>, or /no/writing/<slug> for a Norwegian post. Nothing
 * else: no other path, no `..`, no query, no `//host`.
 */
const SITE_POST = /^\/(?:no\/)?writing\/[a-z0-9-]{1,60}$/

/** Is this one of the site's own post paths (a project card's Link)? */
export const sitePostHref = (href: string) => SITE_POST.test(href)

/** The site's own pages besides posts that a link may go to: STARCADE (lib/sites/starcade.ts). */
const SITE_PAGE = /^\/starcade\/$/

/** A path on the site itself that a link may have: a post, or one of its own pages (/starcade/). */
export const siteOwnHref = (href: string) => SITE_POST.test(href) || SITE_PAGE.test(href)

const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c)

/** Index of the `**` closing a bold opened before `from`, or -1. */
function closeBold(s: string, from: number): number {
  for (let j = from; j < s.length - 1; j++) {
    if (s[j] === '\\') {
      j++
      continue
    }
    if (s[j] === '*' && s[j + 1] === '*' && !isSpace(s[j - 1])) return j
  }
  return -1
}

/** Index of a single `*` closing an italic opened before `from`, skipping `**` pairs, or -1. */
function closeItalic(s: string, from: number): number {
  for (let j = from; j < s.length; j++) {
    if (s[j] === '\\') {
      j++
      continue
    }
    if (s[j] !== '*') continue
    if (s[j + 1] === '*') {
      // a bold inside the italic: jump over it whole
      const end = closeBold(s, j + 2)
      if (end < 0) return -1
      j = end + 1
      continue
    }
    if (!isSpace(s[j - 1])) return j
  }
  return -1
}

/** `[text](href)` starting at i: [textEnd, hrefStart, hrefEnd, end] or null. */
function matchLink(s: string, i: number): [number, number, number, number] | null {
  let depth = 0
  let j = i
  for (; j < s.length; j++) {
    if (s[j] === '\\') {
      j++
      continue
    }
    if (s[j] === '[') depth++
    else if (s[j] === ']' && --depth === 0) break
  }
  if (j >= s.length || s[j + 1] !== '(') return null
  // the href may hold balanced parentheses: (https://en.wikipedia.org/wiki/Oslo_(city))
  let close = -1
  for (let k = j + 2, d = 1; k < s.length; k++) {
    if (s[k] === '(') d++
    else if (s[k] === ')' && --d === 0) {
      close = k
      break
    }
  }
  if (close < 0) return null
  const href = s.slice(j + 2, close)
  if (!href.trim() || /\s/.test(href.trim())) return null
  return [j, j + 2, close, close + 1]
}

function push(out: Inline[], node: Inline) {
  if (typeof node === 'string') {
    if (!node) return
    const last = out[out.length - 1]
    if (typeof last === 'string') out[out.length - 1] = last + node
    else out.push(node)
  } else out.push(node)
}

/** Parse one line (or joined paragraph) of inline Markdown. */
export function parseInline(s: string, warn: (msg: string) => void = () => {}): RichText {
  const out: Inline[] = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (c === '\\' && i + 1 < s.length && /[\\*[\]()_#`-]/.test(s[i + 1])) {
      push(out, s[i + 1])
      i += 2
      continue
    }
    if (c === '[') {
      const m = matchLink(s, i)
      if (m) {
        const [textEnd, hrefStart, hrefEnd, end] = m
        const text = parseInline(s.slice(i + 1, textEnd), warn)
        const href = s.slice(hrefStart, hrefEnd).trim()
        if (safeHref(href)) out.push({ href, c: text })
        else {
          warn(`dropped a link to ${JSON.stringify(href)} (only https://, http:// and mailto: links are kept)`)
          for (const t of text) push(out, t)
        }
        i = end
        continue
      }
    }
    if (c === '*' && s[i + 1] === '*' && !isSpace(s[i + 2])) {
      const end = closeBold(s, i + 2)
      if (end > i + 2) {
        out.push({ b: parseInline(s.slice(i + 2, end), warn) })
        i = end + 2
        continue
      }
    }
    if (c === '*' && s[i + 1] !== '*' && !isSpace(s[i + 1])) {
      const end = closeItalic(s, i + 1)
      if (end > i + 1) {
        out.push({ i: parseInline(s.slice(i + 1, end), warn) })
        i = end + 1
        continue
      }
    }
    push(out, c)
    i++
  }
  return out
}

/** The words of rich text with the markup gone. */
export function plainText(r: RichText | string): string {
  if (typeof r === 'string') return r
  return r.map((n) => (typeof n === 'string' ? n : 'b' in n ? plainText(n.b) : 'i' in n ? plainText(n.i) : plainText(n.c))).join('')
}

// ---------- blocks -----------------------------------------------------------

type Block =
  | { k: 'h'; level: number; text: string; line: number }
  | { k: 'p'; text: string; line: number }
  | { k: 'li'; ordered: boolean; text: string; line: number }

/** Lines -> headings, paragraphs (lines joined by spaces) and list items. */
function blocks(markdown: string): Block[] {
  const out: Block[] = []
  let para: { k: 'p'; text: string; line: number } | null = null
  let item: { k: 'li'; ordered: boolean; text: string; line: number } | null = null
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  lines.forEach((raw, n) => {
    const line = raw.trim()
    if (!line) {
      para = item = null
      return
    }
    const h = /^(#{1,6})\s+(.*?)(?:\s+#+)?$/.exec(line)
    if (h) {
      para = item = null
      out.push({ k: 'h', level: h[1].length, text: h[2].trim(), line: n + 1 })
      return
    }
    const li = /^(?:([-*+])|(\d{1,3})[.)])\s+(.*)$/.exec(line)
    if (li) {
      para = null
      item = { k: 'li', ordered: !li[1], text: li[3].trim(), line: n + 1 }
      out.push(item)
      return
    }
    if (item && /^\s/.test(raw)) {
      // an indented line under a list item continues it
      item.text += ' ' + line
      return
    }
    item = null
    if (para) para.text += ' ' + line
    else {
      para = { k: 'p', text: line, line: n + 1 }
      out.push(para)
    }
  })
  return out
}

// ---------- sections ---------------------------------------------------------

type Warn = (msg: string) => void

interface Sub {
  title: string
  line: number
  body: Block[]
}

/** Split blocks at headings of `level`; blocks before the first one are `lead`. */
function split(body: Block[], level: number): { lead: Block[]; subs: Sub[] } {
  const lead: Block[] = []
  const subs: Sub[] = []
  for (const b of body) {
    if (b.k === 'h' && b.level === level) subs.push({ title: b.text, line: b.line, body: [] })
    else (subs.length ? subs[subs.length - 1].body : lead).push(b)
  }
  return { lead, subs }
}

const describe = (b: Block) => (b.k === 'h' ? `heading "${'#'.repeat(b.level)} ${b.text}"` : b.k === 'li' ? 'list item' : 'paragraph')

function ignore(blocks: Block[], where: string, warn: Warn) {
  for (const b of blocks) warn(`line ${b.line}: ${where}: ignored ${describe(b)}`)
}

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const SLOT = /^[a-z0-9-]{1,32}\/[a-z0-9-]{1,64}$/

function hero(body: Block[], warn: Warn): SiteCopy['hero'] {
  const text = body.filter((b) => b.k !== 'h').map((b) => b.text)
  ignore(
    body.filter((b) => b.k === 'h'),
    'Hero',
    warn,
  )
  if (!text.length) return undefined
  return { lede: parseInline(text.join(' '), warn) }
}

function about(body: Block[], warn: Warn): SiteCopy['about'] {
  const paras = body.filter((b) => b.k !== 'h').map((b) => parseInline(b.text, warn))
  ignore(
    body.filter((b) => b.k === 'h'),
    'About',
    warn,
  )
  return paras.length ? paras : undefined
}

function skills(body: Block[], warn: Warn): SiteCopy['skills'] {
  const { lead, subs } = split(body, 2)
  ignore(lead, 'What I do (before the first ##)', warn)
  const out: NonNullable<SiteCopy['skills']> = []
  for (const s of subs) {
    const text = s.body.filter((b) => b.k !== 'h')
    ignore(
      s.body.filter((b) => b.k === 'h'),
      `What I do, ${s.title}`,
      warn,
    )
    if (!s.title) {
      warn(`line ${s.line}: What I do: a skill with no title; skipped`)
      continue
    }
    if (!text.length) warn(`line ${s.line}: What I do, ${s.title}: no paragraph`)
    out.push({ title: parseInline(s.title, warn), body: parseInline(text.map((b) => b.text).join(' '), warn) })
  }
  return out.length ? out : undefined
}

function projects(body: Block[], site: string, warn: Warn): SiteCopy['projects'] {
  const { lead, subs } = split(body, 2)
  ignore(lead, 'Projects (before the first ##)', warn)
  const out: CopyProject[] = []
  for (const s of subs) {
    const where = `line ${s.line}: Projects, ${s.title || '(no name)'}`
    if (!s.title) {
      warn(`${where}: a project with no name; skipped`)
      continue
    }
    const name = parseInline(s.title, warn)
    const p: CopyProject = { slot: `${site}/project-${slugify(plainText(name)) || 'untitled'}`, name, line: [] }
    let gotLine = false
    for (const b of s.body) {
      if (b.k === 'p') {
        if (!gotLine) {
          p.line = parseInline(b.text, warn)
          gotLine = true
        } else warn(`line ${b.line}: Projects, ${s.title}: only the first paragraph is used; ignored another`)
      } else if (b.k === 'li') {
        const kv = /^([A-Za-z]+)\s*:\s*(.*)$/.exec(b.text)
        const key = kv ? (KEY_ALIASES[kv[1].toLowerCase()] ?? kv[1].toLowerCase()) : undefined
        const value = kv?.[2].trim() ?? ''
        if (key === 'stack') p.stack = parseInline(value, warn)
        else if (key === 'link') {
          // [text](/writing/slug): a post on this site, the one relative link a card may have
          const m = value.startsWith('[') ? matchLink(value, 0) : null
          const own = m && m[3] === value.length ? value.slice(m[1], m[2]).trim() : ''
          if (siteOwnHref(own)) {
            const text = parseInline(value.slice(1, m![0]), warn)
            p.link = { href: own, text: text.length ? text : [own] }
            continue
          }
          let warned = false
          const r = parseInline(value, (m) => {
            warned = true
            warn(m)
          })
          const only = r.length === 1 && typeof r[0] !== 'string' && 'href' in r[0] ? r[0] : null
          if (only) p.link = { href: only.href, text: only.c.length ? only.c : [only.href] }
          else if (!warned)
            // an unsafe link was already warned about (and dropped) by parseInline
            warn(`line ${b.line}: Projects, ${s.title}: Link must be one Markdown link like [GitHub](https://...) or [Read more](/writing/a-post); ignored`)
        } else if (key === 'slot') {
          if (SLOT.test(value)) p.slot = value
          else warn(`line ${b.line}: Projects, ${s.title}: Slot ${JSON.stringify(value)} is not like ${site}/project-name; using ${p.slot}`)
        } else warn(`line ${b.line}: Projects, ${s.title}: ignored list item ${JSON.stringify(b.text)} (keys are Stack, Link, Slot)`)
      } else ignore([b], `Projects, ${s.title}`, warn)
    }
    if (!gotLine) warn(`${where}: no paragraph for its line`)
    out.push(p)
  }
  return out.length ? out : undefined
}

function pitch(body: Block[], warn: Warn): SiteCopy['pitch'] {
  const { lead, subs } = split(body, 2)
  ignore(lead, 'Freelance (before the ## headline)', warn)
  if (!subs.length) return undefined
  if (subs.length > 1) for (const s of subs.slice(1)) warn(`line ${s.line}: Freelance: only the first ## is the headline; ignored "## ${s.title}" and what follows it`)
  const head = subs[0]
  const out: CopyPitch = {}
  if (head.title) out.headline = parseInline(head.title, warn)
  const cols = split(head.body, 3)
  ignore(cols.lead, 'Freelance (between the headline and the first ###)', warn)
  for (const c of cols.subs) {
    const items = c.body.filter((b) => b.k === 'li')
    ignore(
      c.body.filter((b) => b.k !== 'li'),
      `Freelance, ${c.title}`,
      warn,
    )
    const raw = c.title.trim().replace(/\s+/g, ' ').toLowerCase()
    const name = COLUMN_ALIASES[raw] ?? raw
    if (!items.length) {
      warn(`line ${c.line}: Freelance, ${c.title}: no list items; skipped`)
      continue
    }
    if (name === 'how it works') {
      out.how = items.map((b) => parseInline(b.text, warn))
    } else if (name === 'pricing') {
      const rows: NonNullable<CopyPitch['pricing']> = []
      for (const b of items) {
        const m = /^(.+?)(?:\s*\(([^)]*)\))?\s*:\s*(.+)$/.exec(b.text)
        if (!m) {
          warn(`line ${b.line}: Freelance, Pricing: ${JSON.stringify(b.text)} is not "Size (note): price"; skipped`)
          continue
        }
        rows.push({ size: parseInline(m[1].trim(), warn), note: parseInline((m[2] ?? '').trim(), warn), price: parseInline(m[3].trim(), warn) })
      }
      if (rows.length) out.pricing = rows
    } else {
      ;(out.offers ??= []).push({ title: parseInline(c.title, warn), items: items.map((b) => parseInline(b.text, warn)) })
    }
  }
  return Object.keys(out).length ? out : undefined
}

export const SECTIONS = ['hero', 'about', 'what i do', 'projects', 'freelance'] as const
export type SectionName = (typeof SECTIONS)[number]

// A Norwegian doc (site cc-no) may use Norwegian headings and keys. Matched
// case-insensitively, like the English ones.
const SECTION_ALIASES: Record<string, (typeof SECTIONS)[number]> = {
  intro: 'hero',
  'om meg': 'about',
  om: 'about',
  'dette gjør jeg': 'what i do',
  'hva jeg gjør': 'what i do',
  prosjekter: 'projects',
  frilans: 'freelance',
}
const COLUMN_ALIASES: Record<string, string> = {
  'slik fungerer det': 'how it works',
  'slik jobber jeg': 'how it works',
  priser: 'pricing',
  pris: 'pricing',
}
const KEY_ALIASES: Record<string, string> = { teknologi: 'stack', lenke: 'link', plass: 'slot' }

/** The section a `#` heading's text names (English or Norwegian, any case), or null. */
export function sectionOf(title: string): SectionName | null {
  const raw = title.trim().replace(/\s+/g, ' ').toLowerCase()
  const name = SECTION_ALIASES[raw] ?? raw
  return (SECTIONS as readonly string[]).includes(name) ? (name as SectionName) : null
}

/** A heading line as the parser sees it: `#`..`######`, a space, text; or null. */
export function headingOf(line: string): { level: number; text: string } | null {
  const h = /^(#{1,6})\s+(.*?)(?:\s+#+)?$/.exec(line.trim())
  return h ? { level: h[1].length, text: h[2].trim() } : null
}

/**
 * Parse a published copy doc. Never throws: anything it can't use becomes a
 * warning, and a section that yields nothing is left out (the site keeps its own).
 */
export function parseCopy(markdown: string, site = 'cc'): ParseResult {
  // A language's copy (cc-no) shares the site's art slots (cc/...).
  site = site.replace(/-no$/, '')
  const warnings: string[] = []
  const warn: Warn = (m) => warnings.push(m)
  const copy: SiteCopy = {}
  if (typeof markdown !== 'string') return { copy, warnings: ['markdown is not a string; using the built-in text'] }

  const { lead, subs } = split(blocks(markdown), 1)
  ignore(lead, 'before the first # section', warn)
  const seen = new Set<string>()
  for (const s of subs) {
    const name = sectionOf(s.title)
    if (!name) {
      warn(`line ${s.line}: unknown section "# ${s.title}"; ignored (known: Hero, About, What I do, Projects, Freelance)`)
      continue
    }
    if (seen.has(name)) {
      warn(`line ${s.line}: section "# ${s.title}" appears twice; ignored the second`)
      continue
    }
    seen.add(name)
    const before = warnings.length
    const value =
      name === 'hero'
        ? (copy.hero = hero(s.body, warn))
        : name === 'about'
          ? (copy.about = about(s.body, warn))
          : name === 'what i do'
            ? (copy.skills = skills(s.body, warn))
            : name === 'projects'
              ? (copy.projects = projects(s.body, site, warn))
              : (copy.pitch = pitch(s.body, warn))
    if (value === undefined) {
      if (warnings.length === before) warn(`line ${s.line}: section "# ${s.title}" is empty; keeping the built-in text`)
      else warn(`line ${s.line}: nothing usable in "# ${s.title}"; keeping the built-in text`)
    }
  }
  for (const k of Object.keys(copy) as (keyof SiteCopy)[]) if (copy[k] === undefined) delete copy[k]
  return { copy, warnings }
}

/** The shape pull-art writes to src/copy/<site>.json (the janki endpoint's body). */
export interface CopyFile {
  version: 1
  site: string
  rev: number
  publishedAt: string
  title?: string
  markdown: string
}

/** Check a copy.json body; returns why it is unusable, or null. */
export function copyFileProblem(f: unknown, site: string): string | null {
  if (!f || typeof f !== 'object') return 'not an object'
  const o = f as Record<string, unknown>
  if (o.version !== 1) return `unsupported version ${JSON.stringify(o.version)}`
  if (o.site !== site) return `for site ${JSON.stringify(o.site)}, wanted ${JSON.stringify(site)}`
  if (typeof o.markdown !== 'string') return 'markdown is not a string'
  return null
}
