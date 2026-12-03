'use client'
/**
 * Importing a watch list written by hand: paste it, Claude reads it into
 * entries (title, who recommended it, your notes word for word, the heading
 * as a tag), each is looked up for its poster, and you check the matches
 * before anything is saved. What is not one title (a link to someone's list,
 * "danzig movies") comes unticked. A title on the list twice is saved once.
 */
import { useMemo, useRef, useState } from 'react'
import type { ParsedEntry } from '../parse'
import type { AddResult, Precision } from '../store'
import { api, btn, CandidatePoster, field, KIND_LABEL, msg, primary, SOURCE_LABEL, Stars, STATUS_LABEL, whenRead, years, type Candidate } from './bits'
import { Board } from '../../books/ui/bits'

type Row = {
  e: ParsedEntry
  take: boolean
  candidates: Candidate[] | null
  pick: number
  have?: string
  done?: 'added' | 'existed' | 'failed'
}

const GOOD = 0.6

function finished(e: ParsedEntry): { finishedOn: string | null; precision: Precision } {
  if (!e.finishedYear) return { finishedOn: null, precision: 'day' }
  const m = String(e.finishedMonth ?? 1).padStart(2, '0')
  const d = String(e.finishedDay ?? 1).padStart(2, '0')
  return { finishedOn: `${e.finishedYear}-${m}-${d}`, precision: e.finishedDay ? 'day' : e.finishedMonth ? 'month' : 'year' }
}

async function pool<T>(items: T[], n: number, f: (t: T, i: number) => Promise<void>, stop: () => boolean) {
  let next = 0
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length && !stop()) { const i = next++; await f(items[i], i) }
  }))
}

