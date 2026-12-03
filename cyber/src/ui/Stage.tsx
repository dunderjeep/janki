'use client'
/**
 * The map, drawn from a story's data as it stands after step n. Every element
 * has a fixed place; a step only reveals. The element drawn in step n animates
 * in (box, then arrow, then label). After Part one the whole Part one map
 * shrinks into its case card and the camera pulls back ring by ring.
 */
import { useEffect, useRef } from 'react'
import type { Box, Edge, Ring, Story } from '../data/story'
import { edgeKey } from '../data/deep'

type VB = [number, number, number, number]
const W = 920, H = 625, ASPECT = W / H
const FULL: VB = [0, 0, W, H]

function fit(x: number, y: number, w: number, h: number, pad: number): VB {
  x -= pad; y -= pad; w += 2 * pad; h += 2 * pad
  if (w / h < ASPECT) { const nw = h * ASPECT; x -= (nw - w) / 2; w = nw } else { const nh = w / ASPECT; y -= (nh - h) / 2; h = nh }
  return [x, y, w, h]
}

/** Where the camera is after step n: the whole sheet in Part one, then the largest ring drawn so far. */
export function cameraFor(story: Story, n: number): VB {
  if (n <= story.partOneEnd) return FULL
  const drawn = story.rings.filter((r) => r.s <= n).sort((a, b) => b.w * b.h - a.w * a.h)
  const big = drawn[0]
  if (!big || big.w >= W - 40) return FULL
  return fit(big.x, big.y, big.w, big.h, big.w < 300 ? 26 : 18)
}

export type StageProps = {
  story: Story
  /** Everything drawn up to and including this step. */
  n: number
  /** Draw step n in with animation. */
  animate?: boolean
  /** Outline this step's elements without their words. */
  ghost?: number
  /** Extra classes per box or ring: lenses, selection, statuses. */
  classFor?: (id: string) => string
  edgeClass?: (e: Edge) => string
  onPick?: (id: string) => void
  /** Click an arrow that has details (data/deep.ts); gets its "from>to" key. */
  onPickEdge?: (key: string) => void
  /** Whether an arrow has details to open. */
  edgeHasDetail?: (key: string) => boolean
  /** Shade every box that is yours (step 18). */
  shadeMine?: boolean
  /** Camera override; otherwise it follows the step. */
  camera?: VB
  /** Hide the Part one thumbnail in Part two. */
  noThumb?: boolean
  label: string
  className?: string
}

