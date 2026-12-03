'use client'
/**
 * One title: its poster (upload, paste, or another match's), its details,
 * the link it came from, and every time you watched it, each with its own
 * date, season, where, rating and notes. Changes save as you make them.
 */
import { useEffect, useRef, useState } from 'react'
import type { TitleView, WatchView } from '../store'
import { CandidateSearch } from './AddTitle'
import { api, btn, field, isSeries, KIND_LABEL, Modal, msg, Poster, runtime, SOURCE_LABEL, Stars, STATUS_LABEL, WhenInput, years, type Kind, type Status } from './bits'

function WatchRow({ w, series, onSaved }: { w: WatchView; series: boolean; onSaved: (t: TitleView) => void }) {
  const [notes, setNotes] = useState(w.notes)
  const [venue, setVenue] = useState(w.venue)
  const [error, setError] = useState('')
  useEffect(() => setNotes(w.notes), [w.notes])
  useEffect(() => setVenue(w.venue), [w.venue])
  const save = async (body: Record<string, unknown>) => {
    setError('')
    try { onSaved(await api<TitleView>(`watches/${w.id}`, 'PATCH', body)) } catch (e) { setError(msg(e)) }
  }
  const remove = async () => {
    if (!confirm('Forget this watch?')) return
    try { onSaved(await api<TitleView>(`watches/${w.id}`, 'DELETE')) } catch (e) { setError(msg(e)) }
  }
  return (
    <li className="rounded-xl border border-gray-200 bg-gray-50/60 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-gray-600">
        <select className={`${field} w-auto font-medium`} value={w.status} onChange={(e) => save({ status: e.target.value as Status })} aria-label="Shelf">
          {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        {series && (
          <label className="flex items-center gap-1">Season
            <input className={`${field} !w-12`} inputMode="numeric" defaultValue={w.season ?? ''} key={w.season ?? ''}
              onBlur={(e) => { const v = e.target.value.trim(); const n = v ? Number(v) : null; if (n !== w.season && (n === null || Number.isInteger(n))) save({ season: n }) }} />
          </label>
        )}
        {w.status !== 'want' && (
          <label className="flex items-center gap-1">Started
            <input type="date" className={`${field} w-auto`} value={w.startedOn ?? ''} onChange={(e) => save({ startedOn: e.target.value || null })} />
          </label>
        )}
        {(w.status === 'watched' || w.status === 'dropped') && (
          <label className="flex items-center gap-1">{w.status === 'watched' ? 'Watched' : 'Stopped'}
            <WhenInput date={w.finishedOn} precision={w.precision} onChange={(finishedOn, precision) => save({ finishedOn, precision })} />
          </label>
        )}
        {w.status !== 'want' && (
          <input className={`${field} !w-32`} placeholder="Where" value={venue} onChange={(e) => setVenue(e.target.value)} onBlur={() => { if (venue !== w.venue) save({ venue }) }} aria-label="Where" />
        )}
        {w.status !== 'want' && <Stars value={w.rating} onChange={(rating) => save({ rating })} size="text-lg" />}
        <button className="ml-auto text-gray-400 hover:text-red-700" onClick={remove} title="Forget this watch">Remove</button>
      </div>
      <textarea className={`${field} mt-2 min-h-14`} placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)}
        onBlur={() => { if (notes !== w.notes) save({ notes }) }} />
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </li>
  )
}

type Draft = { title: string; kind: Kind; year: string; endYear: string; people: string; runtime: string; seasons: string; genres: string; link: string; recommendedBy: string; tags: string; description: string }
const draftOf = (t: TitleView): Draft => ({
  title: t.title, kind: t.kind, year: t.year?.toString() ?? '', endYear: t.endYear?.toString() ?? '', people: t.people.join('; '),
  runtime: t.runtime?.toString() ?? '', seasons: t.seasons?.toString() ?? '', genres: t.genres.join(', '), link: t.link ?? '',
  recommendedBy: t.recommendedBy, tags: t.tags.join(', '), description: t.description,
})
const numOrNull = (s: string) => (s.trim() && Number.isFinite(Number(s)) ? Number(s) : null)
const split = (s: string, by: string) => s.split(by).map((x) => x.trim()).filter(Boolean)

