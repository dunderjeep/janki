'use client'
/**
 * Adding a book: search the catalogues as you type, pick the right one (its
 * cover shows), say whether it is read, being read or wanted, and save. Or
 * type it in when no catalogue has it.
 */
import { useEffect, useRef, useState } from 'react'
import { api, Board, btn, CandidateCover, field, FORMAT_LABEL, msg, primary, SOURCE_LABEL, Stars, STATUS_LABEL, today, WhenInput, byline, type Candidate, type Format, type Precision, type Status } from './bits'
import type { AddResult } from '../store'

type Lookup = { candidates: Candidate[]; failed: string[] }

/** Searches as you type; each match a cover to pick. */
export function CandidateSearch({ initial = '', onPick, pickLabel = 'Pick' }: { initial?: string; onPick: (c: Candidate) => void; pickLabel?: string }) {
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
        if (n === seq.current) setRes(r)
      } catch (e) { if (n === seq.current) setError(msg(e)) } finally { if (n === seq.current) setBusy(false) }
    }, 400)
    return () => clearTimeout(t)
  }, [q])
  return (
    <div>
      <input autoFocus className={field} placeholder="Title, author, or ISBN" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="mt-1 h-4 text-[11px] text-gray-500">
        {busy ? 'Searching Open Library and Nasjonalbiblioteket…' : error || (res?.failed.length ? `${res.failed.join(' and ')} did not answer.` : res && !res.candidates.length ? 'No catalogue has it. Type it in instead.' : '')}
      </p>
      {res && res.candidates.length > 0 && (
        <ul className="mt-2 grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
          {res.candidates.map((c) => (
            <li key={`${c.source}:${c.ref}`}>
              <button onClick={() => onPick(c)} className="group block w-full text-left" title={`${pickLabel}: ${c.title}`}>
                <CandidateCover c={c} className="transition group-hover:ring-2 group-hover:ring-amber-500" />
                <span className="mt-1 line-clamp-2 block text-xs font-medium leading-tight text-gray-900">{c.title}</span>
                <span className="line-clamp-1 block text-[11px] text-gray-500">{byline(c.authors)}</span>
                <span className="block text-[10px] text-gray-400">{[c.year, SOURCE_LABEL[c.source]].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The first read of a book being added. */
export type FirstRead = { status: Status; format: Format; finishedOn: string | null; precision: Precision; startedOn: string | null; rating: number | null; notes: string }

export function ReadForm({ r, set }: { r: FirstRead; set: (p: Partial<FirstRead>) => void }) {
  return (
    <div className="space-y-2">
      <span role="group" aria-label="Shelf" className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-0.5">
        {(['read', 'reading', 'want', 'dropped'] as Status[]).map((s) => (
          <button key={s} type="button" onClick={() => set({ status: s })} aria-pressed={r.status === s}
            className={`rounded-md px-2.5 py-0.5 text-xs ${r.status === s ? 'bg-gray-800 text-white' : 'text-gray-600 hover:text-gray-900'}`}>{STATUS_LABEL[s]}</button>
        ))}
      </span>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-gray-600">
        {(r.status === 'read' || r.status === 'dropped') && (
          <label className="flex items-center gap-1.5">{r.status === 'read' ? 'Finished' : 'Stopped'}
            <WhenInput date={r.finishedOn} precision={r.precision} onChange={(finishedOn, precision) => set({ finishedOn, precision })} />
          </label>
        )}
        {r.status === 'reading' && (
          <label className="flex items-center gap-1.5">Started
            <input type="date" className={`${field} w-auto`} value={r.startedOn ?? ''} onChange={(e) => set({ startedOn: e.target.value || null })} />
          </label>
        )}
        <label className="flex items-center gap-1.5">As
          <select className={`${field} w-auto`} value={r.format} onChange={(e) => set({ format: e.target.value as Format })}>
            {(Object.keys(FORMAT_LABEL) as Format[]).map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
          </select>
        </label>
        {r.status !== 'want' && <span className="flex items-center gap-1.5">Rating <Stars value={r.rating} onChange={(rating) => set({ rating })} size="text-lg" /></span>}
      </div>
      <textarea className={`${field} min-h-20`} placeholder="Notes: what it was about, what you thought" value={r.notes} onChange={(e) => set({ notes: e.target.value })} />
    </div>
  )
}

export const newRead = (): FirstRead => ({ status: 'read', format: 'book', finishedOn: today(), precision: 'day', startedOn: today(), rating: null, notes: '' })

export const readBody = (r: FirstRead) => ({
  status: r.status, format: r.format, rating: r.status === 'want' ? null : r.rating, notes: r.notes,
  finishedOn: r.status === 'read' || r.status === 'dropped' ? r.finishedOn : null, precision: r.precision,
  startedOn: r.status === 'reading' ? r.startedOn : null,
})

export default function AddBook({ onAdded, onCancel }: { onAdded: (r: AddResult) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState<Candidate | 'manual' | null>(null)
  const [manual, setManual] = useState({ title: '', authors: '', year: '' })
  const [read, setRead] = useState<FirstRead>(newRead)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    setBusy(true); setError('')
    try {
      const book = picked === 'manual'
        ? { title: manual.title, authors: manual.authors.split(/[;&]| and /).map((a) => a.trim()).filter(Boolean), year: /^\d{4}$/.test(manual.year) ? Number(manual.year) : null }
        : { candidate: picked }
      onAdded(await api<AddResult>('books', 'POST', { ...book, read: readBody(read) }))
    } catch (e) { setError(msg(e)); setBusy(false) }
  }

  if (!picked) {
    return (
      <div>
        <CandidateSearch onPick={setPicked} />
        <div className="mt-4 flex justify-between">
          <button className={btn} onClick={() => setPicked('manual')}>Type it in instead</button>
          <button className={btn} onClick={onCancel}>Cancel</button>
        </div>
      </div>
    )
  }
  return (
    <div>
      <div className="flex gap-4">
        <div className="w-28 shrink-0">
          {picked === 'manual' ? <Board title={manual.title || 'Untitled'} authors={manual.authors ? [manual.authors] : []} /> : <CandidateCover c={picked} />}
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          {picked === 'manual' ? (
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_5rem]">
              <input autoFocus className={field} placeholder="Title" value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value })} />
              <input className={field} placeholder="Author(s), split with ;" value={manual.authors} onChange={(e) => setManual({ ...manual, authors: e.target.value })} />
              <input className={field} placeholder="Year" inputMode="numeric" value={manual.year} onChange={(e) => setManual({ ...manual, year: e.target.value })} />
            </div>
          ) : (
            <div>
              <p className="font-serif text-lg font-semibold leading-snug text-gray-900">{picked.title}{picked.subtitle && <span className="font-normal text-gray-600">: {picked.subtitle}</span>}</p>
              <p className="text-sm text-gray-700">{picked.authors.join(', ')}</p>
              <p className="text-xs text-gray-500">{[picked.year, picked.publisher, picked.pages && `${picked.pages} pages`, picked.isbn && `ISBN ${picked.isbn}`, SOURCE_LABEL[picked.source]].filter(Boolean).join(' · ')}</p>
            </div>
          )}
          <ReadForm r={read} set={(p) => setRead((r) => ({ ...r, ...p }))} />
        </div>
      </div>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex justify-between">
        <button className={btn} onClick={() => setPicked(null)}>← Search again</button>
        <button className={primary} disabled={busy || (picked === 'manual' && !manual.title.trim())} onClick={save}>{busy ? 'Adding…' : 'Add to books'}</button>
      </div>
    </div>
  )
}
