'use client'

/**
 * Home-screen style grid of app icons. Hover an icon for its description;
 * drag icons to rearrange them, or hit Shuffle. The order is remembered in
 * this browser.
 *
 * Edit tiles turns every tile into a button that opens its editor: your own
 * name, caption, description, glyph, picture and colour, kept per account.
 * New placeholder adds a tile for an app that doesn't exist yet; it can be
 * given a link later. What an app shows live (Scatterbrain's current work, a
 * cover picture, the count on the corner) still wins over your edits.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  DndContext, closestCenter, PointerSensor, TouchSensor, KeyboardSensor,
  useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Chassis, CsButton, isEmoji, keyFor } from './home/Cassette'

type Live = Partial<Pick<AppTile, 'title' | 'subtitle' | 'description' | 'image'>>

export interface AppTile {
  href: string
  title: string
  subtitle: string
  description: string
  glyph?: string
  /** Picture that fills the whole tile, used instead of a glyph */
  image?: string
  /** Tailwind gradient classes for the icon tile */
  tile: string
  /** The item you were last on, under the name. */
  caption?: string
  /** How many things are waiting, on the icon's corner. */
  badge?: number
  /** Where a tile not built into janki gets its caption and badge (same site, returns { caption?, badge?, image? }). */
  extrasUrl?: string
  /** What the app shows right now (its current work), over the tile's own wording and over your edits. */
  live?: Live
}

/** One row of janki.home_tiles, as the page hands it over. Null keeps the app's own. */
export interface TileEdit {
  href: string
  title: string | null
  subtitle: string | null
  description: string | null
  glyph: string | null
  image: string | null
  tile: string | null
  link: string | null
  placeholder: boolean
}

/** The colours a tile can have. Written out in full so Tailwind builds them. */
const COLOURS = [
  'from-amber-300 to-orange-500', 'from-amber-400 to-orange-700', 'from-amber-500 to-stone-700',
  'from-red-400 to-red-700', 'from-rose-400 to-rose-700', 'from-pink-400 to-pink-700',
  'from-fuchsia-400 to-purple-700', 'from-violet-400 to-violet-700', 'from-indigo-400 to-indigo-700',
  'from-blue-400 to-indigo-600', 'from-sky-400 to-sky-700', 'from-teal-400 to-teal-700',
  'from-emerald-400 to-emerald-700', 'from-green-400 to-green-700', 'from-slate-300 to-slate-500',
  'from-gray-600 to-gray-900',
]

const PLACEHOLDER: Omit<AppTile, 'href'> = {
  title: 'New app',
  subtitle: 'Placeholder',
  description: 'An app still to be made.',
  glyph: '🧩',
  tile: 'from-slate-300 to-slate-500',
}

const isPlaceholder = (href: string) => href.startsWith('placeholder:')

/** The tile as you see it: the app's own, then your edits, then what it shows live. */
function withEdit(app: AppTile, e: TileEdit | undefined): AppTile & { link?: string } {
  if (!e) return app
  const pick = <K extends keyof AppTile>(k: K, v: AppTile[K] | null) => (v == null || v === '' ? {} : { [k]: v })
  return {
    ...app,
    ...pick('title', e.title), ...pick('subtitle', e.subtitle), ...pick('description', e.description),
    ...pick('glyph', e.glyph), ...pick('tile', e.tile),
    // Your picture replaces a glyph; a glyph of yours replaces the app's picture.
    ...(e.image ? { image: e.image } : e.glyph ? { image: undefined } : {}),
    link: e.link ?? undefined,
  }
}

const STORAGE_KEY = 'janki:home-order'

function loadOrder(apps: AppTile[]): AppTile[] {
  try {
    const saved: string[] = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    const byHref = new Map(apps.map(a => [a.href, a]))
    const ordered = saved.flatMap(h => byHref.get(h) ?? [])
    // Apps added since the order was saved go on the end
    return [...ordered, ...apps.filter(a => !saved.includes(a.href))]
  } catch {
    return apps
  }
}

function saveOrder(apps: AppTile[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(apps.map(a => a.href))) } catch {}
}

const NO_EDITS: TileEdit[] = []

