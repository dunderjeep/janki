'use client'

/**
 * A quick look at one ad, beside the list, for a first pass through new jobs:
 * read it, then Track, Park or Dismiss, and the next one is already there.
 *
 * Translation is the browser's own: Firefox's Translate page, or Chrome's
 * Translate to English. The ad is not marked with a language of its own,
 * because Firefox then skips it as "not the page's language"; it is
 * translated with the rest of the page, and each ad that comes up after
 * translation is on is translated as it arrives. Only the key hints are
 * kept out of it.
 *
 * Keys: j / ↓ next, k / ↑ previous, t track, p park, d dismiss,
 * o open the ad in a new tab, Esc close.
 */
import { useEffect, useState } from 'react'
import type { Peek } from '../lib/peek'
import { sourceLabel, type Listing } from '../lib/types'

const loaded = new Map<string, Promise<Peek>>()

/** The ad's text, fetched once per page load and shared by the prefetch and the panel. */
function load(id: string): Promise<Peek> {
  let p = loaded.get(id)
  if (!p) {
    p = fetch(`/api/joblowski/peek/${encodeURIComponent(id)}`).then(async (r) => {
      const body = await r.json()
      if (!r.ok) throw new Error(body.error ?? 'Could not read the ad')
      return body as Peek
    })
    p.catch(() => loaded.delete(id))
    loaded.set(id, p)
  }
  return p
}

const btn = 'rounded-lg border px-3 py-1.5 text-sm'

export default function PeekPanel({ listing, next, at, total, onPrev, onNext, onTrack, onPark, onDismiss, onClose }: {
  listing: Listing
  /** The one after, read ahead so it is ready. */
  next: Listing | null
  at: number
  total: number
  onPrev: () => void
  onNext: () => void
  onTrack: () => void
  onPark: () => void
  onDismiss: () => void
  onClose: () => void
}) {
  const [peek, setPeek] = useState<Peek | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    setPeek(null)
    setError('')
    load(listing.id).then((p) => live && setPeek(p)).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [listing.id])

  useEffect(() => { if (next) void load(next.id).catch(() => {}) }, [next])

  const done = Boolean(listing.trackedId || listing.dismissed)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return
      const act: Record<string, () => void> = {
        j: onNext, ArrowDown: onNext, k: onPrev, ArrowUp: onPrev, Escape: onClose,
        o: () => { window.open(listing.url, '_blank', 'noopener') },
        ...(done ? {} : { t: onTrack, p: onPark, d: onDismiss }),
      }
      const run = act[e.key]
      if (!run) return
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [listing.url, done, onNext, onPrev, onClose, onTrack, onPark, onDismiss])

  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-xl flex-col border-l border-gray-200 bg-white shadow-2xl" aria-label="Peek at the ad">
      <header className="border-b border-gray-200 px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <span className="tabular-nums">{at + 1} of {total}</span>
          <button className="rounded px-1.5 hover:bg-gray-100 disabled:opacity-30" disabled={at === 0} onClick={onPrev} title="Previous (k)">↑</button>
          <button className="rounded px-1.5 hover:bg-gray-100 disabled:opacity-30" disabled={at >= total - 1} onClick={onNext} title="Next (j)">↓</button>
          <span className="ml-1">via {sourceLabel(listing.source)}</span>
          <a href={listing.url} target="_blank" rel="noopener" className="ml-auto text-sky-800 hover:underline" title="Open the ad in a new tab (o)">Open ad ↗</a>
          <button className="rounded px-1.5 text-base leading-none text-gray-400 hover:bg-gray-100 hover:text-gray-900" onClick={onClose} title="Close (Esc)" aria-label="Close">✕</button>
        </div>
        <h2 className="mt-1.5 text-lg font-semibold leading-snug text-gray-900">{listing.title}</h2>
        <p className="text-sm text-gray-700">{[listing.company, listing.location].filter(Boolean).join(' · ')}</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {listing.trackedId ? (
            <span className="rounded-lg bg-green-50 px-3 py-1.5 text-sm text-green-800">{listing.trackedStatus === 'parked' ? 'Parked' : 'Tracked'}</span>
          ) : listing.dismissed ? (
            <span className="rounded-lg bg-gray-100 px-3 py-1.5 text-sm text-gray-600">Dismissed</span>
          ) : (
            <>
              <button className={`${btn} border-sky-700 bg-sky-700 text-white hover:bg-sky-800`} onClick={onTrack} title="Track as saved (t)">Track <kbd translate="no" className="ml-1 text-[10px] opacity-70">t</kbd></button>
              <button className={`${btn} border-gray-200 text-gray-700 hover:bg-gray-50`} onClick={onPark} title="Park for later (p)">Park <kbd translate="no" className="ml-1 text-[10px] text-gray-400">p</kbd></button>
              <button className={`${btn} border-gray-200 text-gray-700 hover:bg-gray-50`} onClick={onDismiss} title="Dismiss (d)">Dismiss <kbd translate="no" className="ml-1 text-[10px] text-gray-400">d</kbd></button>
            </>
          )}
          <span className="ml-auto self-center text-[11px] text-gray-400" translate="no">j/k to move · translate with the browser&apos;s Translate page</span>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {error && <p className="text-sm text-red-700" translate="no">{error}. <a href={listing.url} className="underline">Open the ad</a> instead.</p>}
        {!peek && !error && <p className="text-sm text-gray-400" translate="no">Reading the ad…</p>}
        {peek && (
          <>
            {peek.from === 'summary' && <p className="mb-2 text-xs text-amber-800" translate="no">The ad&apos;s page would not give up its text; this is the board&apos;s summary.</p>}
            <div className="whitespace-pre-line text-[15px] leading-relaxed text-gray-800">{peek.text || 'No text.'}</div>
          </>
        )}
      </div>
    </aside>
  )
}
