'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { DrawingSummary } from '@/lib/sketch/store'
import SketchTabs from './SketchTabs'

function when(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}

export default function SketchList({ initial }: { initial: DrawingSummary[] }) {
  const router = useRouter()
  const [drawings, setDrawings] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function create() {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/sketch/drawings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Untitled sketch' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Could not create a drawing')
      router.push(`/sketch/${json.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  async function remove(d: DrawingSummary) {
    if (!confirm(`Delete “${d.title}”? This cannot be undone.`)) return
    const res = await fetch(`/api/sketch/drawings/${d.id}`, { method: 'DELETE' })
    if (res.ok) setDrawings((all) => all.filter((x) => x.id !== d.id))
    else setError((await res.json().catch(() => ({}))).error ?? 'Could not delete')
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex flex-wrap items-center gap-4">
            <h1 className="text-2xl font-semibold">Sketch</h1>
            <SketchTabs active="drawings" />
          </div>
          <p className="text-sm text-gray-500 mt-1">Draw with the Apple Pencil (or a mouse). Every drawing saves as you go.</p>
        </div>
        <button
          onClick={create}
          disabled={busy}
          className="rounded-lg bg-gray-900 text-white px-4 py-2 text-sm font-medium hover:bg-gray-700 disabled:opacity-50"
        >
          New drawing
        </button>
      </div>
      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      {drawings.length === 0 ? (
        <p className="text-gray-400 text-sm">No drawings yet.</p>
      ) : (
        <ul className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">
          {drawings.map((d) => (
            <li key={d.id} className="group relative rounded-xl border border-gray-200 bg-white overflow-hidden hover:shadow-md transition-shadow">
              <Link href={`/sketch/${d.id}`} className="block">
                <div className="aspect-[4/3] bg-gray-50 flex items-center justify-center p-2">
                  {d.hasSvg ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/sketch/drawings/${d.id}/svg?v=${d.version}`}
                      alt=""
                      className="max-w-full max-h-full object-contain"
                      loading="lazy"
                    />
                  ) : (
                    <span className="text-3xl text-gray-300">✎</span>
                  )}
                </div>
                <div className="px-3 py-2 border-t border-gray-100">
                  <div className="text-sm font-medium truncate">{d.title}</div>
                  <div className="text-xs text-gray-400" suppressHydrationWarning>{when(d.updatedAt)}</div>
                </div>
              </Link>
              <button
                onClick={() => remove(d)}
                aria-label={`Delete ${d.title}`}
                className="absolute top-2 right-2 rounded-md bg-white/90 border border-gray-200 px-2 py-0.5 text-xs text-gray-500 hover:text-red-600 opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
