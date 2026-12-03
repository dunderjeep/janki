/**
 * Making a document readable in the page: HTML and Markdown cleaned of
 * everything but the words and their structure, plain text set as paragraphs,
 * and the words being searched for marked. Browser only (DOMPurify needs a DOM).
 */
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import type { Kind } from '../lib/store'

const ALLOWED_TAGS = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'cite', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 's', 'small', 'span', 'strong', 'sub',
  'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
]

/** Moves an element's children into a new element of another tag, in its place. */
function retag(el: Element, tag: string) {
  const to = el.ownerDocument.createElement(tag)
  while (el.firstChild) to.appendChild(el.firstChild)
  el.replaceWith(to)
}

export const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The words of a search, as one pattern matching any of them: "quoted phrases"
 * stay whole, -excluded words and the search syntax's "or" are left out.
 */
export function findPattern(q: string): RegExp | null {
  const parts: string[] = []
  for (const m of q.matchAll(/"([^"]+)"|(\S+)/g)) {
    const w = (m[1] ?? m[2]).trim()
    if (!w || w.startsWith('-') || /^or$/i.test(w)) continue
    parts.push(w)
  }
  if (!parts.length) return null
  parts.sort((a, b) => b.length - a.length)
  return new RegExp(parts.map(escRe).join('|'), 'gi')
}

