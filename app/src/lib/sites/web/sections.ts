/**
 * One section of a copy doc, cut out of its Markdown and put back: what the
 * owner's Edit buttons on the site change (cms.ts). Sections are found exactly
 * as parse.ts finds them: the first `#` heading naming Hero, About, What I do,
 * Projects or Freelance (or their Norwegian names), and in Projects each `##`.
 *
 * Only the edited stretch of text changes. Everything before and after it is
 * kept byte for byte, line ends included, and saving a section unchanged gives
 * back the very same doc. No dependencies, so Node can test it.
 */
import { builtIn, type PageCopy, type Pitch, type Project } from './content'
import type { Lang } from './i18n'
import { headingOf, plainText, SECTIONS, sectionOf, type SectionName, type Text } from './parse'

/** hero, about, what i do, freelance; or project:N, the Nth card (from 0). */
export type SectionKey = Exclude<SectionName, 'projects'> | `project:${number}`

export function parseKey(v: unknown): SectionKey | null {
  if (typeof v !== 'string') return null
  if (v === 'hero' || v === 'about' || v === 'what i do' || v === 'freelance') return v
  const m = /^project:(\d{1,2})$/.exec(v)
  return m ? (`project:${Number(m[1])}` as SectionKey) : null
}

export class SectionError extends Error {}

interface Line {
  start: number
  /** After the line's end (its \n, or the end of the doc). */
  end: number
  heading: { level: number; text: string } | null
}

function linesOf(md: string): Line[] {
  const out: Line[] = []
  for (let start = 0; start < md.length; ) {
    const nl = md.indexOf('\n', start)
    const end = nl < 0 ? md.length : nl + 1
    out.push({ start, end, heading: headingOf(md.slice(start, nl < 0 ? md.length : nl)) })
    start = end
  }
  return out
}

interface Top {
  name: SectionName
  line: Line
  /** Where the section ends: the next `#` heading, or the end of the doc. */
  end: number
}

/** The doc's known sections, each the first `#` heading that names it. */
function tops(md: string, lines = linesOf(md)): Top[] {
  const out: Top[] = []
  const firsts = lines.filter((l) => l.heading?.level === 1)
  firsts.forEach((l, i) => {
    const name = sectionOf(l.heading!.text)
    const end = firsts[i + 1]?.start ?? md.length
    if (name && !out.some((t) => t.name === name)) out.push({ name, line: l, end })
  })
  return out
}

/** The stretch of the doc a key edits, or null when the doc lacks it. */
function span(md: string, key: SectionKey): { start: number; end: number; whole: boolean } | null {
  const lines = linesOf(md)
  const all = tops(md, lines)
  if (!key.startsWith('project:')) {
    const t = all.find((x) => x.name === key)
    // The section's body: after its heading line, up to the next section.
    return t ? { start: t.line.end, end: t.end, whole: true } : null
  }
  const n = Number(key.slice('project:'.length))
  const p = all.find((x) => x.name === 'projects')
  if (!p) return null
  const cards = lines.filter((l) => l.start > p.line.start && l.start < p.end && l.heading?.level === 2)
  const card = cards[n]
  return card ? { start: card.start, end: cards[n + 1]?.start ?? p.end, whole: false } : null
}

/** A stretch split into the text to edit and the white space around it, which is kept. */
function cut(region: string) {
  const core = region.trim()
  if (!core) return { lead: region, core: '', trail: '' }
  const lead = region.slice(0, region.indexOf(core))
  return { lead, core, trail: region.slice(lead.length + core.length) }
}

export interface Section {
  key: SectionKey
  /** False when the doc has no such section: the text is the site's built-in one. */
  exists: boolean
  text: string
}

/** The section's Markdown as the owner edits it: a whole section's body, or a card with its `##` line. */
export function sectionText(md: string, key: SectionKey, lang: Lang): Section {
  const s = span(md, key)
  if (s) return { key, exists: true, text: cut(md.slice(s.start, s.end)).core.replace(/\r\n/g, '\n') }
  if (key.startsWith('project:') && sectionTextExists(md, 'projects')) {
    throw new SectionError('There is no such project card in the doc any more; reload the page')
  }
  return { key, exists: false, text: builtInMarkdown(key, lang) }
}

const sectionTextExists = (md: string, name: SectionName) => tops(md).some((t) => t.name === name)

/** What a section's new text may not hold: a `#` heading would start another section. */
function checkText(key: SectionKey, text: string) {
  const heads = text.split('\n').map(headingOf)
  if (heads.some((h) => h?.level === 1)) throw new SectionError('A # heading would start a new section; use ## and ### inside one')
  if (key.startsWith('project:')) {
    if (heads[0]?.level !== 2) throw new SectionError('A project card starts with its ## name')
    if (heads.slice(1).some((h) => h?.level === 2)) throw new SectionError('One project card has one ## name; add a card with Edit on the projects')
  }
}

