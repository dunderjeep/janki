'use client'
/**
 * The long version of a box or an arrow on the map, in a modal: how it happens
 * in practice, facts, real tools and what goes wrong (data/deep.ts). From a box
 * you can open its arrows, and from an arrow its two ends.
 */
import { useEffect, useRef } from 'react'
import { DEEP_BOX, DEEP_EDGE, edgeKey, type Deep } from '../data/deep'
import { ONE_PHISH as S, labelOf, partOf } from '../data/story'
import { Linked } from './terms'

export type DetailTarget = { kind: 'box'; id: string } | { kind: 'edge'; key: string }

const sectionTitle = 'mb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500'

export function Detail({ target, onOpen, onClose }: { target: DetailTarget | null; onOpen: (t: DetailTarget) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const key = target ? (target.kind === 'box' ? `b:${target.id}` : `e:${target.key}`) : ''

  useEffect(() => {
    if (!target) return
    const before = document.activeElement as HTMLElement | null
    box.current?.focus()
    box.current?.scrollTo({ top: 0 })
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('keydown', esc); before?.focus?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!target) return null
  const isBox = target.kind === 'box'
  const deep: Deep | undefined = isBox ? DEEP_BOX[target.id] : DEEP_EDGE[target.key]
  const edge = !isBox ? S.edges.find((e) => edgeKey(e) === target.key) : undefined
  const title = isBox ? labelOf(S, target.id) : edge ? `${labelOf(S, edge.from!)} → ${labelOf(S, edge.to!)}` : 'Arrow'
  const verb = edge ? edge.lab ?? edge.verb : null
  const role = isBox ? S.info[target.id]?.role : null
  const kind = isBox ? S.boxes.find((b) => b.id === target.id)?.kind || (S.rings.some((r) => r.id === target.id) ? 'RING' : '') : 'ARROW'
  const arrows = isBox ? S.edges.filter((e) => edgeKey(e) && (e.from === target.id || e.to === target.id)) : []
  const chip = 'rounded-full border border-gray-300 bg-white px-2 py-0.5 text-xs text-gray-800 hover:border-sky-600 hover:text-sky-800'

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-3 py-6 sm:py-10" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="cy-detail-title"
        className="w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl outline-none sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[10px] tracking-[.15em] text-gray-500">
              {kind}{isBox ? ` · ${partOf(S, target.id) === 1 ? 'One attack' : 'Zoomed out'}` : ''}
            </div>
            <h2 id="cy-detail-title" className="text-xl font-semibold text-gray-900 break-words">{title}</h2>
            {verb && <p className="mt-0.5 font-mono text-sm italic text-sky-800">“{verb}”</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 rounded px-2 text-2xl leading-none text-gray-400 hover:text-gray-800">×</button>
        </div>

        {edge && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
            From <button type="button" className={chip} onClick={() => onOpen({ kind: 'box', id: edge.from! })}>{labelOf(S, edge.from!)}</button>
            to <button type="button" className={chip} onClick={() => onOpen({ kind: 'box', id: edge.to! })}>{labelOf(S, edge.to!)}</button>
          </div>
        )}

        {deep ? (
          <div className="mt-4 space-y-4 text-sm leading-relaxed text-gray-800">
            <p className="text-base text-gray-900"><Linked text={deep.gist} /></p>
            {role && role !== deep.gist && <p className="text-gray-600"><span className="font-medium text-gray-700">In the story: </span><Linked text={role} /></p>}
            <div>
              <div className={sectionTitle}>How it happens in practice</div>
              <ol className="space-y-1.5">
                {deep.how.map((h, i) => {
                  const numbered = /^\d+\.\s/.test(h)
                  return (
                    <li key={i} className="flex gap-2">
                      <span className="mt-0.5 w-5 shrink-0 text-right font-mono text-xs text-sky-700">{numbered ? h.match(/^(\d+)\./)![1] : i + 1}</span>
                      <span><Linked text={numbered ? h.replace(/^\d+\.\s/, '') : h} /></span>
                    </li>
                  )
                })}
              </ol>
            </div>
            {deep.facts && deep.facts.length > 0 && (
              <div>
                <div className={sectionTitle}>Facts and specifics</div>
                <ul className="list-disc space-y-1 pl-5 marker:text-gray-400">{deep.facts.map((f, i) => <li key={i}><Linked text={f} /></li>)}</ul>
              </div>
            )}
            {deep.tools && (
              <div>
                <div className={sectionTitle}>Real tools that do this</div>
                <p className="text-gray-700">{deep.tools}</p>
              </div>
            )}
            {deep.watch && deep.watch.length > 0 && (
              <div className="rounded-lg bg-amber-50 p-3">
                <div className={`${sectionTitle} text-amber-800`}>Watch out</div>
                <ul className="list-disc space-y-1 pl-5 text-amber-950 marker:text-amber-500">{deep.watch.map((w, i) => <li key={i}><Linked text={w} /></li>)}</ul>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-4 text-sm text-gray-600">{role ? <Linked text={role} /> : 'No details for this one yet.'}</p>
        )}

        {arrows.length > 0 && (
          <div className="mt-5 border-t border-gray-100 pt-3">
            <div className={sectionTitle}>Its arrows · open one for how it happens</div>
            <ul className="space-y-1">
              {arrows.map((e) => {
                const out = e.from === (target as { id: string }).id
                const other = out ? e.to! : e.from!
                return (
                  <li key={edgeKey(e)!}>
                    <button type="button" onClick={() => onOpen({ kind: 'edge', key: edgeKey(e)! })}
                      className="flex w-full flex-wrap items-baseline gap-1.5 rounded px-1.5 py-1 text-left text-sm hover:bg-sky-50">
                      <span className="font-mono text-sky-700">{out ? '→' : '←'}</span>
                      <span className="font-medium text-gray-900">{labelOf(S, other)}</span>
                      <span className="italic text-gray-500">{e.lab ?? e.verb}</span>
                      <span className="ml-auto text-xs text-sky-700">details ›</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}
