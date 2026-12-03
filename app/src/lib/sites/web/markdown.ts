// Markdown for writing posts (../WRITING-AND-PINS.md), parsed into a tree of
// plain values that Markdown.tsx turns into React elements. It never produces
// HTML: raw HTML in a post stays text. Links are kept only for http(s) and
// mailto. `![alt](image:N)` places the post's image N; images not placed come
// after the text. No DOM and no dependencies, so Node can test it.
//
// What it knows: # to ###### headings (shifted down one, the page's <h1> is the
// title), paragraphs, - * + and 1. lists, > quotes, ``` fenced code, ---
// rules, and inline **bold**, *italic*, `code` and [links](https://...).

import { parseInline, plainText, type Inline, type RichText } from './parse'

/** Inline text: the site copy's inline nodes, plus code spans. */
export type PostInline = Inline | { code: string }

export type PostBlock =
  | { t: 'h'; level: 2 | 3 | 4; c: PostInline[] }
  | { t: 'p'; c: PostInline[] }
  | { t: 'ul' | 'ol'; items: PostInline[][] }
  | { t: 'quote'; blocks: PostBlock[] }
  | { t: 'code'; text: string }
  | { t: 'hr' }
  | { t: 'img'; n: number }

export interface PostTree {
  blocks: PostBlock[]
  /** Image numbers the text never placed, in order: shown after it. */
  after: number[]
  warnings: string[]
}

type Warn = (msg: string) => void

// ---------- inline -----------------------------------------------------------

/** `![alt](target)` at i: [end, target] or null. */
function matchImage(s: string, i: number): [number, string] | null {
  if (s[i] !== '!' || s[i + 1] !== '[') return null
  const close = s.indexOf('](', i + 2)
  if (close < 0) return null
  // the target may hold balanced parentheses, as javascript:alert(1) does
  let end = -1
  for (let k = close + 2, d = 1; k < s.length; k++) {
    if (s[k] === '(') d++
    else if (s[k] === ')' && --d === 0) {
      end = k
      break
    }
  }
  if (end < 0) return null
  const target = s.slice(close + 2, end).trim()
  if (/\s/.test(target)) return null
  return [end + 1, target]
}

type Piece = { text: string } | { code: string } | { img: number }

/**
 * Cut a run of inline Markdown into text, code spans and image references.
 * Images that aren't `image:N` of an image the post has are dropped (warned).
 */
