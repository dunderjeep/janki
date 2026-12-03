'use client'
/**
 * Adding something to watch: type a name or paste a link (IMDb, Letterboxd,
 * a review, a trailer on YouTube), pick the right match by its poster, say
 * whether it is watched, being watched or wanted, and save. Or type it in.
 */
import { useEffect, useRef, useState } from 'react'
import type { AddResult, Precision } from '../store'
import { api, btn, CandidatePoster, field, isSeries, KIND_LABEL, msg, primary, SOURCE_LABEL, Stars, STATUS_LABEL, today, WhenInput, years, type Candidate, type Kind, type Status } from './bits'
import { Board } from '../../books/ui/bits'

type Lookup = { candidates: Candidate[]; failed: string[]; title?: string }

const isLink = (s: string) => /^https?:\/\//i.test(s.trim())

export function CandidateSearch({ initial = '', onPick, pickLabel = 'Pick', onLink }: { initial?: string; onPick: (c: Candidate) => void; pickLabel?: string; onLink?: (url: string | null, title: string) => void }) {
  const [q, setQ] = useState(initial)
  const [res, setRes] = useState<Lookup | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)
  useEffect(() => {
    const query = q.trim()
    if (query.length < 2) { setRes(null); return }
    const n = ++seq.current
    const t = setTimeout(async () => {
      setBusy(true); setError('')
      try {
        const r = await api<Lookup>(`lookup?q=${encodeURIComponent(query)}`)
        if (n === seq.current) { setRes(r); onLink?.(isLink(query) ? query : null, r.title ?? query) }
      } catch (e) { if (n === seq.current) setError(msg(e)) } finally { if (n === seq.current) setBusy(false) }
    }, isLink(query) ? 50 : 350)
    return () => clearTimeout(t)
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <input autoFocus className={field} placeholder="A title, an IMDb id, or paste a link (IMDb, Letterboxd, YouTube, a review…)" value={q}
        onChange={(e) => setQ(e.target.value)} />
      <p className="mt-1 h-4 text-[11px] text-gray-500">
        {busy ? (isLink(q) ? 'Reading the link…' : 'Searching IMDb and TVmaze…') : error || (res?.failed.length ? `${res.failed.join(' and ')} did not answer.` : res && !res.candidates.length ? 'Nothing found. Type it in instead.' : res?.title && isLink(q) ? `The link is about “${res.title}”.` : '')}
      </p>
      {res && res.candidates.length > 0 && (
        <ul className="mt-2 grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
          {res.candidates.map((c) => (
            <li key={`${c.source}:${c.ref}`}>
              <button onClick={() => onPick(c)} className="group block w-full text-left" title={`${pickLabel}: ${c.title}`}>
                <CandidatePoster c={c} className="transition group-hover:ring-2 group-hover:ring-amber-500" />
                <span className="mt-1 line-clamp-2 block text-xs font-medium leading-tight text-gray-900">{c.title}</span>
                <span className="line-clamp-1 block text-[11px] text-gray-500">{c.people.slice(0, 2).join(', ')}</span>
                <span className="block text-[10px] text-gray-400">{[years(c), KIND_LABEL[c.kind], SOURCE_LABEL[c.source]].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export type FirstWatch = { status: Status; finishedOn: string | null; precision: Precision; startedOn: string | null; rating: number | null; venue: string; season: string; notes: string }

export function WatchForm({ w, set, kind }: { w: FirstWatch; set: (p: Partial<FirstWatch>) => void; kind: Kind }) {
  return (
    <div className="space-y-2">
      <span role="group" aria-label="Shelf" className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-0.5">
        {(['want', 'watching', 'watched', 'dropped'] as Status[]).map((s) => (
          <button key={s} type="button" onClick={() => set({ status: s })} aria-pressed={w.status === s}
            className={`rounded-md px-2.5 py-0.5 text-xs ${w.status === s ? 'bg-gray-800 text-white' : 'text-gray-600 hover:text-gray-900'}`}>{STATUS_LABEL[s]}</button>
        ))}
      </span>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-gray-600">
        {(w.status === 'watched' || w.status === 'dropped') && (
          <label className="flex items-center gap-1.5">{w.status === 'watched' ? 'Watched' : 'Stopped'}
            <WhenInput date={w.finishedOn} precision={w.precision} onChange={(finishedOn, precision) => set({ finishedOn, precision })} />
          </label>
        )}
        {w.status === 'watching' && (
          <label className="flex items-center gap-1.5">Started
            <input type="date" className={`${field} w-auto`} value={w.startedOn ?? ''} onChange={(e) => set({ startedOn: e.target.value || null })} />
          </label>
        )}
        {isSeries(kind) && (
          <label className="flex items-center gap-1.5">Season
            <input className={`${field} !w-14`} inputMode="numeric" value={w.season} onChange={(e) => set({ season: e.target.value.replace(/\D/g, '') })} />
          </label>
        )}
        {w.status !== 'want' && (
          <label className="flex items-center gap-1.5">Where
            <input className={`${field} !w-36`} placeholder="Cinema, Netflix…" value={w.venue} onChange={(e) => set({ venue: e.target.value })} />
          </label>
        )}
        {w.status !== 'want' && <span className="flex items-center gap-1.5">Rating <Stars value={w.rating} onChange={(rating) => set({ rating })} size="text-lg" /></span>}
      </div>
      <textarea className={`${field} min-h-16`} placeholder={w.status === 'want' ? 'Notes: what it is, why you want to see it' : 'Notes: what you thought'} value={w.notes} onChange={(e) => set({ notes: e.target.value })} />
    </div>
  )
}

export const newWatch = (): FirstWatch => ({ status: 'want', finishedOn: today(), precision: 'day', startedOn: today(), rating: null, venue: '', season: '', notes: '' })

export const watchBody = (w: FirstWatch) => ({
  status: w.status, rating: w.status === 'want' ? null : w.rating, notes: w.notes, venue: w.status === 'want' ? '' : w.venue,
  season: w.season ? Number(w.season) : null,
  finishedOn: w.status === 'watched' || w.status === 'dropped' ? w.finishedOn : null, precision: w.precision,
  startedOn: w.status === 'watching' ? w.startedOn : null,
})

export default function AddTitle({ onAdded, onCancel }: { onAdded: (r: AddResult) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState<Candidate | 'manual' | null>(null)
  const [manual, setManual] = useState({ title: '', kind: 'movie' as Kind, year: '' })
  const [link, setLink] = useState<{ url: string | null; title: string }>({ url: null, title: '' })
  const [extra, setExtra] = useState({ recommendedBy: '', tags: '' })
  const [watch, setWatch] = useState<FirstWatch>(newWatch)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    setBusy(true); setError('')
    try {
      const base = picked === 'manual'
        ? { title: manual.title, kind: manual.kind, year: /^\d{4}$/.test(manual.year) ? Number(manual.year) : null, link: link.url }
        : { candidate: picked }
      onAdded(await api<AddResult>('titles', 'POST', {
        ...base, recommendedBy: extra.recommendedBy, tags: extra.tags.split(',').map((t) => t.trim()).filter(Boolean), watch: watchBody(watch),
      }))
    } catch (e) { setError(msg(e)); setBusy(false) }
  }

  if (!picked) {
    return (
      <div>
        <CandidateSearch onPick={setPicked} onLink={(url, title) => setLink({ url, title })} />
        <div className="mt-4 flex justify-between">
          <button className={btn} onClick={() => { setManual((m) => ({ ...m, title: link.url ? link.title : m.title })); setPicked('manual') }}>Type it in instead</button>
          <button className={btn} onClick={onCancel}>Cancel</button>
        </div>
      </div>
    )
  }
  const kind = picked === 'manual' ? manual.kind : picked.kind
  return (
    <div>
      <div className="flex gap-4">
        <div className="w-28 shrink-0">
          {picked === 'manual' ? <Board title={manual.title || 'Untitled'} authors={[]} /> : <CandidatePoster c={picked} />}
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          {picked === 'manual' ? (
            <div className="grid gap-2 sm:grid-cols-[1fr_8rem_5rem]">
              <input autoFocus className={field} placeholder="Title" value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value })} />
              <select className={field} value={manual.kind} onChange={(e) => setManual({ ...manual, kind: e.target.value as Kind })}>
                {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
              <input className={field} placeholder="Year" inputMode="numeric" value={manual.year} onChange={(e) => setManual({ ...manual, year: e.target.value })} />
              {link.url && <p className="truncate text-[11px] text-gray-500 sm:col-span-3">Link kept: {link.url}</p>}
            </div>
          ) : (
            <div>
              <p className="font-serif text-lg font-semibold leading-snug text-gray-900">{picked.title}</p>
              <p className="text-sm text-gray-700">{picked.people.join(', ')}</p>
              <p className="text-xs text-gray-500">{[years(picked), KIND_LABEL[picked.kind], picked.seasons && `${picked.seasons} seasons`, SOURCE_LABEL[picked.source], picked.imdbId].filter(Boolean).join(' · ')}</p>
              {picked.description && <p className="mt-1 line-clamp-3 text-xs text-gray-600">{picked.description}</p>}
            </div>
          )}
          <WatchForm w={watch} set={(p) => setWatch((w) => ({ ...w, ...p }))} kind={kind} />
          <div className="grid gap-2 sm:grid-cols-2">
            <input className={`${field} text-xs`} placeholder="Recommended by" value={extra.recommendedBy} onChange={(e) => setExtra({ ...extra, recommendedBy: e.target.value })} />
            <input className={`${field} text-xs`} placeholder="Tags, split with commas (Horror, Video Nasties)" value={extra.tags} onChange={(e) => setExtra({ ...extra, tags: e.target.value })} />
          </div>
        </div>
      </div>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex justify-between">
        <button className={btn} onClick={() => setPicked(null)}>← Search again</button>
        <button className={primary} disabled={busy || (picked === 'manual' && !manual.title.trim())} onClick={save}>{busy ? 'Adding…' : 'Add'}</button>
      </div>
    </div>
  )
}
