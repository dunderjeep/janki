/**
 * Turning a drawing into published art (see ART-MANIFEST.md): pure functions,
 * no database, so the check script can test them directly.
 *
 *   cleanArtSvg   the editor's SVG export, made safe to inline on any website
 *                 (no script, no handlers, no outside references, no embedded
 *                 scene), with its ink colour detected and, for a one-colour
 *                 drawing, turned into currentColor.
 *   lineSvg       the centre lines of the freehand strokes, for a draw-on
 *                 animation: one <path pathLength="1"> per stroke.
 *   renderPng     a 2x PNG of the SVG (sharp, as Porcupin pins are made).
 */
import { XMLBuilder, XMLParser } from 'fast-xml-parser'
import sharp from 'sharp'

export class ArtError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
}

export const MAX_ART_SVG_BYTES = 15 * 1024 * 1024
/** A PNG side never exceeds this, whatever the drawing's size. */
const MAX_PNG_SIDE = 4096

// ── Parsing ────────────────────────────────────────────────────────────────

type Attrs = Record<string, string>
/** fast-xml-parser's preserveOrder shape: { tag: children, ':@': attrs } or { '#text': … }. */
type XNode = { [tag: string]: XNode[] | string | Attrs | undefined; ':@'?: Attrs }

const PREFIX = '@_'
const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: PREFIX,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  commentPropName: '#comment',
  cdataPropName: '#cdata',
  processEntities: true,
  htmlEntities: false,
})
const builder = new XMLBuilder({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: PREFIX,
  commentPropName: '#comment',
  cdataPropName: '#cdata',
  suppressEmptyNode: true,
  processEntities: true,
})

const tagOf = (n: XNode): string => Object.keys(n).find((k) => k !== ':@')!
const childrenOf = (n: XNode): XNode[] => {
  const c = n[tagOf(n)]
  return Array.isArray(c) ? c : []
}

/** What Excalidraw's SVG export uses, and nothing that can run or fetch. */
const ALLOWED = new Set([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan',
  'defs', 'clipPath', 'mask', 'symbol', 'use', 'image', 'style', 'title', 'desc',
  'linearGradient', 'radialGradient', 'stop', 'pattern',
])
/** Wrappers whose children are kept but which are themselves dropped (element links). */
const UNWRAP = new Set(['a'])
const SAFE_DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i
const COLOR_ATTRS = ['fill', 'stroke', 'stop-color', 'color', 'flood-color']