const HEADINGS: Record<Lang, Record<SectionName, string>> = {
  en: { hero: 'Hero', about: 'About', 'what i do': 'What I do', projects: 'Projects', freelance: 'Freelance' },
  no: { hero: 'Intro', about: 'Om meg', 'what i do': 'Dette gjør jeg', projects: 'Prosjekter', freelance: 'Frilans' },
}

/**
 * The doc with one section's text replaced. A section the doc lacks is added
 * in the site's order (a card the doc lacks adds the whole Projects section,
 * from the built-in cards). Throws SectionError for text that would change
 * more than its own section.
 */
export function replaceSection(md: string, key: SectionKey, text: string, lang: Lang): string {
  const next = text.replace(/\r\n?/g, '\n').trim()
  checkText(key, next)
  const s = span(md, key)
  if (s) {
    const region = md.slice(s.start, s.end)
    const { lead, core, trail } = cut(region)
    // The same words: the doc as it is, whatever its line ends.
    if (core.replace(/\r\n/g, '\n') === next) return md
    const eol = eolOf(region || md)
    // A heading on the doc's last line, with no line end: the text goes on the next line.
    const before = s.whole && s.start === md.length && !md.endsWith('\n') && next ? eol('\n') : ''
    return md.slice(0, s.start) + before + lead + eol(next) + trail + md.slice(s.end)
  }
  const eol = eolOf(md)
  if (key.startsWith('project:')) {
    if (sectionTextExists(md, 'projects')) throw new SectionError('There is no such project card in the doc any more; reload the page')
    const n = Number(key.slice('project:'.length))
    const cards = builtIn[lang].projects.map(projectMarkdown)
    if (n >= cards.length) throw new SectionError('There is no such project card')
    cards[n] = next
    return insert(md, 'projects', cards.join('\n\n'), lang, eol)
  }
  return insert(md, key as SectionName, next, lang, eol)
}

/** New lines are written with the text's own line ends: CRLF only where every line end is CRLF. */
function eolOf(text: string): (s: string) => string {
  const crlf = text.includes('\r\n') && !/(^|[^\r])\n/.test(text)
  return (s) => (crlf ? s.replace(/\n/g, '\r\n') : s)
}

/** Adds a section before the first one that comes after it on the page, or at the end. */
function insert(md: string, name: SectionName, body: string, lang: Lang, eol: (s: string) => string): string {
  const block = `# ${HEADINGS[lang][name]}\n${body}\n`
  const order = SECTIONS.indexOf(name)
  const after = tops(md).find((t) => SECTIONS.indexOf(t.name) > order)
  if (after) return md.slice(0, after.line.start) + eol(block + '\n') + md.slice(after.line.start)
  if (!md.trim()) return eol(block)
  const gap = md.endsWith('\n\n') || md.endsWith('\r\n\r\n') ? '' : md.endsWith('\n') ? '\n' : '\n\n'
  return md + eol(gap + block)
}

// ── The built-in text as copy-doc Markdown ──────────────────────────────────

const t = (x: Text) => plainText(x)

export function projectMarkdown(p: Project): string {
  const lines = [`## ${t(p.name)}`, t(p.line)]
  if (p.stack && t(p.stack)) lines.push(`- Stack: ${t(p.stack)}`)
  if (p.link) lines.push(`- Link: [${t(p.link.text)}](${p.link.href})`)
  lines.push(`- Slot: ${p.slot}`)
  return lines.join('\n')
}

function pitchMarkdown(p: Pitch, lang: Lang): string {
  const cols = p.offers.map((o) => `### ${t(o.title)}\n${o.items.map((i) => `- ${t(i)}`).join('\n')}`)
  cols.push(`### ${lang === 'no' ? 'Slik fungerer det' : 'How it works'}\n${p.how.map((h, i) => `${i + 1}. ${t(h)}`).join('\n')}`)
  cols.push(`### ${lang === 'no' ? 'Priser' : 'Pricing'}\n${p.pricing.map((r) => `- ${t(r.size)}${t(r.note) ? ` (${t(r.note)})` : ''}: ${t(r.price)}`).join('\n')}`)
  return `## ${t(p.headline)}\n${cols.join('\n\n')}`
}

/** A section of the built-in text, written as the doc would have it. */
export function builtInMarkdown(key: SectionKey, lang: Lang, copy: PageCopy = builtIn[lang]): string {
  if (key === 'hero') return t(copy.hero.lede)
  if (key === 'about') return copy.about.map(t).join('\n\n')
  if (key === 'what i do') return copy.skills.map((s) => `## ${t(s.title)}\n${t(s.body)}`).join('\n\n')
  if (key === 'freelance') return pitchMarkdown(copy.pitch, lang)
  const p = copy.projects[Number(key.slice('project:'.length))]
  if (!p) throw new SectionError('There is no such project card')
  return projectMarkdown(p)
}
