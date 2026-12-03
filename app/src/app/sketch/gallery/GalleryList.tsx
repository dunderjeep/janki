'use client'

/** Drawings marked public: what every site's manifest lists under "gallery". */
import { useState } from 'react'
import Link from 'next/link'
import type { GalleryView } from '@/lib/sketch/art'
import SketchTabs, { ArtImage } from '../SketchTabs'
import { mineUrl } from '../publishRender'

export default function GalleryList({ initial }: { initial: GalleryView[] }) {
  const [items, setItems] = useState(initial)
  const [error, setError] = useState('')

  async function makePrivate(g: GalleryView) {
    if (!confirm(`Make “${g.title}” private? Sites drop it at their next pull.`)) return
    const res = await fetch(`/api/sketch/drawings/${g.drawingId}/public`, { method: 'DELETE' })
    if (res.ok) setItems((all) => all.filter((x) => x.id !== g.id))
    else setError((await res.json().catch(() => ({}))).error ?? 'Could not make it private')
  }

  return (
    <div className="max-w-[1600px] mx-auto px-6 py-6">
      <div className="flex flex-wrap items-center gap-4 mb-5">
        <h1 className="text-2xl font-semibold">Sketch</h1>
        <SketchTabs active="gallery" />
      </div>
      <p className="text-sm text-gray-500 mb-5 max-w-3xl">
        Public drawings, with their title and caption. Make a drawing public from its Publish button; it is frozen like slot art, so later edits stay
        private until you publish again.
      </p>
      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      {items.length === 0 ? (
        <p className="text-sm text-gray-400">Nothing public yet.</p>
      ) : (
        <ul className="grid gap-5 grid-cols-[repeat(auto-fill,minmax(240px,1fr))] items-start">
          {items.map((g) => (
            <li key={g.id} className="flex flex-col gap-1.5">
              <div className="rounded-lg border border-gray-200 bg-white p-1.5 aspect-[4/3] flex">
                {g.published ? (
                  <ArtImage src={mineUrl(g.published.files.svg)} ink={g.published.ink} alt={g.alt || g.title} className="w-full h-full" />
                ) : (
                  <span className="m-auto text-xs text-gray-400">Not published</span>
                )}
              </div>
              <div className="text-sm font-medium">{g.title}</div>
              {g.caption && <div className="text-xs text-gray-500">{g.caption}</div>}
              {g.published && (
                <div className="text-xs text-gray-400" suppressHydrationWarning>
                  rev {g.published.rev} · {g.aspect} · {g.published.ink} · {new Date(g.published.publishedAt).toLocaleDateString()}
                </div>
              )}
              <div className="flex gap-3 text-xs">
                <Link className="text-gray-700 hover:underline" href={`/sketch/${g.drawingId}`}>
                  Open drawing
                </Link>
                <button className="text-gray-400 hover:text-red-600" onClick={() => void makePrivate(g)}>
                  Make private
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