/** Wraps each match of `re` in the text under `root` in <mark data-hit="n">. Returns how many. */
function markHits(root: HTMLElement, re: RegExp): number {
  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  let n = 0
  for (const t of nodes) {
    const s = t.data
    re.lastIndex = 0
    if (!re.test(s)) continue
    re.lastIndex = 0
    const frag = doc.createDocumentFragment()
    let last = 0
    for (let m = re.exec(s); m && m[0]; m = re.exec(s)) {
      frag.append(s.slice(last, m.index))
      const mark = doc.createElement('mark')
      mark.dataset.hit = String(n++)
      mark.textContent = m[0]
      frag.append(mark)
      last = m.index + m[0].length
    }
    frag.append(s.slice(last))
    t.replaceWith(frag)
  }
  return n
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const LINK = /(https?:\/\/[^\s<>"')\]]+)/g

/** Plain text as paragraphs (a blank line between them), links clickable. */
function textHtml(text: string): string {
  return text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${esc(p).replace(LINK, '<a href="$1">$1</a>').replace(/\n/g, '<br>')}</p>`)
    .join('\n')
}

export type Shown = { html: string; held: number; hits: number }

/**
 * A document as safe, plain HTML: no scripts, styles, forms or frames; tables
 * used for layout (as emails do) flattened to blocks, while tables of data
 * stay; tracking pixels gone; remote images only when `images`; and matches of
 * `find` marked. Returns the HTML, how many images were held back, and how
 * many matches there are.
 */
export function readable(kind: Exclude<Kind, 'pdf'>, source: string, images: boolean, find: RegExp | null, title = ''): Shown {
  const html = kind === 'text' ? textHtml(source) : kind === 'markdown' ? (marked.parse(source, { async: false }) as string) : source
  const body = DOMPurify.sanitize(html, {
    ALLOWED_TAGS, ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'width', 'height', 'open'],
    RETURN_DOM: true,
  }) as HTMLElement
  // Layout tables have no header cells of their own. Innermost first, so an outer table still sees its own rows.
  for (const t of ([...body.querySelectorAll('table')] as HTMLTableElement[]).reverse()) {
    const rows = [...t.rows]
    if (rows.some((r) => [...r.cells].some((c) => c.tagName === 'TH'))) continue
    for (const r of rows) {
      for (const c of [...r.cells]) retag(c, 'div')
      retag(r, 'div')
    }
    for (const s of [...t.children]) if (/^(TBODY|THEAD|TFOOT)$/.test(s.tagName)) retag(s, 'div')
    t.querySelector(':scope > caption')?.remove()
    retag(t, 'div')
  }
  let held = 0
  for (const img of [...body.querySelectorAll('img')]) {
    const w = Number(img.getAttribute('width'))
    const h = Number(img.getAttribute('height'))
    const src = img.getAttribute('src') ?? ''
    if ((w && w <= 3) || (h && h <= 3) || !src || src.startsWith('cid:')) { img.remove(); continue }
    if (!images && !src.startsWith('data:')) { held++; img.remove(); continue }
    img.removeAttribute('width')
    img.removeAttribute('height')
    img.setAttribute('loading', 'lazy')
    img.setAttribute('referrerpolicy', 'no-referrer')
  }
  for (const a of body.querySelectorAll('a')) {
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer')
  }
  for (const el of body.querySelectorAll('td, th')) el.removeAttribute('width')
  // A first heading that only repeats the title, which the reader already shows.
  const norm = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  const lead = body.querySelector('h1, h2')
  if (lead && norm(lead.textContent) === norm(title) && norm(body.textContent).startsWith(norm(title))) lead.remove()
  // Marks from the document itself are not search hits.
  for (const m of [...body.querySelectorAll('mark')]) retag(m, 'span')
  const hits = find ? markHits(body, find) : 0
  return { html: body.innerHTML, held, hits }
}

/** The reader's type: measured lines, generous leading, quiet headings. Scoped to .rd-prose. */
export const PROSE_CSS = `
.rd-prose { line-height: 1.65; overflow-wrap: break-word; }
.rd-prose > :first-child { margin-top: 0; }
.rd-prose p, .rd-prose ul, .rd-prose ol, .rd-prose blockquote, .rd-prose pre, .rd-prose table, .rd-prose figure, .rd-prose dl { margin: 0 0 1em; }
.rd-prose div:empty { display: none; }
.rd-prose h1, .rd-prose h2, .rd-prose h3, .rd-prose h4, .rd-prose h5, .rd-prose h6 { line-height: 1.25; margin: 1.6em 0 0.5em; font-weight: 650; scroll-margin-top: 1rem; }
.rd-prose h1 { font-size: 1.6em; } .rd-prose h2 { font-size: 1.35em; } .rd-prose h3 { font-size: 1.15em; } .rd-prose h4, .rd-prose h5, .rd-prose h6 { font-size: 1em; }
.rd-prose a { color: var(--rd-link); text-decoration: underline; text-underline-offset: 2px; }
.rd-prose ul { list-style: disc; padding-left: 1.4em; } .rd-prose ol { list-style: decimal; padding-left: 1.6em; }
.rd-prose li { margin: 0.25em 0; }
.rd-prose blockquote { border-left: 3px solid var(--rd-rule); padding-left: 1em; color: var(--rd-muted); }
.rd-prose pre { overflow-x: auto; padding: 0.8em 1em; border-radius: 6px; background: var(--rd-rule); font-size: 0.82em; line-height: 1.5; }
.rd-prose code { font-family: var(--font-geist-mono), ui-monospace, monospace; font-size: 0.88em; }
.rd-prose img { max-width: 100%; height: auto; border-radius: 4px; margin: 0.5em auto; display: block; }
.rd-prose hr { border: 0; border-top: 1px solid var(--rd-rule); margin: 2em 0; }
.rd-prose table { border-collapse: collapse; font-size: 0.9em; display: block; overflow-x: auto; }
.rd-prose th, .rd-prose td { border: 1px solid var(--rd-rule); padding: 0.3em 0.6em; text-align: left; vertical-align: top; }
.rd-prose figcaption, .rd-prose small { color: var(--rd-muted); font-size: 0.85em; }
.rd-prose mark[data-hit] { background: var(--rd-hit); color: inherit; border-radius: 2px; padding: 0 1px; }
.rd-prose mark[data-hit].rd-current { background: var(--rd-hit-current); outline: 2px solid var(--rd-hit-current); }
`
