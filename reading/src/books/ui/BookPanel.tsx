'use client'
/**
 * One book: its cover (change it: upload a picture, or pick another from the
 * catalogues), its details, and every time you read it, each with its own
 * date, rating and notes. Changes save as you make them.
 */
import { useEffect, useRef, useState } from 'react'
import type { BookView } from '../store'
import { CandidateSearch } from './AddBook'
import { api, btn, Cover, field, FORMAT_LABEL, Modal, msg, SOURCE_LABEL, Stars, STATUS_LABEL, WhenInput, type Format, type ReadView, type Status } from './bits'

function ReadRow({ r, onSaved }: { r: ReadView; onSaved: (b: BookView) => void }) {
  const [notes, setNotes] = useState(r.notes)
  const [error, setError] = useState('')
  useEffect(() => setNotes(r.notes), [r.notes])
  const save = async (body: Record<string, unknown>) => {
    setError('')
    try { onSaved(await api<BookView>(`reads/${r.id}`, 'PATCH', body)) } catch (e) { setError(msg(e)) }
  }
  const remove = async () => {
    if (!confirm('Forget this read?')) return
    try { onSaved(await api<BookView>(`reads/${r.id}`, 'DELETE')) } catch (e) { setError(msg(e)) }
  }
  return (
    <li className="rounded-xl border border-gray-200 bg-gray-50/60 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-gray-600">
        <select className={`${field} w-auto font-medium`} value={r.status} onChange={(e) => save({ status: e.target.value as Status })} aria-label="Shelf">
          {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select className={`${field} w-auto`} value={r.format} onChange={(e) => save({ format: e.target.value as Format })} aria-label="Format">
          {(Object.keys(FORMAT_LABEL) as Format[]).map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
        </select>
        {r.status !== 'want' && (
          <label className="flex items-center gap-1">Started
            <input type="date" className={`${field} w-auto`} value={r.startedOn ?? ''} onChange={(e) => save({ startedOn: e.target.value || null })} />
          </label>
        )}
        {(r.status === 'read' || r.status === 'dropped') && (
          <label className="flex items-center gap-1">{r.status === 'read' ? 'Finished' : 'Stopped'}
            <WhenInput date={r.finishedOn} precision={r.precision} onChange={(finishedOn, precision) => save({ finishedOn, precision })} />
          </label>
        )}
        {r.status !== 'want' && <Stars value={r.rating} onChange={(rating) => save({ rating })} size="text-lg" />}
        <button className="ml-auto text-gray-400 hover:text-red-700" onClick={remove} title="Forget this read">Remove</button>
      </div>
      <textarea className={`${field} mt-2 min-h-16`} placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)}
        onBlur={() => { if (notes !== r.notes) save({ notes }) }} />
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </li>
  )
}

type Draft = { title: string; subtitle: string; authors: string; year: string; series: string; seriesNo: string; pages: string; isbn: string; publisher: string; description: string }
const draftOf = (b: BookView): Draft => ({
  title: b.title, subtitle: b.subtitle, authors: b.authors.join('; '), year: b.year?.toString() ?? '', series: b.series,
  seriesNo: b.seriesNo?.toString() ?? '', pages: b.pages?.toString() ?? '', isbn: b.isbn ?? '', publisher: b.publisher, description: b.description,
})
const numOrNull = (s: string) => (s.trim() && Number.isFinite(Number(s)) ? Number(s) : null)

