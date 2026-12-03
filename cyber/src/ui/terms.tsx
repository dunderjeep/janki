'use client'
/** Acronyms you can hover (or tap) anywhere in Cyber's text to see what they stand for. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ALIAS_TO_TERM, TERM_BY, termPattern } from '../data/terms'

export function Term({ k, children }: { k: string; children: ReactNode }) {
  const t = TERM_BY[k]
  const ref = useRef<HTMLButtonElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number; up: boolean } | null>(null)
  const [pinned, setPinned] = useState(false)

  const place = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const up = r.bottom + 150 > window.innerHeight
    setPos({ x: Math.max(8, Math.min(window.innerWidth - 300, r.left + r.width / 2 - 145)), y: up ? r.top - 8 : r.bottom + 8, up })
  }
  useEffect(() => {
    if (!pinned) return
    const close = (e: Event) => { if (!ref.current?.parentElement?.contains(e.target as Node)) { setPinned(false); setPos(null) } }
    document.addEventListener('pointerdown', close)
    window.addEventListener('scroll', close, true)
    return () => { document.removeEventListener('pointerdown', close); window.removeEventListener('scroll', close, true) }
  }, [pinned])

  if (!t) return <>{children}</>
  return (
    <span className="relative">
      <button ref={ref} type="button"
        className="cursor-help border-b border-dotted border-sky-600 text-inherit hover:text-sky-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        onMouseEnter={place} onMouseLeave={() => { if (!pinned) setPos(null) }}
        onFocus={place} onBlur={() => { if (!pinned) setPos(null) }}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); place(); setPinned((p) => !p) }}
        aria-describedby={pos ? `term-${k}` : undefined}>
        {children}
      </button>
      {pos && (
        <span id={`term-${k}`} role="tooltip"
          className="fixed z-50 block w-[290px] rounded-lg border border-sky-600 bg-white p-2.5 text-left text-xs font-normal normal-case not-italic leading-snug tracking-normal text-gray-700 shadow-lg"
          style={{ left: pos.x, top: pos.y, transform: pos.up ? 'translateY(-100%)' : undefined }}>
          <span className="block font-mono text-[11px] font-semibold text-sky-700">{t.k}</span>
          <span className="mb-1 block font-semibold text-gray-900">{t.x}</span>
          <span className="block text-gray-600">{t.m}</span>
        </span>
      )}
    </span>
  )
}

/** Text with every known acronym turned into a hover link. */
export function Linked({ text }: { text: string }) {
  const out: ReactNode[] = []
  const re = termPattern()
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text))) {
    const start = m.index + m[1].length
    if (start > last) out.push(text.slice(last, start))
    out.push(<Term key={i++} k={ALIAS_TO_TERM[m[2]]}>{m[2]}</Term>)
    last = start + m[2].length
  }
  if (last < text.length) out.push(text.slice(last))
  return <>{out}</>
}
