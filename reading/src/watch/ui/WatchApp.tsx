'use client'
/**
 * Dude Watches: movies and series of your own, shelf by shelf, in posters.
 *
 *   Watching · Want to watch · Watched (by year and month) · Dropped · All
 *
 * Add one by searching IMDb and TVmaze or pasting a link (IMDb, Letterboxd,
 * YouTube, a review), or import the watch list you keep. Open one for its
 * details and every time you watched it. Narrow by kind, or by a tag.
 *
 * Keys: / search, a add, Esc close.
 */
import { useEffect, useMemo, useState } from 'react'
import type { TitleSummary, TitleView } from '../store'
import AddTitle from './AddTitle'
import ImportList from './ImportList'
import TitlePanel from './TitlePanel'
import { api, btn, field, KIND_LABEL, Modal, Poster, primary, Stars, STATUS_LABEL, years, type Status } from './bits'

export type WatchAppProps = { titles: TitleSummary[]; canParse: boolean }

type Shelf = Status | 'all' | 'uncategorized'
const SHELVES: Shelf[] = ['watching', 'want', 'watched', 'dropped', 'all', 'uncategorized']
type KindFilter = 'all' | 'movies' | 'series' | 'other'
const KIND_FILTERS: [KindFilter, string][] = [['all', 'Everything'], ['movies', 'Movies'], ['series', 'Series'], ['other', 'Specials & videos']]
const kindOk = (t: TitleSummary, k: KindFilter) =>
  k === 'all' || (k === 'movies' ? t.kind === 'movie' : k === 'series' ? t.kind === 'series' || t.kind === 'mini' : !['movie', 'series', 'mini'].includes(t.kind))

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const shelfOf = (t: TitleSummary): Status | null => t.latest?.status ?? null
const dateOf = (t: TitleSummary) => t.latest?.finishedOn ?? t.latest?.startedOn ?? t.addedAt.slice(0, 10)
const unsettled = (t: TitleSummary) => !t.poster
const typing = (el: EventTarget | null) => { const x = el as HTMLElement | null; return !!x && (/^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName) || x.isContentEditable) }
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

function Card({ t, onOpen }: { t: TitleSummary; onOpen: () => void }) {
  const w = t.latest
  return (
    <li>
      <button onClick={onOpen} className="group block w-full text-left">
        <Poster t={t} className="transition group-hover:-translate-y-0.5 group-hover:shadow-md" />
        <span className="mt-1.5 line-clamp-2 block text-[13px] font-medium leading-tight text-gray-900">{t.title}</span>
        <span className="line-clamp-1 block text-[11px] text-gray-500">{[years(t), t.kind !== 'movie' && KIND_LABEL[t.kind]].filter(Boolean).join(' · ')}</span>
        <span className="mt-0.5 flex items-center gap-1 text-[11px] text-gray-500">
          {w?.rating != null && <Stars value={w.rating} size="text-[11px]" />}
          {w?.season != null && <span>S{w.season}</span>}
          {t.watches.filter((x) => x.status === 'watched').length > 1 && <span title="Watched more than once">↻</span>}
          {t.recommendedBy && <span className="truncate" title={`Recommended by ${t.recommendedBy}`}>via {t.recommendedBy}</span>}
        </span>
      </button>
    </li>
  )
}

const grid = 'grid grid-cols-3 gap-x-4 gap-y-5 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8'