export default function BookPanel({ id, onChanged, onRemoved, onClose }: { id: string; onChanged: (b: BookView) => void; onRemoved: (id: string) => void; onClose: () => void }) {
  const [book, setBook] = useState<BookView | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Draft | null>(null)
  const [coverSearch, setCoverSearch] = useState(false)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    api<BookView>(`books/${id}`).then((b) => { if (live) setBook(b) }, (e) => { if (live) setError(msg(e)) })
    return () => { live = false }
  }, [id])

  const saved = (b: BookView) => { setBook(b); onChanged(b) }
  const run = async (f: () => Promise<BookView>) => {
    setBusy(true); setError('')
    try { saved(await f()) } catch (e) { setError(msg(e)) } finally { setBusy(false) }
  }

  if (!book) return <Modal title="Book" onClose={onClose}><p className="text-sm text-gray-500">{error || 'Opening…'}</p></Modal>

  const saveDetails = () => run(async () => {
    const d = editing!
    const b = await api<BookView>(`books/${book.id}`, 'PATCH', {
      title: d.title, subtitle: d.subtitle, authors: d.authors.split(';').map((a) => a.trim()).filter(Boolean),
      year: numOrNull(d.year), series: d.series, seriesNo: numOrNull(d.seriesNo), pages: numOrNull(d.pages),
      isbn: d.isbn.trim() || null, publisher: d.publisher, description: d.description,
    })
    setEditing(null)
    return b
  })

  const upload = (file: File) => run(() => { const f = new FormData(); f.set('file', file); return api<BookView>(`books/${book.id}/cover`, 'PUT', f) })

  const remove = async () => {
    if (!confirm(`Remove “${book.title}” and every read of it?`)) return
    try { await api(`books/${book.id}`, 'DELETE'); onRemoved(book.id) } catch (e) { setError(msg(e)) }
  }

  return (
    <Modal title={book.title} onClose={onClose} wide>
      <div className="grid gap-5 sm:grid-cols-[11rem_1fr]">
        <div>
          <Cover book={book} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button className={btn} disabled={busy} onClick={() => fileRef.current?.click()}>Upload…</button>
            <button className={btn} disabled={busy} onClick={() => setCoverSearch((v) => !v)}>Find another</button>
            {book.cover && <button className={btn} disabled={busy} onClick={() => run(() => api<BookView>(`books/${book.id}/cover`, 'PUT', { none: true }))}>None</button>}
          </div>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
          <p className="mt-1 text-[11px] text-gray-500">Or paste a picture here.</p>
        </div>

        <div className="min-w-0 space-y-4" onPaste={(e) => {
          const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/'))
          if (f) { e.preventDefault(); upload(f) }
        }}>
          {coverSearch && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
              <p className="mb-2 text-xs text-gray-600">Pick the cover to use:</p>
              <CandidateSearch initial={`${book.title} ${book.authors[0] ?? ''}`.trim()} pickLabel="Use this cover"
                onPick={(c) => { if (!c.coverUrl) { setError('That one has no cover'); return } setCoverSearch(false); run(() => api<BookView>(`books/${book.id}/cover`, 'PUT', { url: c.coverUrl })) }} />
            </div>
          )}

          {editing ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {([['title', 'Title'], ['subtitle', 'Subtitle'], ['authors', 'Authors, split with ;'], ['year', 'Year'], ['series', 'Series'], ['seriesNo', 'Number in series'], ['pages', 'Pages'], ['isbn', 'ISBN'], ['publisher', 'Publisher']] as [keyof Draft, string][]).map(([k, label]) => (
                <label key={k} className="text-[11px] text-gray-500">{label}
                  <input className={field} value={editing[k]} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} />
                </label>
              ))}
              <label className="text-[11px] text-gray-500 sm:col-span-2">Description
                <textarea className={`${field} min-h-24`} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
              </label>
              <div className="flex gap-2 sm:col-span-2">
                <button className={btn} disabled={busy || !editing.title.trim()} onClick={saveDetails}>Save</button>
                <button className={btn} onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            <div>
              {book.subtitle && <p className="font-serif text-base text-gray-700">{book.subtitle}</p>}
              <p className="text-sm text-gray-800">{book.authors.join(', ') || 'Author unknown'}</p>
              <p className="mt-0.5 text-xs text-gray-500">
                {[book.series && `${book.series}${book.seriesNo != null ? ` #${book.seriesNo}` : ''}`, book.year, book.publisher, book.pages && `${book.pages} pages`, book.isbn && `ISBN ${book.isbn}`].filter(Boolean).join(' · ')}
              </p>
              {book.description && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-700">{book.description}</p>}
              {book.subjects.length > 0 && <p className="mt-2 text-[11px] text-gray-500">{book.subjects.slice(0, 6).join(' · ')}</p>}
              <p className="mt-2 text-[11px] text-gray-400">
                From {SOURCE_LABEL[book.source] ?? book.source}
                {book.source === 'openlibrary' && book.sourceRef && <> · <a className="underline" href={`https://openlibrary.org${book.sourceRef}`} target="_blank" rel="noreferrer">see it there</a></>}
                {book.source === 'nb' && book.sourceRef && <> · <a className="underline" href={`https://www.nb.no/items/${book.sourceRef}`} target="_blank" rel="noreferrer">see it there</a></>}
                {book.orgId && <> · notes in Org (id {book.orgId.slice(0, 8)}…)</>}
                {' · '}<button className="underline" onClick={() => setEditing(draftOf(book))}>Edit details</button>
              </p>
            </div>
          )}

          <section>
            <h3 className="mb-2 flex items-center justify-between text-sm font-semibold text-gray-900">
              {book.reads.length > 1 ? `Read ${book.reads.filter((r) => r.status === 'read').length} times` : 'Your reading'}
              <button className={btn} disabled={busy} onClick={() => run(() => api<BookView>(`books/${book.id}/reads`, 'POST', { status: 'reading' }))}>+ Read it again</button>
            </h3>
            {book.reads.length === 0 && <p className="text-xs text-gray-500">Not on a shelf yet.</p>}
            <ul className="space-y-2">{book.reads.map((r) => <ReadRow key={r.id} r={r} onSaved={saved} />)}</ul>
          </section>

          {error && <p className="text-sm text-red-700">{error}</p>}
          <div className="border-t border-gray-100 pt-3 text-right">
            <button className="text-xs text-gray-400 hover:text-red-700" onClick={remove}>Remove this book</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
