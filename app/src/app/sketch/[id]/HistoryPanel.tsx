'use client'

/**
 * A drawing's history: the states kept as it was saved (every few minutes,
 * and whenever a save changed a lot). Restoring one is a new save, and the
 * state it replaces joins the list, so a restore can itself be undone.
 */
import { useEffect, useState } from 'react'
import type { RevisionSummary } from '@/lib/sketch/history'

interface Props {
  drawingId: string
  /** Saves now; the version to restore over, or why it couldn't. */
  flush: () => Promise<number | string>
  /** After a restore: stop saving from this (now stale) canvas and load the restored one. */
  onRestored: () => void
  onClose: () => void
}

function when(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === today.toDateString() ? `Today ${time}` : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${time}`
}

export default function HistoryPanel({ drawingId, flush, onRestored, onClose }: Props) {
  const [revs, setRevs] = useState<RevisionSummary[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    void (async () => {
      await flush()
      const res = await fetch(`/api/sketch/drawings/${drawingId}/revisions`)
      const json = await res.json()
      if (res.ok) setRevs(json)
      else setError(json.error ?? 'Could not load the history')
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawingId])

  async function restore(r: RevisionSummary) {
    if (!confirm(`Put back the drawing as it was ${when(r.createdAt).toLowerCase()}? What is on the canvas now stays in the history.`)) return
    setBusy(true)
    setError('')
    try {
      const v = await flush()
      if (typeof v === 'string') throw new Error(v)
      const res = await fetch(`/api/sketch/drawings/${drawingId}/revisions/${r.id}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseVersion: v }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? `Could not restore (${res.status})`)
      onRestored()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <aside className="absolute right-2 top-2 z-20 w-[22rem] max-w-[calc(100%-1rem)] max-h-[calc(100%-1rem)] overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-xl text-sm">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-100">
        <h2 className="font-semibold">History</h2>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-900" aria-label="Close">
          ✕
        </button>
      </div>
      <p className="px-4 pt-3 text-xs text-gray-500">
        Kept as you draw: every few minutes, and before any save that changes a lot. Restoring is undoable from here.
      </p>
      {error && <p className="px-4 pt-2 text-red-600">{error}</p>}
      {revs === null ? (
        <p className="px-4 py-3 text-gray-400">Loading…</p>
      ) : revs.length === 0 ? (
        <p className="px-4 py-3 text-gray-400">Nothing kept yet. The first earlier state is kept after a few minutes of drawing.</p>
      ) : (
        <ul className="px-2 py-2">
          {revs.map((r) => (
            <li key={r.id} className="rounded-lg hover:bg-gray-50">
              <button className="w-full flex items-center gap-3 px-2 py-2 text-left" onClick={() => setOpen((o) => (o === r.id ? null : r.id))} aria-expanded={open === r.id}>
                <span className="w-16 h-12 shrink-0 rounded border border-gray-200 bg-white flex items-center justify-center overflow-hidden">
                  {r.hasSvg ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/sketch/drawings/${drawingId}/revisions/${r.id}/svg`} alt="" className="max-w-full max-h-full object-contain" loading="lazy" />
                  ) : (
                    <span className="text-gray-300">∅</span>
                  )}
                </span>
                <span className="flex flex-col min-w-0">
                  <span className="font-medium" suppressHydrationWarning>
                    {when(r.createdAt)}
                  </span>
                  <span className="text-xs text-gray-400">
                    {r.elementCount} {r.elementCount === 1 ? 'element' : 'elements'} · v{r.version}
                  </span>
                </span>
              </button>
              {open === r.id && (
                <div className="px-2 pb-3 flex flex-col gap-2">
                  {r.hasSvg && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/sketch/drawings/${drawingId}/revisions/${r.id}/svg`} alt={`The drawing at ${when(r.createdAt)}`} className="w-full max-h-64 object-contain rounded border border-gray-200 bg-white" />
                  )}
                  <button
                    disabled={busy}
                    onClick={() => void restore(r)}
                    className="self-start rounded-lg bg-gray-900 text-white px-3 py-1.5 font-medium hover:bg-gray-700 disabled:opacity-50"
                  >
                    {busy ? 'Restoring…' : 'Restore this'}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
