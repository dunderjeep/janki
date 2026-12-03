'use client'

/**
 * Publish to gallery (lib/sites/WRITING-AND-PINS.md): freezes a copy of the
 * pin (picture without metadata, its title, caption and link) as the next rev
 * of its entry in the sites' gallery. Sites pick it up when next built;
 * editing the pin afterwards changes nothing there until it is republished.
 */
import { useCallback, useEffect, useState } from 'react'
import type { GalleryPinKind } from '@/db/schema/sites'
import type { PinView } from '@/lib/porcupin/types'
import type { PinGalleryState } from '@/lib/sites/gallery'
import { api, jsonBody } from './intake'

const KIND_LABEL: Record<GalleryPinKind, string> = { photo: 'a photo', video: 'a video', link: 'a link card' }

export default function PinGallery({ pin }: { pin: Pick<PinView, 'id' | 'nsfw'> }) {
  const url = `/api/porcupin/pins/${encodeURIComponent(pin.id)}/gallery`
  const [state, setState] = useState<PinGalleryState | null>(null)
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [caption, setCaption] = useState('')
  const [as, setAs] = useState<GalleryPinKind | ''>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setState(await api<PinGalleryState>(url))
    } catch (err) {
      setError((err as Error).message)
    }
  }, [url])
  // Marking it NSFW (or not) changes whether it can be published.
  useEffect(() => {
    void load()
  }, [load, pin.nsfw])

  const startForm = () => {
    if (!state) return
    setTitle(state.title)
    setCaption(state.caption)
    setAs(state.published?.kind ?? state.kinds[0] ?? '')
    setError('')
    setOpen(true)
  }

  const publish = async () => {
    setBusy(true)
    setError('')
    try {
      setState(await api<PinGalleryState>(url, jsonBody('POST', { title, caption, ...(as ? { as } : {}) })))
      setOpen(false)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const unpublish = async () => {
    setError('')
    try {
      setState(await api<PinGalleryState>(url, { method: 'DELETE' }))
      setOpen(false)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const field = 'w-full rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500'
  const pub = state?.published

  return (
    <section aria-label="Gallery">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Gallery</h2>
      {!state && !error && <p className="text-sm text-gray-400">…</p>}
      {state && (
        <div className="space-y-2 text-sm">
          {pub && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-gallery-pub={pub.rev}>
              <span className="text-gray-700" title={`Frozen ${new Date(pub.publishedAt).toLocaleString()}`}>
                In the gallery, rev {pub.rev}
              </span>
              {!state.refusal && !open && (
                <button onClick={startForm} className="text-amber-800 hover:underline">Republish</button>
              )}
              <button onClick={() => void unpublish()} className="text-gray-500 hover:text-red-700 hover:underline">Unpublish</button>
            </div>
          )}
          {state.refusal ? (
            <p role="note" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-900">{state.refusal}</p>
          ) : (
            !pub && !open && (
              <button onClick={startForm} className="rounded-lg border border-gray-200 px-3 py-1.5 text-gray-700 hover:border-amber-500">
                Publish to gallery
              </button>
            )
          )}
          {open && !state.refusal && (
            <form
              aria-label="Publish to gallery"
              className="space-y-2 rounded-lg border border-gray-200 p-3"
              onSubmit={(e) => {
                e.preventDefault()
                void publish()
              }}
            >
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Title (optional)" aria-label="Gallery title" className={field} />
              <textarea value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={1000} rows={2} placeholder="Caption (optional)" aria-label="Gallery caption" className={`${field} resize-y`} />
              {state.kinds.length > 1 && (
                <label className="flex items-center gap-2 text-xs text-gray-600">
                  Show it as
                  <select value={as} onChange={(e) => setAs(e.target.value as GalleryPinKind)} className="rounded border border-gray-200 px-1.5 py-0.5 text-xs">
                    {state.kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                  </select>
                </label>
              )}
              <p className="text-xs text-gray-400">
                Freezes a copy (the picture without its metadata). Sites show it when next built.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setOpen(false)} className="px-2 py-1 text-xs text-gray-500 hover:text-gray-800">Cancel</button>
                <button disabled={busy} className="rounded-lg bg-gray-900 px-3 py-1 text-xs font-medium text-white hover:bg-gray-700 disabled:opacity-50">
                  {busy ? 'Publishing…' : pub ? `Publish rev ${pub.rev + 1}` : 'Publish'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </section>
  )
}