export function Stage({ story, n, animate, ghost = 0, classFor, edgeClass, onPick, onPickEdge, edgeHasDetail, shadeMine, camera, noThumb, label, className = '' }: StageProps) {
  const svg = useRef<SVGSVGElement>(null)
  const vb = useRef<VB>(FULL)
  const raf = useRef(0)
  const part: 1 | 2 = Math.max(n, ghost) > story.partOneEnd ? 2 : 1
  const target = camera ?? cameraFor(story, Math.max(n, ghost))
  const key = target.map((v) => v.toFixed(1)).join(' ')

  useEffect(() => {
    const el = svg.current
    if (!el) return
    cancelAnimationFrame(raf.current)
    const from = vb.current
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!animate || reduce || from.every((v, i) => Math.abs(v - target[i]) < 0.5)) {
      vb.current = target
      el.setAttribute('viewBox', target.join(' '))
      return
    }
    const t0 = performance.now(), D = 1100
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / D)
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
      vb.current = from.map((v, i) => v + (target[i] - v) * e) as VB
      el.setAttribute('viewBox', vb.current.map((v) => v.toFixed(2)).join(' '))
      if (t < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const shown = (s: number, p: 1 | 2) =>
    p === 1 ? part === 2 ? !noThumb : s <= n || s === ghost : part === 2 && (s <= n || s === ghost)
  const state = (s: number, p: 1 | 2) =>
    ghost && s === ghost && p === part ? ' ghost' : animate && s === n && p === part ? ' new' : ''
  // A new element is remounted so its animation plays again.
  const k = (id: string, s: number, p: 1 | 2) => (animate && s === n && p === part ? `${id}@${n}` : id)

  const pick = (id: string) => (onPick ? () => onPick(id) : undefined)
  const ringEl = (r: Ring) => !shown(r.s, 2) ? null : (
    <g key={k(r.id, r.s, 2)} className={`node ring${state(r.s, 2)} ${classFor?.(r.id) ?? ''}`} data-id={r.id} onClick={pick(r.id)}>
      <rect className="r" x={r.x} y={r.y} width={r.w} height={r.h} rx={r.rx} style={{ ['--len' as string]: 2 * (r.w + r.h) }} />
      <rect className="hit" x={r.x + 4} y={r.y + 4} width={Math.min(r.w - 8, r.label.length * 8.6 + 24)} height={r.sub ? 40 : 28} rx={4} />
      <text className="ringlabel" x={r.x + 14} y={r.y + 22}>{r.label}</text>
      {r.sub && <text className="ringsub" x={r.x + 14} y={r.y + 38}>{r.sub}</text>}
    </g>
  )
  const boxEl = (b: Box) => {
    if (!shown(b.s, b.part)) return null
    const mine = shadeMine && n === story.partOneEnd && b.part === 1 && story.info[b.id]?.own === 'me'
    const cx = b.id === 'onephish' ? 482 : b.x + b.w / 2
    return (
      <g key={k(b.id, b.s, b.part)} className={`node box ${b.cls}${b.label ? '' : ' decor'}${state(b.s, b.part)}${mine ? ' hi' : ''} ${classFor?.(b.id) ?? ''}`}
        data-id={b.id} onClick={b.label ? pick(b.id) : undefined}>
        {b.label && <title>{`${b.label}. ${story.info[b.id]?.role ?? ''}`}</title>}
        <rect className="r" x={b.x} y={b.y} width={b.w} height={b.h} rx={b.cls.includes('people') ? 14 : 3} style={{ ['--len' as string]: 2 * (b.w + b.h) }} />
        {b.label && <text x={cx} y={b.y + 19} textAnchor="middle">{b.label}</text>}
        {b.label && <text className="kind" x={cx} y={b.y + 35} textAnchor="middle">{b.kind}</text>}
      </g>
    )
  }
  const edgeEl = (e: Edge, i: number) => {
    if (!shown(e.s, e.part)) return null
    let head: string | null = null
    let len = 0
    if (!e.textonly) {
      const P = e.pts.trim().split(/\s+/).map((p) => p.split(',').map(Number))
      for (let j = 1; j < P.length; j++) len += Math.hypot(P[j][0] - P[j - 1][0], P[j][1] - P[j - 1][1])
      if (!e.nohead) {
        const [a, b] = [P[P.length - 1], P[P.length - 2]]
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, ux = (a[0] - b[0]) / d, uy = (a[1] - b[1]) / d
        const bx = a[0] - ux * 8, by = a[1] - uy * 8
        head = `M${a[0]},${a[1]} L${bx - uy * 3.6},${by + ux * 3.6} L${bx + uy * 3.6},${by - ux * 3.6} Z`
      }
    }
    const ek = edgeKey(e)
    const pickable = Boolean(onPickEdge && ek && !e.textonly && (edgeHasDetail?.(ek) ?? true))
    return (
      <g key={k(`e${i}`, e.s, e.part)} className={`edge${e.cls ? ` ${e.cls}` : ''}${pickable ? ' pickable' : ''}${state(e.s, e.part)} ${edgeClass?.(e) ?? ''}`}
        onClick={pickable ? () => onPickEdge!(ek!) : undefined}>
        {pickable && <title>{`${e.lab ?? e.verb ?? 'Arrow'}: click for how it happens`}</title>}
        {pickable && <polyline className="hit" points={e.pts} />}
        {!e.textonly && <polyline className="ln" points={e.pts} style={{ ['--len' as string]: len.toFixed(1) }} />}
        {head && <path className="head" d={head} />}
        {e.lab && <text className={e.cls === 'ann' ? 'anno' : 'rel'} x={e.lx} y={e.ly} textAnchor={e.a ?? 'start'}>{e.lab}</text>}
      </g>
    )
  }

  const p2 = story.boxes.filter((b) => b.part === 2), p1 = story.boxes.filter((b) => b.part === 1)
  return (
    <>
      <style>{CSS}</style>
      <svg ref={svg} className={`cy-stage${onPick ? ' clicky' : ''} ${className}`} viewBox={FULL.join(' ')} role="img" aria-label={label}>
        <g>
          {[...story.rings].sort((a, b) => b.w * b.h - a.w * a.h).map(ringEl)}
          {story.edges.map((e, i) => (e.part === 2 ? edgeEl(e, i) : null))}
          {p2.map(boxEl)}
        </g>
        <g className={`p1${part === 2 ? ' thumb' : ''}${animate ? '' : ' still'}`}>
          {story.edges.map((e, i) => (e.part === 1 ? edgeEl(e, i) : null))}
          {p1.map(boxEl)}
        </g>
      </svg>
    </>
  )
}

/* Colours come from janki's theme variables, so the map follows Classic, Cassette and Terminal. */
const c = (name: string, rgb: string, a = '') => `rgb(var(--c-${name}, ${rgb})${a ? ` / ${a}` : ''})`
const CSS = `
.cy-stage{--ink:${c('gray-900', '17 24 39')};--soft:${c('gray-500', '107 114 128')};--surface:${c('white', '255 255 255')};
 --accent:${c('sky-700', '3 105 161')};--tint:${c('sky-600', '2 132 199', '.11')};--threat:${c('rose-700', '190 18 60')};--threat-tint:${c('rose-600', '225 29 72', '.08')};
 --sig:${c('sky-600', '2 132 199')};--dec:${c('violet-600', '124 58 237')};--act:${c('rose-600', '225 29 72')};--floor:${c('emerald-700', '4 120 87')};
 --ok:${c('emerald-600', '5 150 105')};--warn:${c('amber-500', '245 158 11')};--fail:${c('rose-600', '225 29 72')};
 display:block;width:100%;height:auto;min-width:600px}
.cy-stage text{font-family:var(--theme-mono,ui-monospace,Menlo,monospace);font-size:12px;fill:var(--ink)}
.cy-stage .kind{font-size:8px;fill:var(--soft);letter-spacing:.15em}
.cy-stage .threat .kind{fill:var(--threat)}
.cy-stage .rel{font-size:10px;fill:var(--soft)}
.cy-stage .anno{font-size:10px;fill:var(--accent)}
.cy-stage .ringlabel{font-family:var(--theme-sans,ui-sans-serif,system-ui);font-size:14px;font-weight:600}
.cy-stage .ringsub{font-size:10px;fill:var(--accent);font-style:italic}
.cy-stage rect.r{fill:var(--surface);stroke:var(--soft);stroke-width:1.4}
.cy-stage .threat rect.r{stroke:var(--threat);stroke-width:2;fill:var(--threat-tint)}
.cy-stage .sensor rect.r{stroke-dasharray:6 4}
.cy-stage .ai rect.r{stroke-dasharray:2 3;stroke-width:1.6}
.cy-stage .build rect.r,.cy-stage .back rect.r{stroke-width:1}
.cy-stage .people rect.r{stroke-width:2}
.cy-stage .you rect.r{fill:var(--tint);stroke:var(--accent);stroke-width:1.8}
.cy-stage .law rect.r{stroke-width:1.8}
.cy-stage .std rect.r{stroke-width:1.2;stroke-dasharray:1 3}
.cy-stage .ring rect.r{fill:none;stroke:var(--soft);stroke-width:1.2}
.cy-stage .ring rect.hit{fill:transparent;stroke:none}
.cy-stage .ln{fill:none;stroke:var(--soft);stroke-width:1.4}
.cy-stage .edge .hit{fill:none;stroke:transparent;stroke-width:14;pointer-events:stroke}
.cy-stage .edge.pickable{cursor:pointer}
.cy-stage .edge.pickable:hover .ln{stroke:var(--accent);stroke-width:2.6}
.cy-stage .edge.pickable:hover .head{fill:var(--accent)}
.cy-stage .edge.pickable:hover text{fill:var(--accent)}
.cy-stage .head{fill:var(--soft)}
.cy-stage .ann .ln{stroke:var(--accent);stroke-dasharray:4 3}
.cy-stage .resp .ln{stroke:var(--threat)}
.cy-stage .resp .head{fill:var(--threat)}
.cy-stage .p1{transform-box:view-box;transform-origin:0 0;transition:transform 1.1s cubic-bezier(.6,0,.2,1),opacity 1.1s}
.cy-stage .p1.still{transition:none}
.cy-stage .p1.thumb{transform:translate(369px,212px) scale(.064);opacity:.55;pointer-events:none}
.cy-stage .p1.thumb text{display:none}
.cy-stage.clicky .node:not(.decor){cursor:pointer}
.cy-stage.clicky .node:not(.decor):hover rect.r{stroke:var(--accent)}
.cy-stage .new rect.r,.cy-stage .hi rect.r{stroke:var(--accent);stroke-width:2.4;fill:var(--tint)}
.cy-stage .new .ln,.cy-stage .hi .ln{stroke:var(--accent);stroke-width:2.2}
.cy-stage .new .head,.cy-stage .hi .head{fill:var(--accent)}
.cy-stage .new.ring rect.r,.cy-stage .hi.ring rect.r{fill:none}
.cy-stage .new rect.r{animation:cyDraw .7s ease-out both,cyFill .35s .45s both}
.cy-stage .new.ring rect.r{animation:cyDraw .9s ease-out both}
.cy-stage .new text{animation:cyFade .3s .5s both}
.cy-stage .new.edge .ln{animation:cyDraw .55s .55s ease-in-out both}
.cy-stage .new.edge .head,.cy-stage .new.edge text{animation:cyFade .25s 1.05s both}
@keyframes cyDraw{from{stroke-dasharray:var(--len) var(--len);stroke-dashoffset:var(--len)}99%{stroke-dasharray:var(--len) var(--len);stroke-dashoffset:0}}
@keyframes cyFill{from{fill-opacity:0}}
@keyframes cyFade{from{opacity:0}}
@keyframes cyPulse{50%{stroke-width:4}}
.cy-stage .ghost rect.r{stroke:var(--accent);stroke-dasharray:4 4;fill:none;stroke-width:1.6;animation:cyPulse 1.6s ease-in-out infinite}
.cy-stage .ghost text{visibility:hidden}
.cy-stage .ghost .ln{stroke:var(--accent);stroke-dasharray:3 5}
.cy-stage .ghost .head{fill:var(--accent);opacity:.5}
.cy-stage .dim{opacity:.18}
.cy-stage .sel rect.r{stroke:var(--accent);stroke-width:3.4}
.cy-stage .fs-sig rect.r{stroke:var(--sig);stroke-width:2.4}
.cy-stage .fs-dec rect.r{stroke:var(--dec);stroke-width:2.4}
.cy-stage .fs-act rect.r{stroke:var(--act);stroke-width:2.4}
.cy-stage .fs-floor rect.r{stroke:var(--floor);stroke-width:2.4}
.cy-stage .fs-act .ln{stroke:var(--act);stroke-width:2.4}
.cy-stage .st-ok rect.r{stroke:var(--ok);stroke-width:2.6}
.cy-stage .st-warn rect.r{stroke:var(--warn);stroke-width:2.6}
.cy-stage .st-fail rect.r{stroke:var(--fail);stroke-width:2.8}
@media (prefers-reduced-motion:reduce){.cy-stage *{animation:none!important;transition:none!important}}
`