export default function TitlePanel({ id, onChanged, onRemoved, onClose, onTag }: { id: string; onChanged: (t: TitleView) => void; onRemoved: (id: string) => void; onClose: () => void; onTag: (tag: string) => void }) {
  const [t, setT] = useState<TitleView | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Draft | null>(null)
  const [matching, setMatching] = useState<'poster' | 'all' | null>(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    api<TitleView>(`titles/${id}`).then((x) => { if (live) setT(x) }, (e) => { if (live) setError(msg(e)) })
    return () => { live = false }
  }, [id])

  const saved = (x: TitleView) => { setT(x); onChanged(x) }
  const run = async (f: () => Promise<TitleView>) => {
    setBusy(true); setError('')
    try { saved(await f()) } catch (e) { setError(msg(e)) } finally { setBusy(false) }
  }

  if (!t) return <Modal title="Title" onClose={onClose}><p className="text-sm text-gray-500">{error || 'Opening…'}</p></Modal>

  const saveDetails = () => run(async () => {
    const d = editing!
    const x = await api<TitleView>(`titles/${t.id}`, 'PATCH', {
      title: d.title, kind: d.kind, year: numOrNull(d.year), endYear: numOrNull(d.endYear), people: split(d.people, ';'),
      runtime: numOrNull(d.runtime), seasons: numOrNull(d.seasons), genres: split(d.genres, ','), link: d.link.trim() || null,
      recommendedBy: d.recommendedBy, tags: split(d.tags, ','), description: d.description,
    })
    setEditing(null)
    return x
  })

  const upload = (file: File) => run(() => { const f = new FormData(); f.set('file', file); return api<TitleView>(`titles/${t.id}/poster`, 'PUT', f) })
  const remove = async () => {
    if (!confirm(`Remove “${t.title}” and every watch of it?`)) return
    try { await api(`titles/${t.id}`, 'DELETE'); onRemoved(t.id) } catch (e) { setError(msg(e)) }
  }
  const series = isSeries(t.kind)
  const watchedTimes = t.watches.filter((w) => w.status === 'watched').length

  return (
    <Modal title={t.title} onClose={onClose} wide>
      <div className="grid gap-5 sm:grid-cols-[11rem_1fr]">
        <div>
          <Poster t={t} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button className={btn} disabled={busy} onClick={() => fileRef.current?.click()}>Upload…</button>
            <button className={btn} disabled={busy} onClick={() => setMatching((m) => (m === 'poster' ? null : 'poster'))}>Find another</button>
            {t.poster && <button className={btn} disabled={busy} onClick={() => run(() => api<TitleView>(`titles/${t.id}/poster`, 'PUT', { none: true }))}>None</button>}
          </div>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
          <p className="mt-1 text-[11px] text-gray-500">Or paste a picture here.</p>
        </div>

        <div className="min-w-0 space-y-4" onPaste={(e) => {
          const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/'))
          if (f) { e.preventDefault(); upload(f) }
        }}>
          {matching && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
              <p className="mb-2 text-xs text-gray-600">{matching === 'poster' ? 'Pick the poster to use:' : 'Pick the right one: its details and poster replace these; your watches, tags and link stay.'}</p>
              <CandidateSearch initial={t.imdbId ?? `${t.title}${t.year ? ` ${t.year}` : ''}`} pickLabel={matching === 'poster' ? 'Use this poster' : 'This is it'}
                onPick={(c) => {
                  const mode = matching
                  setMatching(null)
                  if (mode === 'all') { run(() => api<TitleView>(`titles/${t.id}/rematch`, 'POST', { candidate: c })); return }
                  if (!c.posterUrl) { setError('That one has no poster'); return }
                  run(() => api<TitleView>(`titles/${t.id}/poster`, 'PUT', { url: c.posterUrl }))
                }} />
            </div>
          )}

          {editing ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-[11px] text-gray-500">Title
                <input className={field} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
              </label>
              <label className="text-[11px] text-gray-500">Kind
                <select className={field} value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as Kind })}>
                  {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
              </label>
              {([['year', 'Year'], ['endYear', 'Ended (series)'], ['people', 'People, split with ;'], ['runtime', 'Minutes'], ['seasons', 'Seasons'], ['genres', 'Genres, split with ,'], ['recommendedBy', 'Recommended by'], ['tags', 'Tags, split with ,'], ['link', 'Link']] as [keyof Draft, string][]).map(([k, label]) => (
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
              <p className="text-sm text-gray-800">{t.people.join(', ') || <span className="text-gray-400">No names yet</span>}</p>
              <p className="mt-0.5 text-xs text-gray-500">
                {[KIND_LABEL[t.kind], years(t), runtime(t.runtime), t.seasons && `${t.seasons} season${t.seasons === 1 ? '' : 's'}`, t.genres.slice(0, 4).join(', ')].filter(Boolean).join(' · ')}
              </p>
              {t.description && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-700">{t.description}</p>}
              {(t.recommendedBy || t.tags.length > 0) && (
                <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-gray-600">
                  {t.recommendedBy && <span>Recommended by <b className="font-medium">{t.recommendedBy}</b></span>}
                  {t.tags.map((tag) => <button key={tag} onClick={() => onTag(tag)} className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-700 hover:bg-amber-100">{tag}</button>)}
                </p>
              )}
              <p className="mt-2 text-[11px] text-gray-400">
                From {SOURCE_LABEL[t.source] ?? t.source}
                {t.imdbId && <> · <a className="underline" href={`https://www.imdb.com/title/${t.imdbId}/`} target="_blank" rel="noreferrer">IMDb</a></>}
                {t.imdbId && <> · <a className="underline" href={`https://letterboxd.com/imdb/${t.imdbId}/`} target="_blank" rel="noreferrer">Letterboxd</a></>}
                {t.source === 'tvmaze' && t.sourceRef && <> · <a className="underline" href={`https://www.tvmaze.com/shows/${t.sourceRef}`} target="_blank" rel="noreferrer">TVmaze</a></>}
                {t.link && <> · <a className="underline" href={t.link} target="_blank" rel="noreferrer">{(() => { try { return new URL(t.link).hostname.replace(/^www\./, '') } catch { return 'link' } })()}</a></>}
                {' · '}<button className="underline" onClick={() => setEditing(draftOf(t))}>Edit details</button>
                {' · '}<button className="underline" onClick={() => setMatching((m) => (m === 'all' ? null : 'all'))}>{t.source === 'manual' ? 'Find it' : 'Wrong one?'}</button>
              </p>
            </div>
          )}

          <section>
            <h3 className="mb-2 flex items-center justify-between text-sm font-semibold text-gray-900">
              {watchedTimes > 1 ? `Watched ${watchedTimes} times` : 'Your watching'}
              <button className={btn} disabled={busy} onClick={() => run(() => api<TitleView>(`titles/${t.id}/watches`, 'POST', { status: series ? 'watching' : 'watched' }))}>
                {series ? '+ Another season' : watchedTimes ? '+ Watched it again' : '+ Watched it'}
              </button>
            </h3>
            {t.watches.length === 0 && <p className="text-xs text-gray-500">Not on a shelf yet.</p>}
            <ul className="space-y-2">{t.watches.map((w) => <WatchRow key={w.id} w={w} series={series} onSaved={saved} />)}</ul>
          </section>

          {error && <p className="text-sm text-red-700">{error}</p>}
          <div className="border-t border-gray-100 pt-3 text-right">
            <button className="text-xs text-gray-400 hover:text-red-700" onClick={remove}>Remove this title</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
