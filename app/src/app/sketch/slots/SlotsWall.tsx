'use client'

/**
 * Slots: the pictures websites ask for, as a wall of boxes at each one's
 * aspect, grouped by site. An empty box says "Draw this", which makes a
 * drawing with a frame at that aspect and opens it. A filled one shows the
 * published art (as the site will) with its revision.
 */
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SlotView } from '@/lib/sketch/art'
import SketchTabs, { ArtImage } from '../SketchTabs'
import { mineUrl, republishSaved } from '../publishRender'

function when(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export default function SlotsWall({ initial, isArtOwner }: { initial: SlotView[]; isArtOwner: boolean }) {
  const router = useRouter()
  const [slots, setSlots] = useState(initial)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<{ slot: string; text: string; bad?: boolean } | null>(null)
  const [adding, setAdding] = useState(false)

  const sites = useMemo(() => {
    const by = new Map<string, SlotView[]>()
    for (const s of slots) by.set(s.site, [...(by.get(s.site) ?? []), s])
    return [...by.entries()]
  }, [slots])

  async function refresh() {
    const res = await fetch('/api/sketch/slots')
    if (res.ok) setSlots(await res.json())
  }

  async function draw(s: SlotView) {
    setBusy(s.id)
    try {
      const res = await fetch(`/api/sketch/slots/${s.id}/draw`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Could not start a drawing')
      router.push(`/sketch/${json.drawingId}`)
    } catch (err) {
      setNote({ slot: s.id, text: err instanceof Error ? err.message : String(err), bad: true })
      setBusy(null)
    }
  }

  async function republish(s: SlotView) {
    if (!s.drawingId) return
    setBusy(s.id)
    setNote(null)
    try {
      const r = await republishSaved(s.drawingId, { slotId: s.id }, s.key)
      setNote({ slot: s.id, text: r.warning ?? `Published rev ${r.rev}` })
      await refresh()
    } catch (err) {
      setNote({ slot: s.id, text: err instanceof Error ? err.message : String(err), bad: true })
    } finally {
      setBusy(null)
    }
  }

  async function editAlt(s: SlotView) {
    const alt = prompt(`Alt text for ${s.key} (what the picture shows, for people who can't see it)`, s.alt)
    if (alt === null) return
    const res = await fetch(`/api/sketch/slots/${s.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alt }),
    })
    if (res.ok) await refresh()
  }

  async function clear(s: SlotView) {
    if (!confirm(`Empty ${s.key}? Sites show the dashed box again after their next pull. The drawing is kept.`)) return
    const res = await fetch(`/api/sketch/slots/${s.id}/clear`, { method: 'POST' })
    if (res.ok) await refresh()
  }

  async function add(form: HTMLFormElement) {
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>
    const res = await fetch('/api/sketch/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, sort: slots.filter((s) => data.key?.startsWith(`${s.site}/`)).length }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      setNote({ slot: 'new', text: json.error ?? 'Could not add the slot', bad: true })
      return
    }
    form.reset()
    setAdding(false)
    setNote(null)
    await refresh()
  }

  return (
    <div className="max-w-[1600px] mx-auto px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-4">
          <h1 className="text-2xl font-semibold">Sketch</h1>
          <SketchTabs active="slots" />
        </div>
        <button onClick={() => setAdding((a) => !a)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50">
          {adding ? 'Cancel' : 'Add a slot'}
        </button>
      </div>
      <p className="text-sm text-gray-500 mb-5 max-w-3xl">
        The pictures websites ask for. A site pulls its slots at build time; publishing freezes a copy, so editing a drawing changes nothing on a
        site until you publish it again.
        {!isArtOwner && ' (These are yours, but this janki serves another account’s art to sites: set SKETCH_ART_OWNER to your user id.)'}
      </p>

      {adding && (
        <form
          className="mb-6 flex flex-wrap items-end gap-2 rounded-xl border border-gray-200 p-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault()
            void add(e.currentTarget)
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="text-xs text-gray-500">Key (site/name)</span>
            <input name="key" required placeholder="cc/about" pattern="[a-z0-9-]+/[a-z0-9-]+" className="rounded-md border border-gray-200 px-2 py-1 w-40" />
          </label>
          <label className="flex flex-col gap-1 flex-1 min-w-48">
            <span className="text-xs text-gray-500">Label</span>
            <input name="label" required placeholder="What goes here" className="rounded-md border border-gray-200 px-2 py-1" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-gray-500">Aspect</span>
            <input name="aspect" required placeholder="16:9" pattern="[1-9][0-9]{0,2}:[1-9][0-9]{0,2}" className="rounded-md border border-gray-200 px-2 py-1 w-20" />
          </label>
          <button className="rounded-lg bg-gray-900 text-white px-3 py-1.5 font-medium hover:bg-gray-700">Add</button>
          {note?.slot === 'new' && <span className="text-red-600">{note.text}</span>}
        </form>
      )}

      {sites.length === 0 && <p className="text-sm text-gray-400">No slots yet. Add one, or run scripts/seed-sketch-slots.ts.</p>}

      {sites.map(([site, list]) => (
        <section key={site} className="mb-8">
          <div className="flex items-baseline gap-3 mb-3">
            <h2 className="text-lg font-semibold">{site}</h2>
            <span className="text-xs text-gray-400">
              {list.filter((s) => s.published).length} of {list.length} published ·{' '}
              <a className="hover:text-gray-700 underline" href={`/api/sketch/art/${site}/manifest.json`} target="_blank" rel="noreferrer">
                manifest
              </a>
            </span>
          </div>
          <ul className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(220px,1fr))] items-start">
            {list.map((s) => {
              const [w, h] = s.aspect.split(':').map(Number)
              const p = s.published
              return (
                <li key={s.id} className="flex flex-col gap-1.5" data-slot={s.key}>
                  {p ? (
                    <div className="rounded-lg border border-gray-200 bg-white p-1.5" style={{ aspectRatio: `${w} / ${h}` }}>
                      <ArtImage src={mineUrl(p.files.svg)} ink={p.ink} alt={s.alt || s.label} className="w-full h-full" />
                    </div>
                  ) : (
                    <button
                      onClick={() => (s.drawingId ? router.push(`/sketch/${s.drawingId}`) : void draw(s))}
                      disabled={busy === s.id}
                      style={{ aspectRatio: `${w} / ${h}` }}
                      className="group rounded-lg border-2 border-dashed border-gray-300 hover:border-gray-500 hover:bg-gray-50 flex flex-col items-center justify-center gap-1 p-3 text-center disabled:opacity-50"
                    >
                      <span className="text-sm text-gray-600">{s.label}</span>
                      <span className="text-xs font-medium text-gray-400 group-hover:text-gray-700">
                        {busy === s.id ? 'Opening…' : s.drawingId ? 'Drawing started · open it' : 'Draw this'}
                      </span>
                    </button>
                  )}
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-mono text-gray-700 truncate" title={s.label}>
                      {s.key}
                    </span>
                    <span className="text-gray-400 shrink-0">{s.aspect}</span>
                  </div>
                  {p && (
                    <div className="text-xs text-gray-500 truncate" title={s.label}>
                      {s.label}
                    </div>
                  )}
                  {p && (
                    <div className="text-xs text-gray-400" suppressHydrationWarning>
                      rev {p.rev} · {p.ink} · {when(p.publishedAt)}
                      {p.files.line ? ' · line' : ''}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {s.drawingId && (
                      <button className="text-gray-700 hover:underline" onClick={() => router.push(`/sketch/${s.drawingId}`)}>
                        Open drawing
                      </button>
                    )}
                    {s.drawingId && (
                      <button className="text-gray-700 hover:underline disabled:opacity-50" disabled={busy === s.id} onClick={() => void republish(s)}>
                        {busy === s.id && p ? 'Publishing…' : p ? 'Republish' : 'Publish'}
                      </button>
                    )}
                    {p && !s.drawingId && <span className="text-gray-400">drawing deleted; art kept</span>}
                    <button className="text-gray-400 hover:text-gray-700" onClick={() => void editAlt(s)} title={s.alt || 'No alt text yet'}>
                      Alt{s.alt ? '' : ' (none)'}
                    </button>
                    {p && (
                      <button className="text-gray-400 hover:text-red-600" onClick={() => void clear(s)}>
                        Empty
                      </button>
                    )}
                  </div>
                  {note?.slot === s.id && <div className={`text-xs ${note.bad ? 'text-red-600' : 'text-gray-500'}`}>{note.text}</div>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