export default function ImportList({ canParse, onDone, onCancel }: { canParse: boolean; onDone: (added: number) => void; onCancel: () => void }) {
  const [text, setText] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [phase, setPhase] = useState<'paste' | 'reading' | 'looking' | 'review' | 'saving' | 'saved'>('paste')
  const [error, setError] = useState('')
  const [looked, setLooked] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const cancelled = useRef(false)

  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs && rs.map((r, j) => (j === i ? { ...r, ...p } : r)))

  const read = async (byLine = false) => {
    setError(''); setPhase('reading'); cancelled.current = false
    try {
      const { entries } = await api<{ entries: ParsedEntry[] }>('import/parse', 'POST', { text, byLine })
      if (!entries.length) { setError('Nothing to watch found in that.'); setPhase('paste'); return }
      const start: Row[] = entries.map((e) => ({ e, take: e.isTitle, candidates: null, pick: -1 }))
      setRows(start); setPhase('looking'); setLooked(0)
      const found: Candidate[][] = []
      await pool(start, 3, async (r, i) => {
        if (!r.e.isTitle) { found[i] = []; setLooked((n) => n + 1); return }
        let list: Candidate[] = []
        // A link written with it says best what it is; else its name.
        const q = r.e.link && !/letterboxd\.com\/[^/]+\/list\//.test(r.e.link) ? r.e.link : r.e.query
        try { list = (await api<{ candidates: Candidate[] }>(`lookup?q=${encodeURIComponent(q)}`)).candidates } catch { /* kept as written */ }
        if (!list.length && q !== r.e.query) try { list = (await api<{ candidates: Candidate[] }>(`lookup?q=${encodeURIComponent(r.e.query)}`)).candidates } catch { /* kept as written */ }
        found[i] = list
        set(i, { candidates: list, pick: list[0] && (list[0].match ?? 0) >= GOOD ? 0 : -1 })
        setLooked((n) => n + 1)
      }, () => cancelled.current)
      const ids = found.flatMap((l) => (l ?? []).map((c) => c.imdbId).filter((x): x is string => !!x))
      const { known } = await api<{ known: Record<string, string> }>('import/known', 'POST', { ids })
      setRows((rs) => rs && rs.map((r) => { const c = r.candidates?.[r.pick]; return c?.imdbId && known[c.imdbId] ? { ...r, have: known[c.imdbId] } : r }))
      setPhase('review')
    } catch (e) { setError(msg(e)); setPhase(rows ? 'review' : 'paste') }
  }

  const save = async () => {
    if (!rows) return
    setPhase('saving'); setError('')
    let added = 0
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      if (!r.take || r.done === 'added' || r.done === 'existed') continue
      const c = r.pick >= 0 ? r.candidates?.[r.pick] : undefined
      const e = r.e
      const base = c
        ? { candidate: { ...c, link: c.link ?? e.link }, year: c.year ?? e.year }
        : { title: e.title, kind: e.kind, year: e.year, people: e.people, link: e.link }
      try {
        const res = await api<AddResult>('titles', 'POST', {
          ...base, recommendedBy: e.recommendedBy, tags: e.tags, orgId: e.orgId,
          watch: { status: e.status, rating: e.rating, notes: e.notes, ...finished(e) },
        })
        set(i, { done: res.existed ? 'existed' : 'added' })
        if (!res.existed) added++
      } catch { set(i, { done: 'failed' }) }
    }
    setPhase('saved')
    onDone(added)
  }

  const counts = useMemo(() => {
    const rs = rows ?? []
    return { take: rs.filter((r) => r.take).length, matched: rs.filter((r) => r.take && r.pick >= 0).length, failed: rs.filter((r) => r.done === 'failed').length }
  }, [rows])

  if (phase === 'paste' || phase === 'reading') {
    return (
      <div>
        <p className="mb-2 text-sm text-gray-600">
          Paste your watch list as you wrote it: an org file with TODO and DONE, links to reviews and trailers, a heading of horror films, anything.
          {canParse ? ' Claude reads it into titles, keeping your notes as written, then each is looked up for its poster.' : ' Without Claude set up here, each line is taken as one title.'}
        </p>
        <textarea className={`${field} min-h-72 font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} disabled={phase === 'reading'}
          placeholder={'* TODO Death Race 2000\n* DONE robot jox\nCLOSED: [2026-05-24 Sun 14:08]\n* Real Life - Albert Brooks, Bill Hader recommend'} />
        {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
        <div className="mt-3 flex items-center justify-between">
          <button className={btn} onClick={onCancel}>Cancel</button>
          <span className="flex items-center gap-2">
            {canParse && <button className={btn} disabled={!text.trim() || phase === 'reading'} onClick={() => read(true)} title="Without Claude: each line is a title to look up">A title per line</button>}
            <button className={primary} disabled={!text.trim() || phase === 'reading'} onClick={() => read()}>
              {phase === 'reading' ? 'Reading the list… (a minute for a long one)' : 'Read the list'}
            </button>
          </span>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-gray-700">
        {phase === 'looking' && <span>Looking up {looked} of {rows!.length}… <button className="underline" onClick={() => { cancelled.current = true }}>stop</button></span>}
        {phase !== 'looking' && <span>{rows!.length} entries · {counts.take} ticked · {counts.matched} matched</span>}
        {phase === 'saved' && <span className="text-emerald-700">Imported.{counts.failed ? ` ${counts.failed} failed: try again.` : ''}</span>}
        <span className="ml-auto flex gap-2">
          <button className={btn} onClick={() => setRows((rs) => rs && rs.map((r) => ({ ...r, take: true })))}>Tick all</button>
          <button className={btn} onClick={() => setRows((rs) => rs && rs.map((r) => ({ ...r, take: r.e.isTitle })))}>Titles only</button>
        </span>
      </div>
      <ul className="max-h-[65vh] divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200">
        {rows!.map((r, i) => {
          const c = r.pick >= 0 ? r.candidates?.[r.pick] : undefined
          const f = finished(r.e)
          return (
            <li key={i} className={`p-2 ${r.take ? '' : 'opacity-50'}`}>
              <div className="flex gap-3">
                <input type="checkbox" className="mt-1" checked={r.take} onChange={(e) => set(i, { take: e.target.checked })} aria-label={`Import ${r.e.title}`} />
                <button className="w-12 shrink-0" onClick={() => setOpen(open === i ? null : i)} title="Choose another match">
                  {c ? <CandidatePoster c={c} /> : <Board title={r.e.title} authors={r.e.people} />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-gray-900">
                    <span className="font-medium">{c?.title ?? r.e.title}</span>
                    {c && years(c) && <span className="text-gray-500"> · {years(c)}</span>}
                    <span className="text-gray-500"> · {KIND_LABEL[c?.kind ?? r.e.kind]}</span>
                    {c && c.people.length > 0 && <span className="text-gray-500"> · {c.people.slice(0, 2).join(', ')}</span>}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {STATUS_LABEL[r.e.status]}{f.finishedOn ? ` ${whenRead(f.finishedOn, f.precision)}` : ''}
                    {r.e.rating != null && <> · <Stars value={r.e.rating} size="text-[11px]" /></>}
                    {r.e.recommendedBy && <> · via {r.e.recommendedBy}</>}
                    {r.e.tags.length > 0 && <> · {r.e.tags.join(', ')}</>}
                    {' · '}
                    {r.candidates === null ? (r.e.isTitle ? 'looking…' : 'not one title?') : c ? <>{SOURCE_LABEL[c.source]}{c.title.toLowerCase() !== r.e.title.toLowerCase() && <> (you wrote “{r.e.title}”)</>}</> : <span className="text-amber-800">kept as written</span>}
                    {r.have && <span className="text-sky-800"> · already here</span>}
                    {r.done && <span className={r.done === 'failed' ? 'text-red-700' : 'text-emerald-700'}> · {r.done === 'failed' ? 'failed' : r.done === 'existed' ? 'joined the one here' : 'added'}</span>}
                  </p>
                  {r.e.notes && <p className="mt-0.5 line-clamp-2 text-xs text-gray-600">{r.e.notes}</p>}
                </div>
                <button className="self-start text-xs text-gray-500 underline" onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'close' : 'change'}</button>
              </div>
              {open === i && (
                <div className="ml-8 mt-2 rounded-lg bg-gray-50 p-2">
                  <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8">
                    {(r.candidates ?? []).map((x, k) => (
                      <li key={k}>
                        <button onClick={() => { set(i, { pick: k, take: true }); setOpen(null) }} className={`block w-full text-left ${k === r.pick ? 'rounded-md ring-2 ring-amber-500' : ''}`}>
                          <CandidatePoster c={x} />
                          <span className="mt-0.5 line-clamp-2 block text-[10px] leading-tight text-gray-800">{x.title}</span>
                          <span className="line-clamp-1 block text-[10px] text-gray-500">{[years(x), KIND_LABEL[x.kind]].filter(Boolean).join(' · ')}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button className={btn} onClick={() => { set(i, { pick: -1 }); setOpen(null) }}>Keep as written, no poster</button>
                    <SearchAgain initial={r.e.query} onFound={(list) => set(i, { candidates: list, pick: list.length ? 0 : -1 })} />
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-3 flex items-center justify-between">
        <button className={btn} onClick={phase === 'saved' ? onCancel : () => { setRows(null); setPhase('paste') }}>{phase === 'saved' ? 'Close' : '← Back to the text'}</button>
        {phase !== 'saved' && (
          <button className={primary} disabled={phase !== 'review' || !counts.take} onClick={save}>
            {phase === 'saving' ? 'Importing… posters come with each' : `Import ${counts.take} titles`}
          </button>
        )}
        {phase === 'saved' && counts.failed > 0 && <button className={primary} onClick={save}>Try the failed ones again</button>}
      </div>
    </div>
  )
}

function SearchAgain({ initial, onFound }: { initial: string; onFound: (c: Candidate[]) => void }) {
  const [q, setQ] = useState(initial)
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try { onFound((await api<{ candidates: Candidate[] }>(`lookup?q=${encodeURIComponent(q)}`)).candidates) } catch { /* nothing found */ } finally { setBusy(false) }
  }
  return (
    <form className="flex flex-1 gap-1" onSubmit={(e) => { e.preventDefault(); go() }}>
      <input className={`${field} text-xs`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search again" />
      <button className={btn} disabled={busy}>{busy ? '…' : 'Search'}</button>
    </form>
  )
}