export default function AppGrid({ apps: given, edits: initialEdits = NO_EDITS, cassette = false, lead }: {
  apps: AppTile[]
  /** What sits in the toolbar row before the edit and shuffle buttons (the home screen's capture box). */
  lead?: React.ReactNode
  edits?: TileEdit[]
  /** The Cassette theme (Settings → Appearance) draws the grid as a device. */
  cassette?: boolean
}) {
  const router = useRouter()
  const [edits, setEdits] = useState<TileEdit[]>(initialEdits)
  useEffect(() => setEdits(initialEdits), [initialEdits])
  const editOf = useMemo(() => new Map(edits.map((e) => [e.href, e])), [edits])

  // The built-in apps, then your placeholders.
  const initial = useMemo(
    () => [...given, ...edits.filter((e) => e.placeholder).map((e) => ({ href: e.href, ...PLACEHOLDER }))],
    [given, edits],
  )
  const [apps, setApps] = useState(initial)
  // A drag ends with a click on the link underneath; swallow it
  const justDragged = useRef(false)
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => { setApps(loadOrder(initial)) }, [initial])

  // Counts and last items, once the grid is up: from /api/dashboard, and again when you come back to the tab.
  const [extras, setExtras] = useState<Record<string, Partial<AppTile>>>({})
  useEffect(() => {
    let live = true
    const own = given.filter((a) => a.extrasUrl?.startsWith('/'))
    const load = () => {
      fetch('/api/dashboard').then((r) => (r.ok ? r.json() : {})).then((x) => { if (live) setExtras((e) => ({ ...e, ...x })) }).catch(() => undefined)
      for (const a of own) {
        fetch(a.extrasUrl!).then((r) => (r.ok ? r.json() : null)).then((x) => { if (live && x) setExtras((e) => ({ ...e, [a.href]: x })) }).catch(() => undefined)
      }
    }
    void load()
    const again = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', again)
    return () => { live = false; document.removeEventListener('visibilitychange', again) }
  }, [given])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const update = (next: AppTile[]) => { setApps(next); saveOrder(next) }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    justDragged.current = true
    setTimeout(() => { justDragged.current = false }, 0)
    if (!over || active.id === over.id) return
    const from = apps.findIndex(a => a.href === active.id)
    const to = apps.findIndex(a => a.href === over.id)
    update(arrayMove(apps, from, to))
  }

  const shuffle = () => {
    const next = [...apps]
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[next[i], next[j]] = [next[j], next[i]]
    }
    update(next)
  }

  const addPlaceholder = async () => {
    const res = await fetch('/api/home/tiles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    const body = await res.json().catch(() => ({}))
    if (!res.ok || !body.tile) { alert(body.error ?? 'Could not make a placeholder'); return }
    setEdits((l) => [...l, body.tile])
    setOpen(body.tile.href)
  }

  /** What a tile as shown is: the app, your edit, then the live parts and the extras. */
  const shown = (app: AppTile) => {
    const t = withEdit(app, editOf.get(app.href))
    const x = extras[app.href]
    return { ...t, ...app.live, ...x, image: x?.image ?? app.live?.image ?? t.image }
  }

  const clickTile = (app: AppTile & { link?: string }, e: React.MouseEvent) => {
    if (justDragged.current) { e.preventDefault(); return }
    if (editing) { e.preventDefault(); setOpen(app.href); return }
    if (isPlaceholder(app.href)) {
      e.preventDefault()
      if (!app.link) setOpen(app.href)
      else if (app.link.startsWith('/')) router.push(app.link)
      else window.open(app.link, '_blank', 'noopener')
    }
  }

  const openApp = open ? apps.find((a) => a.href === open) : undefined

  const grid = (
    <DndContext id="home-grid" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={apps.map(a => a.href)} strategy={rectSortingStrategy}>
        <div className={cassette
          ? 'grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))] gap-x-1 sm:gap-x-3 gap-y-5'
          : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-6 gap-y-10'}>
          {apps.map((app, i) => (
            <Icon key={app.href} app={shown(app)} index={i + 1} cassette={cassette} editing={editing} onClick={clickTile} />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  )

  const hint = editing ? 'Click a tile to change its name, picture or colour.' : 'Drag icons to rearrange them.'

  return (
    <div>
      {cassette && lead && <div className="mb-4">{lead}</div>}
      {cassette ? (
        <Chassis
          count={apps.length}
          waiting={apps.reduce((n, a) => n + (shown(a).badge ?? 0), 0)}
          controls={<>
            {editing && <CsButton onClick={() => void addPlaceholder()}>+ new</CsButton>}
            <CsButton on={editing} onClick={() => setEditing((v) => !v)}>{editing ? 'done' : 'edit'}</CsButton>
            <CsButton onClick={shuffle}>shuffle</CsButton>
          </>}
        >
          {grid}
          {editing && (
            <p className="mt-6 text-center font-mono text-[10px] uppercase tracking-[0.25em] text-[#77766F]">select a key to relabel it</p>
          )}
        </Chassis>
      ) : (
        <>
          <div className="flex items-start gap-2 mb-4">
            <div className="flex-1 min-w-0">{lead}</div>
            {editing && (
              <button onClick={() => void addPlaceholder()} title="New placeholder tile" aria-label="New placeholder tile"
                className="text-base leading-none text-gray-500 hover:text-gray-900 px-2.5 py-1.5 rounded-full border border-gray-200 hover:border-gray-400 transition-colors">
                ＋
              </button>
            )}
            <button onClick={() => setEditing((v) => !v)} aria-pressed={editing}
              title={editing ? 'Done editing tiles' : 'Edit tiles'} aria-label={editing ? 'Done editing tiles' : 'Edit tiles'}
              className={`text-base leading-none px-2.5 py-1.5 rounded-full border transition-colors ${editing ? 'border-sky-600 bg-sky-50 text-sky-900' : 'text-gray-500 hover:text-gray-900 border-gray-200 hover:border-gray-400'}`}>
              {editing ? '✓' : '✎'}
            </button>
            <button onClick={shuffle} title="Shuffle" aria-label="Shuffle"
              className="text-base leading-none text-gray-500 hover:text-gray-900 px-2.5 py-1.5 rounded-full border border-gray-200 hover:border-gray-400 transition-colors">
              🔀
            </button>
          </div>
          {grid}
          <p className="mt-10 text-center text-xs text-gray-400">{hint}</p>
        </>
      )}

      {openApp && (
        <TileEditor
          key={openApp.href}
          app={isPlaceholder(openApp.href) ? { ...openApp, ...PLACEHOLDER } : openApp}
          live={openApp.live}
          edit={editOf.get(openApp.href)}
          onClose={() => setOpen(null)}
          onSaved={(row) => setEdits((l) => [...l.filter((e) => e.href !== row.href), row])}
          onForgot={(href) => setEdits((l) => l.filter((e) => e.href !== href))}
        />
      )}
    </div>
  )
}

function Icon({ app, index, cassette, editing, onClick }: {
  app: AppTile & { link?: string }
  index: number
  cassette: boolean
  editing: boolean
  onClick: (app: AppTile & { link?: string }, e: React.MouseEvent) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: app.href })
  const placeholder = isPlaceholder(app.href)

  if (cassette) {
    const k = keyFor(app.tile, app.href)
    return (
      <div
        ref={setNodeRef}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        className={`group relative flex justify-center ${isDragging ? 'z-20' : 'hover:z-10'}`}
        {...attributes}
        {...listeners}
      >
        <Link
          href={placeholder ? (app.link ?? '#') : app.href}
          draggable={false}
          onClick={e => onClick(app, e)}
          className="flex flex-col items-center gap-2 w-[5.5rem] sm:w-[6.5rem] touch-manipulation"
        >
          <span
            style={{ background: k.bg, color: k.ink, ['--edge' as string]: k.edge }}
            className={`cs-key relative flex items-center justify-center w-[4.75rem] h-[4.75rem] sm:w-20 sm:h-20 rounded-[12px] pb-1.5 text-[2rem] font-bold select-none ${isDragging ? 'scale-105' : ''} ${placeholder && !app.link ? 'opacity-60 outline outline-2 outline-dashed outline-[#8E8E89] outline-offset-2' : ''}`}
          >
            {app.image
              ? <img src={app.image} alt="" draggable={false} className="absolute left-[7px] top-[7px] rounded-[8px] object-cover" style={{ width: 'calc(100% - 14px)', height: 'calc(100% - 20px)' }} />
              : <span className={app.glyph && isEmoji(app.glyph) ? 'cs-ink' : 'font-mono tracking-tight'}>{app.glyph}</span>}
            {k.dot && !app.image ? <span aria-hidden className="absolute left-2.5 top-2.5 h-2 w-2 rounded-full" style={{ background: k.dot }} /> : null}
            {editing ? (
              <span aria-hidden className="absolute -left-2 -top-2 flex h-6 w-6 items-center justify-center rounded-[5px] bg-[#1D1D1B] font-mono text-xs text-white">✎</span>
            ) : null}
            {app.badge ? (
              <span aria-label={`${app.badge} waiting`}
                className="cs-led absolute -right-2 -top-2 flex h-6 min-w-6 items-center justify-center rounded-[5px] px-1.5 font-mono text-[11px] font-semibold">
                {app.badge > 99 ? '99+' : app.badge}
              </span>
            ) : null}
          </span>
          <span className="flex w-full flex-col items-center font-mono uppercase">
            <span className="w-full truncate text-center text-[11px] tracking-[0.12em] text-[#1D1D1B]">
              <span className="text-[#D7261E]">{String(index).padStart(2, '0')}</span> {app.title}
            </span>
            {app.caption && <span className="mt-0.5 w-full truncate text-center text-[10px] tracking-[0.08em] text-[#77766F]" title={app.caption}>{app.caption}</span>}
          </span>
        </Link>

        {!isDragging && !editing && (
          <div className="pointer-events-none absolute top-full mt-2 w-60 z-10 rounded-[8px] bg-[#14160F] px-3 py-2.5 text-left font-mono shadow-lg opacity-0 translate-y-1 transition-all group-hover:opacity-100 group-hover:translate-y-0 group-hover:delay-300">
            <div className="text-[10px] uppercase tracking-[0.2em] text-[#F2B705] mb-1">{app.subtitle}</div>
            <p className="text-[11px] leading-relaxed text-[#E8E6DE]">{app.description}</p>
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`group relative flex justify-center ${isDragging ? 'z-20' : 'hover:z-10'}`}
      {...attributes}
      {...listeners}
    >
      <Link
        href={placeholder ? (app.link ?? '#') : app.href}
        draggable={false}
        onClick={e => onClick(app, e)}
        className="flex flex-col items-center gap-3 w-36 touch-manipulation"
      >
        <span
          className={`relative flex items-center justify-center w-32 h-32 rounded-[34px] bg-gradient-to-br shadow-lg text-6xl font-bold text-white transition-transform group-hover:scale-105 select-none ${app.tile} ${isDragging ? 'scale-110 shadow-xl' : ''} ${placeholder && !app.link ? 'opacity-70 border-2 border-dashed border-white/80' : ''}`}
        >
          {app.image
            ? <img src={app.image} alt="" draggable={false} className="w-full h-full rounded-[34px] object-cover" />
            : app.glyph}
          {editing ? (
            <span aria-hidden className="absolute -left-2 -top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white text-base text-gray-700 shadow ring-1 ring-gray-200">✎</span>
          ) : null}
          {app.badge ? (
            <span aria-label={`${app.badge} waiting`}
              className="absolute -right-2 -top-2 flex h-8 min-w-8 items-center justify-center rounded-full bg-red-600 px-2 text-sm font-semibold text-white shadow ring-2 ring-white">
              {app.badge > 99 ? '99+' : app.badge}
            </span>
          ) : null}
        </span>
        <span className="flex w-36 flex-col items-center">
          <span className="text-base font-medium text-gray-800 text-center leading-tight">{app.title}</span>
          {app.caption && <span className="mt-0.5 w-full truncate text-center text-xs text-gray-500" title={app.caption}>{app.caption}</span>}
        </span>
      </Link>

      {/* Tooltip */}
      {!isDragging && !editing && (
        <div className="pointer-events-none absolute top-full mt-2 w-64 z-10 rounded-xl bg-gray-900 px-3 py-2.5 text-left shadow-lg opacity-0 translate-y-1 transition-all group-hover:opacity-100 group-hover:translate-y-0 group-hover:delay-300">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1">{app.subtitle}</div>
          <p className="text-xs leading-relaxed text-gray-100">{app.description}</p>
        </div>
      )}
    </div>
  )
}

/** A picture from your computer, shrunk to a tile's size so it can be kept with the tile. */
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const size = 256
      const c = document.createElement('canvas')
      c.width = size; c.height = size
      const g = c.getContext('2d')!
      // Cover the square, as the tile shows it.
      const s = Math.max(size / img.width, size / img.height)
      const w = img.width * s, h = img.height * s
      g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
      URL.revokeObjectURL(url)
      const webp = c.toDataURL('image/webp', 0.85)
      resolve(webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png'))
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture')) }
    img.src = url
  })
}

function TileEditor({ app, live, edit, onClose, onSaved, onForgot }: {
  /** The tile without your edits. */
  app: AppTile
  live?: Live
  edit?: TileEdit
  onClose: () => void
  onSaved: (row: TileEdit) => void
  onForgot: (href: string) => void
}) {
  const placeholder = isPlaceholder(app.href)
  const [title, setTitle] = useState(edit?.title ?? '')
  const [subtitle, setSubtitle] = useState(edit?.subtitle ?? '')
  const [description, setDescription] = useState(edit?.description ?? '')
  const [glyph, setGlyph] = useState(edit?.glyph ?? '')
  const [image, setImage] = useState(edit?.image ?? '')
  const [tile, setTile] = useState(edit?.tile ?? '')
  const [link, setLink] = useState(edit?.link ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const preview = withEdit(app, { href: app.href, title, subtitle, description, glyph, image, tile, link, placeholder })

  const save = async () => {
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/home/tiles', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ href: app.href, title, subtitle, description, glyph, image, tile, link: placeholder ? link : null }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'Could not save')
      onSaved(body.tile)
      onClose()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const forget = async () => {
    if (placeholder && !confirm(`Delete the placeholder “${preview.title}”?`)) return
    setBusy(true)
    const res = await fetch(`/api/home/tiles?href=${encodeURIComponent(app.href)}`, { method: 'DELETE' })
    setBusy(false)
    if (!res.ok) { setError('Could not do that'); return }
    onForgot(app.href)
    onClose()
  }

  const field = 'w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm focus:border-sky-500 focus:outline-none'
  const label = 'block text-xs font-medium text-gray-600 mb-1'
  const liveNote = (k: keyof Live) => live?.[k] ? <span className="ml-1 font-normal text-gray-400">(the app shows “{String(live[k]).slice(0, 40)}” while it has one)</span> : null

  return (
    <div role="dialog" aria-label={`Edit ${preview.title}`} className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 pt-[8vh]" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center gap-4">
          <span className={`flex h-20 w-20 shrink-0 items-center justify-center rounded-[22px] bg-gradient-to-br text-4xl font-bold text-white shadow ${preview.tile}`}>
            {preview.image ? <img src={preview.image} alt="" className="h-full w-full rounded-[22px] object-cover" /> : preview.glyph}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-gray-900">{preview.title}</h2>
            <p className="text-xs text-gray-500">{placeholder ? 'Placeholder tile' : `Opens ${app.href}`} · empty fields keep the app&apos;s own</p>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className={label}>Name {liveNote('title')}</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={app.title} className={field} autoFocus />
          </div>
          <div>
            <label className={label}>Caption over the description {liveNote('subtitle')}</label>
            <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder={app.subtitle} className={field} />
          </div>
          <div>
            <label className={label}>Description (on hover)</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={app.description} rows={3} className={field} />
          </div>
          <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3">
            <div>
              <label className={label}>Glyph</label>
              <input value={glyph} onChange={(e) => setGlyph(e.target.value)} placeholder={app.glyph ?? ''} maxLength={8} className={`${field} text-center text-lg`} />
            </div>
            <div>
              <label className={label}>Picture {liveNote('image')}</label>
              <div className="flex gap-1.5">
                <input value={image.startsWith('data:') ? '(uploaded picture)' : image} readOnly={image.startsWith('data:')}
                  onChange={(e) => setImage(e.target.value)} placeholder="https://… or /path" className={`${field} min-w-0 flex-1`} />
                <label className="cursor-pointer rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm text-gray-700 hover:bg-gray-50">
                  Upload
                  <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    try { setImage(await shrink(f)) } catch (err) { setError((err as Error).message) }
                    e.target.value = ''
                  }} />
                </label>
                {image && <button onClick={() => setImage('')} className="rounded-lg px-2 text-sm text-gray-500 hover:text-red-700" aria-label="Remove the picture">✕</button>}
              </div>
            </div>
          </div>
          <div>
            <label className={label}>Colour</label>
            <div className="flex flex-wrap gap-1.5">
              {COLOURS.map((c) => (
                <button key={c} onClick={() => setTile(c === app.tile ? '' : c)} aria-label={c} aria-pressed={preview.tile === c}
                  className={`h-7 w-7 rounded-lg bg-gradient-to-br ${c} ${preview.tile === c ? 'ring-2 ring-sky-600 ring-offset-2' : ''}`} />
              ))}
            </div>
          </div>
          {placeholder && (
            <div>
              <label className={label}>Link (optional): where the tile goes once the app exists</label>
              <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="/myapp or https://…" className={field} />
            </div>
          )}
        </div>

        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

        <div className="mt-5 flex items-center gap-2">
          {(edit || placeholder) && (
            <button onClick={() => void forget()} disabled={busy} className="text-sm text-gray-500 hover:text-red-700 disabled:opacity-50">
              {placeholder ? 'Delete placeholder' : 'Back to the app’s own'}
            </button>
          )}
          <button onClick={onClose} className="ml-auto rounded-lg px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">Cancel</button>
          <button onClick={() => void save()} disabled={busy} className="rounded-lg bg-sky-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50">
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