export default function WatchApp({ titles: initial, canParse }: WatchAppProps) {
  const [titles, setTitles] = useState(initial)
  const [shelf, setShelf] = useState<Shelf>(() => (initial.some((t) => shelfOf(t) === 'watching') ? 'watching' : 'want'))
  const [kind, setKind] = useState<KindFilter>('all')
  const [tag, setTag] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [note, setNote] = useState('')

  const reload = async () => setTitles((await api<{ titles: TitleSummary[] }>('titles')).titles)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || open || adding || importing) return
      if (e.key === '/') { e.preventDefault(); document.getElementById('watch-search')?.focus() }
      if (e.key === 'a') { e.preventDefault(); setAdding(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, adding, importing])

  const pool = useMemo(() => titles.filter((t) => kindOk(t, kind) && (!tag || t.tags.includes(tag))), [titles, kind, tag])

  const counts = useMemo(() => {
    const c: Record<Shelf, number> = { watching: 0, want: 0, watched: 0, dropped: 0, all: pool.length, uncategorized: 0 }
    for (const t of pool) { const s = shelfOf(t); if (s) c[s]++; if (unsettled(t)) c.uncategorized++ }
    return c
  }, [pool])

  const tags = useMemo(() => {
    const n = new Map<string, number>()
    for (const t of titles) for (const x of t.tags) n.set(x, (n.get(x) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [titles])

  const thisYear = new Date().getFullYear()
  const seenThisYear = useMemo(() => titles.reduce((n, t) => n + t.watches.filter((w) => w.status === 'watched' && w.finishedOn?.startsWith(String(thisYear))).length, 0), [titles, thisYear])

  const shown = useMemo(() => {
    const needle = fold(q.trim())
    const list = needle
      ? pool.filter((t) => fold(`${t.title} ${t.people.join(' ')} ${t.recommendedBy} ${t.tags.join(' ')} ${t.genres.join(' ')} ${t.watches.map((w) => w.notes).join(' ')}`).includes(needle))
      : pool.filter((t) => shelf === 'all' || (shelf === 'uncategorized' ? unsettled(t) : shelfOf(t) === shelf))
    return [...list].sort((a, b) => (shelf === 'want' && !needle ? b.addedAt.localeCompare(a.addedAt) : dateOf(b).localeCompare(dateOf(a)) || b.addedAt.localeCompare(a.addedAt)))
  }, [pool, shelf, q])

  const groups = useMemo(() => {
    if (shelf !== 'watched' || q.trim()) return null
    const ys = new Map<string, Map<string, TitleSummary[]>>()
    for (const t of shown) {
      const w = t.latest!
      const y = w.finishedOn?.slice(0, 4) ?? 'When unknown'
      const m = w.finishedOn && w.precision !== 'year' ? w.finishedOn.slice(5, 7) : ''
      if (!ys.has(y)) ys.set(y, new Map())
      const ms = ys.get(y)!
      ms.set(m, [...(ms.get(m) ?? []), t])
    }
    return [...ys.entries()]
  }, [shown, shelf, q])

  const changed = (v: TitleView) => setTitles((ts) => {
    const { description: _d, sourceRef: _r, orgId: _o, ...summary } = v
    return ts.some((t) => t.id === v.id) ? ts.map((t) => (t.id === v.id ? summary : t)) : [summary, ...ts]
  })

  return (
    <div className="mx-auto max-w-7xl px-4 py-5">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Dude Watches</h1>
        <a href="/reading/books" className="text-xs text-gray-500 underline hover:text-gray-800">Dude Reads</a>
        <span className="text-xs text-gray-500">{seenThisYear} watched in {thisYear}</span>
        <span className="ml-auto flex flex-wrap gap-2">
          <button className={btn} onClick={() => setImporting(true)}>Import a list…</button>
          <button className={primary} onClick={() => setAdding(true)}>+ Add a title</button>
        </span>
      </header>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span role="group" aria-label="Shelf" className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-0.5">
          {SHELVES.map((s) => (
            <button key={s} onClick={() => { setShelf(s); setQ('') }} aria-pressed={shelf === s && !q}
              className={`rounded-md px-2.5 py-1 text-xs ${shelf === s && !q ? 'bg-gray-800 text-white' : 'text-gray-600 hover:text-gray-900'}`}>
              {s === 'all' ? 'All' : s === 'uncategorized' ? 'No poster' : STATUS_LABEL[s]}{counts[s] ? ` ${counts[s]}` : ''}
            </button>
          ))}
        </span>
        <span role="group" aria-label="Kind" className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-0.5">
          {KIND_FILTERS.map(([k, label]) => (
            <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k}
              className={`rounded-md px-2.5 py-1 text-xs ${kind === k ? 'bg-amber-700 text-white' : 'text-gray-600 hover:text-gray-900'}`}>{label}</button>
          ))}
        </span>
        <input id="watch-search" className={`${field} max-w-xs`} placeholder="Search titles, people, notes  /" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur() } }} />
        {note && <span className="text-xs text-emerald-700">{note}</span>}
      </div>
      {tags.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-1.5">
          {tags.map(([x, n]) => (
            <button key={x} onClick={() => setTag(tag === x ? null : x)} aria-pressed={tag === x}
              className={`rounded-full px-2 py-0.5 text-[11px] ${tag === x ? 'bg-amber-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-amber-100'}`}>{x} {n}</button>
          ))}
          {tag && <button className="text-[11px] text-gray-500 underline" onClick={() => setTag(null)}>clear</button>}
        </div>
      )}
      {shelf === 'uncategorized' && !q && shown.length > 0 && (
        <p className="mb-4 text-xs text-gray-500">No poster yet. Open one and use Find it, Find another, Upload, or paste a picture: it leaves this tab once it has one.</p>
      )}

      {shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 p-10 text-center text-sm text-gray-500">
          {q ? `Nothing matches “${q}”.` : titles.length === 0
            ? <>Nothing yet. <button className="underline" onClick={() => setAdding(true)}>Add something</button>, or <button className="underline" onClick={() => setImporting(true)}>import the watch list you keep</button>.</>
            : shelf === 'uncategorized' ? 'Every title has a poster.' : `Nothing on ${STATUS_LABEL[shelf as Status] ?? 'this shelf'}${kind !== 'all' || tag ? ' with these filters' : ''}.`}
        </div>
      ) : groups ? (
        <div className="space-y-8">
          {groups.map(([y, months]) => (
            <section key={y}>
              <h2 className="mb-3 border-b border-gray-200 pb-1 text-lg font-semibold text-gray-900">
                {y} <span className="text-sm font-normal text-gray-500">{[...months.values()].reduce((n, l) => n + l.length, 0)} watched</span>
              </h2>
              <div className="space-y-5">
                {[...months.entries()].map(([m, list]) => (
                  <div key={m}>
                    {(m || months.size > 1) && <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">{m ? MONTHS[Number(m) - 1] : 'Month unknown'} · {list.length}</h3>}
                    <ul className={grid}>{list.map((t) => <Card key={t.id} t={t} onOpen={() => setOpen(t.id)} />)}</ul>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <ul className={grid}>{shown.map((t) => <Card key={t.id} t={t} onOpen={() => setOpen(t.id)} />)}</ul>
      )}

      {open && <TitlePanel id={open} onClose={() => setOpen(null)} onChanged={changed}
        onTag={(x) => { setOpen(null); setTag(x); setShelf('all'); setQ('') }}
        onRemoved={(id) => { setOpen(null); setTitles((ts) => ts.filter((t) => t.id !== id)) }} />}

      {adding && (
        <Modal title="Add something to watch" onClose={() => setAdding(false)} wide>
          <AddTitle onCancel={() => setAdding(false)} onAdded={({ title, existed }) => {
            setAdding(false); changed(title)
            const s = title.latest?.status
            if (s) setShelf(s)
            setNote(existed ? `“${title.title}” was already here: added to it.` : `Added “${title.title}”.`)
          }} />
        </Modal>
      )}

      {importing && (
        <Modal title="Import a watch list" onClose={() => { setImporting(false); reload().catch(() => undefined) }} wide>
          <ImportList canParse={canParse} onCancel={() => { setImporting(false); reload().catch(() => undefined) }}
            onDone={(n) => { setNote(`Imported ${n} titles.`); setShelf('want'); reload().catch(() => undefined) }} />
        </Modal>
      )}
    </div>
  )
}