function safeCss(css: string): boolean {
  if (/@import|expression\s*\(|javascript:|behavior\s*:|-moz-binding|<\/?\s*[a-z]/i.test(css)) return false
  // Only inline data (fonts) or local fragments may be referenced.
  const urls = css.match(/url\(\s*['"]?\s*[^'")\s]*/gi) ?? []
  return urls.every((u) => /url\(\s*['"]?\s*(data:|#)/i.test(u))
}

function cleanAttrs(tag: string, attrs: Attrs | undefined): Attrs {
  const out: Attrs = {}
  for (const [k, raw] of Object.entries(attrs ?? {})) {
    const name = k.slice(PREFIX.length)
    const v = String(raw)
    const lower = name.toLowerCase()
    if (lower.startsWith('on')) continue
    if (/javascript:|vbscript:/i.test(v.replace(/[\s\u0000-\u001f]/g, ''))) continue
    if (lower === 'href' || lower === 'xlink:href') {
      if (v.startsWith('#') || (tag === 'image' && SAFE_DATA_IMAGE.test(v))) out[k] = v
      continue
    }
    if (lower === 'style' && !safeCss(v)) continue
    if (/url\(/i.test(v) && !/^\s*url\(\s*['"]?#[^)]*\)\s*$/.test(v) && lower !== 'style') continue
    if (tag === 'svg' && (lower === 'filter' || lower === 'style')) continue // the dark-mode filter
    out[k] = v
  }
  return out
}

function cleanTree(nodes: XNode[], dropped: string[]): XNode[] {
  const out: XNode[] = []
  for (const n of nodes) {
    if ('#text' in n) {
      out.push(n)
      continue
    }
    if ('#comment' in n) continue
    if ('#cdata' in n) {
      out.push(n)
      continue
    }
    const tag = tagOf(n)
    if (tag.startsWith('?') || tag.startsWith('!')) continue
    if (UNWRAP.has(tag)) {
      out.push(...cleanTree(childrenOf(n), dropped))
      continue
    }
    if (!ALLOWED.has(tag)) {
      dropped.push(tag)
      continue
    }
    const kids = cleanTree(childrenOf(n), dropped)
    if (tag === 'style') {
      const css = kids.map((k) => String(k['#text'] ?? (Array.isArray(k['#cdata']) ? (k['#cdata'] as XNode[]).map((c) => c['#text']).join('') : ''))).join('')
      if (!safeCss(css)) {
        dropped.push('style')
        continue
      }
    }
    const node: XNode = { [tag]: kids }
    const attrs = cleanAttrs(tag, n[':@'])
    if (Object.keys(attrs).length) node[':@'] = attrs
    out.push(node)
  }
  return out
}

function normColor(v: string): string | null {
  const c = v.trim().toLowerCase()
  if (!c || c === 'none' || c === 'transparent' || c === 'currentcolor' || c === 'inherit' || c.startsWith('url(')) return null
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(c)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
  return c
}

/** Visits every drawn element (not clip paths, masks or other defs). */
function walkDrawn(nodes: XNode[], visit: (tag: string, n: XNode) => void, inDefs = false) {
  for (const n of nodes) {
    if ('#text' in n || '#cdata' in n) continue
    const tag = tagOf(n)
    const defs = inDefs || tag === 'defs' || tag === 'clipPath' || tag === 'mask' || tag === 'style'
    if (!defs) visit(tag, n)
    walkDrawn(childrenOf(n), visit, defs)
  }
}

function styleColors(style: string): string[] {
  const out: string[] = []
  for (const m of style.matchAll(/(?:^|;)\s*(fill|stroke|stop-color|color)\s*:\s*([^;]+)/gi)) out.push(m[2])
  return out
}

export interface CleanArt {
  /** The SVG as published: mono ink is currentColor. */
  svg: string
  /** The same with its real colours, for the PNG. */
  colored: string
  ink: 'mono' | 'color'
  /** The ink colour when mono. */
  inkColor: string | null
  width: number
  height: number
  /** Elements that were removed as unsafe (for the record; not an error). */
  dropped: string[]
}

export function cleanArtSvg(input: unknown): CleanArt {
  if (typeof input !== 'string' || !input.trimStart().startsWith('<svg')) throw new ArtError('Not an SVG')
  if (Buffer.byteLength(input) > MAX_ART_SVG_BYTES) throw new ArtError('This drawing is too big to publish (over 15 MB)', 413)
  if (/<!DOCTYPE|<!ENTITY/i.test(input)) throw new ArtError('Not an SVG')
  let tree: XNode[]
  try {
    tree = parser.parse(input) as XNode[]
  } catch {
    throw new ArtError('Not an SVG')
  }
  const roots = tree.filter((n) => !('#text' in n) && !('#comment' in n))
  if (roots.length !== 1 || tagOf(roots[0]) !== 'svg') throw new ArtError('Not an SVG')
  const dropped: string[] = []
  const [root] = cleanTree(roots, dropped)
  const attrs = root[':@'] ?? {}
  const vb = (attrs[`${PREFIX}viewBox`] ?? '').trim().split(/[\s,]+/).map(Number)
  const width = Math.round(Number.parseFloat(attrs[`${PREFIX}width`] ?? '') || vb[2] || 0)
  const height = Math.round(Number.parseFloat(attrs[`${PREFIX}height`] ?? '') || vb[3] || 0)
  if (!(width > 0 && height > 0) || width > 20000 || height > 20000) throw new ArtError('The drawing has no size')
  if (!attrs[`${PREFIX}viewBox`]) attrs[`${PREFIX}viewBox`] = `0 0 ${width} ${height}`
  attrs[`${PREFIX}xmlns`] = 'http://www.w3.org/2000/svg'
  root[':@'] = attrs

  // Ink: every colour a drawn element is painted with, and whether there is a picture.
  const colors = new Set<string>()
  let drawn = 0
  let pictures = 0
  walkDrawn([root], (tag, n) => {
    if (tag === 'image') pictures++
    if (['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'use', 'image'].includes(tag)) drawn++
    const a = n[':@'] ?? {}
    for (const k of COLOR_ATTRS) {
      const c = a[`${PREFIX}${k}`] && normColor(a[`${PREFIX}${k}`])
      if (c) colors.add(c)
    }
    if (a[`${PREFIX}style`]) for (const s of styleColors(a[`${PREFIX}style`])) {
      const c = normColor(s)
      if (c) colors.add(c)
    }
  })
  if (drawn === 0) throw new ArtError('There is nothing drawn to publish')
  const colored = builder.build([root]) as string
  const mono = pictures === 0 && colors.size <= 1
  const inkColor = mono ? ([...colors][0] ?? null) : null
  if (mono && inkColor) {
    walkDrawn([root], (_tag, n) => {
      const a = n[':@']
      if (!a) return
      for (const k of COLOR_ATTRS) {
        const key = `${PREFIX}${k}`
        if (a[key] && normColor(a[key]) === inkColor) a[key] = 'currentColor'
      }
      if (a[`${PREFIX}style`]) {
        a[`${PREFIX}style`] = a[`${PREFIX}style`].replace(
          /((?:^|;)\s*(?:fill|stroke|stop-color|color)\s*:\s*)([^;]+)/gi,
          (m, pre: string, val: string) => (normColor(val) === inkColor ? `${pre}currentColor` : m),
        )
      }
    })
  }
  return { svg: mono ? (builder.build([root]) as string) : colored, colored, ink: mono ? 'mono' : 'color', inkColor, width, height, dropped }
}

// ── Centre lines ───────────────────────────────────────────────────────────

interface FreedrawLike {
  type?: string
  isDeleted?: boolean
  x?: number
  y?: number
  angle?: number
  strokeWidth?: number
  points?: unknown
}

const r2 = (n: number) => Math.round(n * 100) / 100
const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/**
 * The freehand strokes of `elements` as centre lines, in the coordinates of an
 * export whose top-left is `origin` (scene units) and whose size is
 * width × height. Strokes wholly outside `clip` (the frame) are left out.
 * Null when there are no freehand strokes.
 */
export function lineSvg(
  elements: unknown,
  origin: { x: number; y: number },
  width: number,
  height: number,
  clip?: { x: number; y: number; width: number; height: number } | null,
): string | null {
  if (!Array.isArray(elements)) return null
  const paths: string[] = []
  for (const e of elements as FreedrawLike[]) {
    if (!e || e.type !== 'freedraw' || e.isDeleted || !fin(e.x) || !fin(e.y) || !Array.isArray(e.points)) continue
    const pts = (e.points as unknown[]).filter((p): p is [number, number] => Array.isArray(p) && fin(p[0]) && fin(p[1]))
    if (pts.length < 2) continue
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const [px, py] of pts) {
      minX = Math.min(minX, px); maxX = Math.max(maxX, px)
      minY = Math.min(minY, py); maxY = Math.max(maxY, py)
    }
    if (clip && (e.x + maxX < clip.x || e.x + minX > clip.x + clip.width || e.y + maxY < clip.y || e.y + minY > clip.y + clip.height)) continue
    let d = `M${r2(pts[0][0])} ${r2(pts[0][1])}`
    if (pts.length === 2) d += `L${r2(pts[1][0])} ${r2(pts[1][1])}`
    else {
      for (let i = 1; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i]
        const [bx, by] = pts[i + 1]
        d += `Q${r2(ax)} ${r2(ay)} ${r2((ax + bx) / 2)} ${r2((ay + by) / 2)}`
      }
      const last = pts[pts.length - 1]
      d += `L${r2(last[0])} ${r2(last[1])}`
    }
    const deg = fin(e.angle) ? (e.angle * 180) / Math.PI : 0
    const tx = r2(e.x - origin.x)
    const ty = r2(e.y - origin.y)
    const transform = deg ? `translate(${tx} ${ty}) rotate(${r2(deg)} ${r2((minX + maxX) / 2)} ${r2((minY + maxY) / 2)})` : `translate(${tx} ${ty})`
    const sw = r2(Math.max(0.75, (fin(e.strokeWidth) ? e.strokeWidth : 1) * 2.5))
    paths.push(`<path d="${d}" transform="${transform}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/>`)
  }
  if (!paths.length) return null
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" fill="none">${paths.join('')}</svg>`
}

// ── PNG ────────────────────────────────────────────────────────────────────

/** A 2x PNG, transparent like the SVG (no background is assumed either way). */
export async function renderPng(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: 144, limitInputPixels: 268_402_689 })
    .resize({ width: MAX_PNG_SIDE, height: MAX_PNG_SIDE, fit: 'inside', withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toBuffer()
}

// ── Aspect ─────────────────────────────────────────────────────────────────

export const ASPECT_RE = /^([1-9]\d{0,2}):([1-9]\d{0,2})$/

/** "W:H" in small integers closest to width × height (denominators up to 32). */
export function aspectOf(width: number, height: number): string {
  const target = width / height
  let best = { w: 1, h: 1, err: Infinity }
  for (let h = 1; h <= 32; h++) {
    const w = Math.max(1, Math.round(target * h))
    const err = Math.abs(w / h - target) / target
    if (err < best.err - 1e-9) best = { w, h, err }
    if (err < 0.005) break
  }
  return `${best.w}:${best.h}`
}