function pieces(s: string, has: (n: number) => boolean, warn: Warn): Piece[] {
  const out: Piece[] = []
  let text = ''
  const flush = () => {
    if (text) out.push({ text })
    text = ''
  }
  for (let i = 0; i < s.length; ) {
    if (s[i] === '\\' && (s[i + 1] === '`' || s[i + 1] === '!')) {
      text += s.slice(i, i + 2)
      i += 2
      continue
    }
    if (s[i] === '`') {
      const end = s.indexOf('`', i + 1)
      if (end > i + 1) {
        flush()
        out.push({ code: s.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }
    const img = matchImage(s, i)
    if (img) {
      const [end, target] = img
      const m = /^image:(\d{1,4})$/.exec(target)
      if (m && has(+m[1])) {
        flush()
        out.push({ img: +m[1] })
      } else warn(`dropped an image ${JSON.stringify(target)} (only image:N of the post's own images)`)
      i = end
      continue
    }
    text += s[i]
    i++
  }
  flush()
  return out
}

/** Trim the ends of a run of inline nodes (the text next to a cut-out image). */
function trimEnds(c: PostInline[]): PostInline[] {
  const out = [...c]
  if (typeof out[0] === 'string') out[0] = out[0].replace(/^\s+/, '')
  const last = out.length - 1
  if (typeof out[last] === 'string') out[last] = (out[last] as string).replace(/\s+$/, '')
  return out.filter((n) => n !== '')
}

function inline(ps: Piece[], warn: Warn): PostInline[] {
  const out: PostInline[] = []
  for (const p of ps) {
    if ('code' in p) out.push({ code: p.code })
    else if ('text' in p) for (const n of parseInline(p.text.replace(/\\!/g, '!').replace(/\\`/g, '`'), warn)) out.push(n)
  }
  return out
}

/** Inline Markdown where no image can go (headings, list items): images are dropped there. */
function inlineOnly(s: string, has: (n: number) => boolean, warn: Warn): PostInline[] {
  const ps = pieces(s, has, warn)
  if (ps.some((p) => 'img' in p)) warn('an image inside a heading or list item is not placed there; it comes after the text')
  return inline(
    ps.filter((p) => !('img' in p)),
    warn,
  )
}

// ---------- blocks -----------------------------------------------------------

const FENCE = /^(```|~~~)/
const HR = /^(?:-\s*){3,}$|^(?:\*\s*){3,}$|^(?:_\s*){3,}$/
const HEADING = /^(#{1,6})\s+(.*?)(?:\s+#+)?$/
const ITEM = /^(?:([-*+])|(\d{1,3})[.)])\s+(.*)$/

interface Ctx {
  has: (n: number) => boolean
  placed: Set<number>
  warn: Warn
}

function parseBlocks(lines: string[], ctx: Ctx): PostBlock[] {
  const out: PostBlock[] = []
  let para: string[] = []
  let list: { t: 'ul' | 'ol'; items: string[] } | null = null

  const endPara = () => {
    if (!para.length) return
    const ps = pieces(para.join(' '), ctx.has, ctx.warn)
    para = []
    // A paragraph with images in it becomes paragraphs and figures, in order.
    let run: Piece[] = []
    const endRun = () => {
      const c = trimEnds(inline(run, ctx.warn))
      if (c.length) out.push({ t: 'p', c })
      run = []
    }
    for (const p of ps) {
      if ('img' in p) {
        endRun()
        if (ctx.placed.has(p.img)) ctx.warn(`image ${p.img} is placed twice; shown at the first place only`)
        else {
          ctx.placed.add(p.img)
          out.push({ t: 'img', n: p.img })
        }
      } else run.push(p)
    }
    endRun()
  }
  const endList = () => {
    if (!list) return
    out.push({ t: list.t, items: list.items.map((s) => inlineOnly(s, ctx.has, ctx.warn)) })
    list = null
  }
  const endAll = () => {
    endPara()
    endList()
  }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const line = raw.trim()
    if (!line) {
      endPara()
      // a blank line between items keeps the list; anything else after it ends it
      continue
    }
    if (FENCE.test(line)) {
      endAll()
      const fence = line.slice(0, 3)
      const body: string[] = []
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence); i++) body.push(lines[i])
      out.push({ t: 'code', text: body.join('\n') })
      continue
    }
    if (line.startsWith('>')) {
      endAll()
      const inner: string[] = []
      for (; i < lines.length && lines[i].trim().startsWith('>'); i++) inner.push(lines[i].trim().replace(/^>\s?/, ''))
      i--
      out.push({ t: 'quote', blocks: parseBlocks(inner, ctx) })
      continue
    }
    if (HR.test(line)) {
      endAll()
      out.push({ t: 'hr' })
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      endAll()
      const level = Math.min(4, h[1].length + 1) as 2 | 3 | 4
      out.push({ t: 'h', level, c: inlineOnly(h[2].trim(), ctx.has, ctx.warn) })
      continue
    }
    const li = ITEM.exec(line)
    if (li) {
      endPara()
      const t = li[1] ? 'ul' : 'ol'
      if (list && list.t !== t) endList()
      if (!list) list = { t, items: [] }
      list.items.push(li[3].trim())
      continue
    }
    if (list && /^\s/.test(raw) && !para.length) {
      // an indented line under a list item continues it
      list.items[list.items.length - 1] += ' ' + line
      continue
    }
    endList()
    para.push(line)
  }
  endAll()
  return out
}

/**
 * Parse a post's Markdown. `images` are the numbers (n) of the post's images.
 * A leading `#` heading that repeats the title is left out (the page shows the
 * title). Never throws.
 */
export function parsePost(markdown: string, images: number[] = [], title = ''): PostTree {
  const warnings: string[] = []
  const warn: Warn = (m) => warnings.push(m)
  const ctx: Ctx = { has: (n) => images.includes(n), placed: new Set(), warn }
  if (typeof markdown !== 'string') return { blocks: [], after: [...images], warnings: ['markdown is not a string'] }
  const blocks = parseBlocks(markdown.replace(/\r\n?/g, '\n').split('\n'), ctx)
  const first = blocks[0]
  if (first?.t === 'h' && first.level === 2 && title && plainText(first.c as RichText).trim().toLowerCase() === title.trim().toLowerCase())
    blocks.shift()
  return { blocks, after: images.filter((n) => !ctx.placed.has(n)), warnings }
}

/** The words of inline nodes, markup gone. */
export const inlineText = (c: PostInline[]): string =>
  c.map((n) => (typeof n === 'object' && 'code' in n ? n.code : plainText([n]))).join('')

/** The post's opening text, at most `max` characters, for a description when there is no summary. */
export function excerpt(tree: PostTree, max = 160): string {
  const words: string[] = []
  for (const b of tree.blocks) {
    if (b.t === 'p') words.push(inlineText(b.c))
    if (words.join(' ').length >= max) break
  }
  const text = words.join(' ').replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  return cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : cut.length).replace(/[\s,.;:]+$/, '') + '…'
}
