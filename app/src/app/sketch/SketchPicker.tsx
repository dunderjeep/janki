'use client'

/**
 * Choose a drawing from Sketch, for Porcupin and Scatterbrain. The caller
 * gets the drawing's id; turning it into a pin is POST /api/sketch/drawings/<id>/pin.
 */
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import type { DrawingSummary } from '@/lib/sketch/store'
import type { PinView } from '@/lib/porcupin/types'

export async function pinFromSketch(drawingId: string, boardId: string | null): Promise<PinView> {
  const res = await fetch(`/api/sketch/drawings/${drawingId}/pin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boardId }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? `Could not add the sketch (${res.status})`)
  return json.pin
}

export default function SketchPicker({ onPick, onClose }: { onPick: (drawingId: string) => void; onClose: () => void }) {
  const [drawings, setDrawings] = useState<DrawingSummary[] | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => {
    fetch('/api/sketch/drawings')
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json().catch(() => ({}))).error ?? 'Could not load sketches'))))
      .then(setDrawings)
      .catch((e: Error) => setError(e.message))
  }, [])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const drawn = (drawings ?? []).filter((d) => d.hasSvg)
    return q ? drawn.filter((d) => d.title.toLowerCase().includes(q)) : drawn
  }, [drawings, query])

  return (
    <div role="dialog" aria-modal="true" aria-label="Choose from Sketch" onClick={onClose} className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-6 pt-[10vh]">
      <div onClick={(e) => e.stopPropagation()} className="flex max-h-[75vh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl">
        <div className="flex items-center gap-2 border-b border-gray-100 p-3">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
            placeholder="Search sketches"
            aria-label="Search sketches"
            className="flex-1 rounded-md border border-gray-200 px-3 py-1.5 text-sm"
          />
          <button onClick={onClose} aria-label="Close" className="px-2 text-xl leading-none text-gray-400 hover:text-gray-700">×</button>
        </div>
        <div className="overflow-y-auto p-3">
          {error && <p className="text-sm text-red-600">{error}</p>}
          {drawings === null && !error && <p className="text-sm text-gray-500">Loading…</p>}
          {drawings !== null && shown.length === 0 && (
            <p className="text-sm text-gray-500">
              {drawings.some((d) => d.hasSvg) ? 'No sketches match.' : <>No drawings yet. <Link href="/sketch" className="text-purple-700 underline">Draw one in Sketch</Link>.</>}
            </p>
          )}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {shown.map((d) => (
              <button key={d.id} onClick={() => onPick(d.id)} title={d.title} className="overflow-hidden rounded-md border border-gray-200 text-left hover:border-purple-400">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/sketch/drawings/${d.id}/svg?v=${d.version}`} alt={d.title} loading="lazy" className="aspect-square w-full bg-white object-contain p-1" />
                <span className="block truncate px-1 py-0.5 text-[11px] text-gray-600">{d.title}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
