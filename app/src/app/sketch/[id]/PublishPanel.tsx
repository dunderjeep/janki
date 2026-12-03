'use client'

/**
 * Publish from the editor: to a slot (a website's placeholder), or to the
 * public gallery. Either way the drawing is saved first and a frozen copy is
 * made as a new revision; later edits change nothing published.
 */
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types'
import type { GalleryView, SlotView } from '@/lib/sketch/art'
import { publishDrawing, type PublishTarget } from '../publishRender'

export type Snapshot = { version: number; scene: { elements: readonly unknown[]; appState: Partial<AppState>; files: BinaryFiles } }

interface Props {
  drawingId: string
  title: string
  /** Saves now and hands back what was saved, or why it couldn't. */
  flush: () => Promise<Snapshot | string>
  onClose: () => void
}

const frameNames = (scene: Snapshot['scene']) =>
  (scene.elements as { type?: string; name?: string | null }[]).filter((e) => e.type === 'frame' && e.name).map((e) => e.name!)

export default function PublishPanel({ drawingId, title, flush, onClose }: Props) {
  const [slots, setSlots] = useState<SlotView[]>([])
  const [gallery, setGallery] = useState<GalleryView | null>(null)
  const [slotId, setSlotId] = useState('')
  const [alt, setAlt] = useState('')
  const [g, setG] = useState({ title, caption: '', alt: '' })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const [frames, setFrames] = useState<string[]>([])

  async function load() {
    const res = await fetch(`/api/sketch/drawings/${drawingId}/publish`)
    const json = await res.json()
    if (!res.ok) return setNote({ text: json.error ?? 'Could not load the slots', bad: true })
    setSlots(json.slots)
    setGallery(json.gallery)
    if (json.gallery) setG({ title: json.gallery.title, caption: json.gallery.caption, alt: json.gallery.alt })
    return json as { slots: SlotView[]; linked: string[]; gallery: GalleryView | null }
  }

  useEffect(() => {
    void (async () => {
      const snap = await flush()
      const names = typeof snap === 'string' ? [] : frameNames(snap.scene)
      setFrames(names)
      const j = await load()
      if (!j) return
      // The slot this drawing is for: the one linked to it, else the one its frame is named after.
      const pick = j.slots.find((s) => j.linked.includes(s.id)) ?? j.slots.find((s) => names.includes(s.key))
      if (pick) {
        setSlotId(pick.id)
        setAlt(pick.alt)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const slot = useMemo(() => slots.find((s) => s.id === slotId) ?? null, [slots, slotId])
  const bySite = useMemo(() => {
    const m = new Map<string, SlotView[]>()
    for (const s of slots) m.set(s.site, [...(m.get(s.site) ?? []), s])
    return [...m.entries()]
  }, [slots])

  async function go(target: PublishTarget, slotKey?: string) {
    setBusy(true)
    setNote(null)
    try {
      const snap = await flush()
      if (typeof snap === 'string') throw new Error(snap)
      const r = await publishDrawing(drawingId, snap.version, snap.scene, target, slotKey)
      setNote({ text: r.warning ? `Published rev ${r.rev}. ${r.warning}.` : `Published rev ${r.rev} (${r.ink} ink${r.files.line ? ', with line' : ''}).` })
      await load()
    } catch (err) {
      setNote({ text: err instanceof Error ? err.message : String(err), bad: true })
    } finally {
      setBusy(false)
    }
  }

  async function makePrivate() {
    if (!confirm('Make this drawing private? Sites drop it from their gallery at the next pull.')) return
    setBusy(true)
    const res = await fetch(`/api/sketch/drawings/${drawingId}/public`, { method: 'DELETE' })
    setBusy(false)
    if (res.ok) {
      setGallery(null)
      setNote({ text: 'Private again.' })
    } else setNote({ text: 'Could not make it private', bad: true })
  }

  return (
    <aside className="absolute right-2 top-2 z-20 w-[22rem] max-w-[calc(100%-1rem)] max-h-[calc(100%-1rem)] overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-xl text-sm">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-100">
        <h2 className="font-semibold">Publish</h2>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-900" aria-label="Close">
          ✕
        </button>
      </div>

      <section className="px-4 py-3 border-b border-gray-100 flex flex-col gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">To a slot</h3>
        {slots.length === 0 ? (
          <p className="text-gray-400">
            No slots yet. <Link className="underline" href="/sketch/slots">Add one</Link>.
          </p>
        ) : (
          <>
            <select
              value={slotId}
              onChange={(e) => {
                setSlotId(e.target.value)
                setAlt(slots.find((s) => s.id === e.target.value)?.alt ?? '')
              }}
              className="rounded-md border border-gray-200 px-2 py-1.5 bg-white"
              aria-label="Slot"
            >
              <option value="">Choose a slot…</option>
              {bySite.map(([site, list]) => (
                <optgroup key={site} label={site}>
                  {list.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.key} · {s.aspect}
                      {s.published ? ` · rev ${s.published.rev}` : ' · empty'}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {slot && (
              <>
                <p className="text-xs text-gray-500">
                  {slot.label}.{' '}
                  {frames.includes(slot.key)
                    ? `Publishes the “${slot.key}” frame.`
                    : frames.length === 1
                      ? 'Publishes the frame.'
                      : `No “${slot.key}” frame here, so the whole drawing is published, fitted into the ${slot.aspect} box.`}
                  {slot.drawingId && slot.drawingId !== drawingId && ' It is filled from another drawing now; this replaces it.'}
                </p>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-gray-500">Alt text</span>
                  <input value={alt} onChange={(e) => setAlt(e.target.value)} placeholder={slot.label} className="rounded-md border border-gray-200 px-2 py-1" />
                </label>
                <button
                  disabled={busy}
                  onClick={() => void go({ slotId: slot.id, alt }, slot.key)}
                  className="self-start rounded-lg bg-gray-900 text-white px-3 py-1.5 font-medium hover:bg-gray-700 disabled:opacity-50"
                >
                  {busy ? 'Publishing…' : slot.published ? `Publish as rev ${slot.published.rev + 1}` : 'Publish as rev 1'}
                </button>
              </>
            )}
          </>
        )}
      </section>

      <section className="px-4 py-3 flex flex-col gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
          Public {gallery?.published && <span className="normal-case font-normal">· gallery rev {gallery.published.rev}</span>}
        </h3>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-gray-500">Title</span>
          <input value={g.title} onChange={(e) => setG({ ...g, title: e.target.value })} className="rounded-md border border-gray-200 px-2 py-1" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-gray-500">Caption</span>
          <input value={g.caption} onChange={(e) => setG({ ...g, caption: e.target.value })} className="rounded-md border border-gray-200 px-2 py-1" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-gray-500">Alt text</span>
          <input value={g.alt} onChange={(e) => setG({ ...g, alt: e.target.value })} className="rounded-md border border-gray-200 px-2 py-1" />
        </label>
        <div className="flex items-center gap-3">
          <button
            disabled={busy || !g.title.trim()}
            onClick={() => void go({ gallery: g })}
            className="rounded-lg border border-gray-300 px-3 py-1.5 font-medium hover:bg-gray-50 disabled:opacity-50"
          >
            {gallery ? 'Publish again' : 'Make public'}
          </button>
          {gallery && (
            <button disabled={busy} onClick={() => void makePrivate()} className="text-gray-500 hover:text-red-600">
              Make private
            </button>
          )}
        </div>
      </section>

      {note && <p className={`px-4 pb-3 ${note.bad ? 'text-red-600' : 'text-gray-600'}`}>{note.text}</p>}
    </aside>
  )
}
