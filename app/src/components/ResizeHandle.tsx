'use client'

/**
 * Side panels you can widen or narrow by dragging their inner edge. The width
 * is kept in this browser; double-click the edge to put it back. Arrow keys
 * work on the edge too (it is a focusable separator).
 *
 *   const [w, setW, reset] = usePanelWidth('next:do:left', 250, 180, 520)
 *   <aside className="relative" style={{ width: w }}>
 *     …
 *     <ResizeHandle side="left" width={w} onWidth={setW} onReset={reset} min={180} max={520} />
 *   </aside>
 *
 * "side" is the side of the page the panel is on, so a left panel's handle sits
 * on its right edge (in the gap beside it) and dragging right widens it.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

export function usePanelWidth(key: string, initial: number, min: number, max: number) {
  const [width, set] = useState(initial)
  const storage = `janki:panel-width:${key}`
  // Read after mounting, so the server's HTML and the first render agree.
  useEffect(() => {
    try {
      const n = Number(localStorage.getItem(storage))
      if (n >= min && n <= max) set(n)
    } catch { /* not kept */ }
  }, [storage, min, max])
  const setWidth = useCallback((n: number) => {
    const w = Math.round(Math.min(max, Math.max(min, n)))
    set(w)
    try { localStorage.setItem(storage, String(w)) } catch { /* not kept */ }
  }, [storage, min, max])
  const reset = useCallback(() => {
    set(initial)
    try { localStorage.removeItem(storage) } catch { /* not kept */ }
  }, [storage, initial])
  return [width, setWidth, reset] as const
}

export function ResizeHandle({ side, width, onWidth, onReset, min, max, className = '', offset = '-0.75rem' }: {
  side: 'left' | 'right'
  width: number
  onWidth: (n: number) => void
  onReset?: () => void
  min: number
  max: number
  /** Extra classes, e.g. to show it only where the panel stands beside the page ("hidden xl:block"). */
  className?: string
  /** How far outside the panel's edge the handle's centre sits: half the grid gap. */
  offset?: string
}) {
  const drag = useRef<{ x: number; w: number } | null>(null)
  const [active, setActive] = useState(false)

  const move = useCallback((e: PointerEvent) => {
    if (!drag.current) return
    const dx = e.clientX - drag.current.x
    onWidth(drag.current.w + (side === 'left' ? dx : -dx))
  }, [onWidth, side])

  const end = useCallback(() => {
    drag.current = null
    setActive(false)
    document.body.style.removeProperty('cursor')
    document.body.style.removeProperty('user-select')
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
  }, [move])

  useEffect(() => end, [end])

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-label="Drag to resize the panel; double-click to reset"
      title="Drag to resize · double-click to reset"
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        drag.current = { x: e.clientX, w: width }
        setActive(true)
        // Keep the resize cursor and stop text being selected while the pointer is anywhere.
        document.body.style.cursor = 'col-resize'
        document.body.style.userSelect = 'none'
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', end)
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 10
        const grow = side === 'left' ? 'ArrowRight' : 'ArrowLeft'
        const shrink = side === 'left' ? 'ArrowLeft' : 'ArrowRight'
        if (e.key === grow) { e.preventDefault(); onWidth(width + step) }
        if (e.key === shrink) { e.preventDefault(); onWidth(width - step) }
      }}
      style={{ [side === 'left' ? 'right' : 'left']: offset, transform: `translateX(${side === 'left' ? '50%' : '-50%'})` }}
      className={`group absolute inset-y-0 z-20 w-3 cursor-col-resize touch-none focus:outline-none ${className}`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors ${active ? 'bg-sky-600' : 'bg-transparent group-hover:bg-gray-300 group-focus-visible:bg-sky-600'}`} />
    </div>
  )
}
