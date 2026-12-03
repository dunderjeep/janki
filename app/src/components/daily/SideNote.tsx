'use client'

/**
 * The note beside the daily: This week unless you pick another. The horizon
 * notes are always on the list; any other note you pick is remembered on it
 * (in this browser), so the ones you keep beside the daily are one click away.
 */
import { useEffect, useState } from 'react'
import OrgNoteCard from '@/components/plan/OrgNoteCard'
import { foldMark, useFolded } from '@/components/useFolded'

type Choice = { path: string; title: string }

const HORIZONS: Choice[] = [
  { path: 'this_week.org', title: 'This week' },
  { path: 'this_month.org', title: 'This month' },
  { path: 'this_year.org', title: 'This year' },
  { path: 'goals.org', title: 'Goals' },
]
const KEY = 'janki:daily-side-note'
const MOST_PICKED = 8

type Saved = { path: string; picked: Choice[] }

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (s && typeof s.path === 'string' && Array.isArray(s.picked)) return s
  } catch { /* none kept */ }
  return { path: HORIZONS[0].path, picked: [] }
}

export default function SideNote() {
  const [saved, setSaved] = useState<Saved>({ path: HORIZONS[0].path, picked: [] })
  const [finding, setFinding] = useState(false)
  const [open, toggle] = useFolded('daily:side-note')
  useEffect(() => setSaved(load()), [])
  const keep = (s: Saved) => { setSaved(s); try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* not kept */ } }

  const choices = [...HORIZONS, ...saved.picked.filter((p) => !HORIZONS.some((h) => h.path === p.path))]
  const current = choices.find((c) => c.path === saved.path) ?? HORIZONS[0]

  const pick = (c: Choice) => {
    const picked = HORIZONS.some((h) => h.path === c.path) ? saved.picked : [c, ...saved.picked.filter((p) => p.path !== c.path)].slice(0, MOST_PICKED)
    keep({ path: c.path, picked })
  }
  const forget = (path: string) => keep({ path: saved.path === path ? HORIZONS[0].path : saved.path, picked: saved.picked.filter((p) => p.path !== path) })

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <button onClick={toggle} aria-expanded={open} title={open ? 'Fold the note away' : 'Unfold the note'}
          className="w-5 shrink-0 rounded py-0.5 text-xs text-gray-400 hover:bg-gray-100 hover:text-gray-800">{foldMark(open)}</button>
        <select value={current.path} aria-label="Note beside the daily"
          onChange={(e) => { if (e.target.value === '…') setFinding(true); else pick(choices.find((c) => c.path === e.target.value)!) }}
          className="min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm text-gray-800">
          <optgroup label="Horizons">
            {HORIZONS.map((h) => <option key={h.path} value={h.path}>{h.title}</option>)}
          </optgroup>
          {choices.length > HORIZONS.length && (
            <optgroup label="Picked">
              {choices.slice(HORIZONS.length).map((c) => <option key={c.path} value={c.path}>{c.title}</option>)}
            </optgroup>
          )}
          <option value="…">Another note…</option>
        </select>
        {!HORIZONS.some((h) => h.path === current.path) && (
          <button onClick={() => forget(current.path)} title="Take it off the list" aria-label="Take it off the list"
            className="rounded px-1.5 py-0.5 text-xs text-gray-400 hover:bg-gray-100 hover:text-gray-800">✕</button>
        )}
      </div>
      {open && <OrgNoteCard key={current.path} path={current.path} title={current.title} startOpen height="max-h-[calc(100vh-9rem)]" />}
      {finding && <NoteFinder onPick={(c) => { setFinding(false); pick(c) }} onClose={() => setFinding(false)} />}
    </div>
  )
}

type Hit = { orgId: string | null; title: string; olp: string[]; level: number }

/** Find a note by name; a heading picked opens the file it is in. */
function NoteFinder({ onPick, onClose }: { onPick: (c: Choice) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<(Hit & { orgId: string })[]>([])
  const [at, setAt] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    const ctl = new AbortController()
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/notes/find?q=${encodeURIComponent(q)}&limit=20`, { signal: ctl.signal })
        const body = await res.json()
        setHits((body.hits ?? []).filter((h: Hit) => h.orgId))
        setAt(0)
      } catch { /* a newer search replaced it */ }
    }, 120)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q])

  const choose = async (h: Hit & { orgId: string }) => {
    const res = await fetch(`/api/org/node?id=${encodeURIComponent(h.orgId)}`)
    const body = await res.json().catch(() => ({}))
    if (!res.ok || !body.file) { setError(body.error ?? 'Could not find its file'); return }
    // A heading opens its whole file; call it by the file's note when it is one.
    const fileName = String(body.file).split('/').pop()!.replace(/\.org$/, '').replace(/_/g, ' ')
    onPick({ path: body.file, title: h.level === 0 ? h.title : fileName })
  }

  return (
    <div role="dialog" aria-label="Pick a note" className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-[15vh]" onClick={onClose}>
      <div className="w-full max-w-lg rounded-xl bg-white p-3 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Which note beside the daily?"
          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(a + 1, hits.length - 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(a - 1, 0)) }
            if (e.key === 'Enter' && hits[at]) { e.preventDefault(); void choose(hits[at]) }
          }} />
        {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
        <ul className="mt-2 max-h-80 overflow-y-auto">
          {hits.map((h, i) => (
            <li key={h.orgId}>
              <button onClick={() => void choose(h)} onMouseEnter={() => setAt(i)}
                className={`w-full rounded-lg px-3 py-1.5 text-left text-sm ${i === at ? 'bg-sky-50 text-sky-900' : 'text-gray-800'}`}>
                {h.title}
                {h.olp.length > 0 && <span className="ml-2 text-xs text-gray-400">{h.olp.join(' › ')}</span>}
              </button>
            </li>
          ))}
          {hits.length === 0 && <li className="px-3 py-2 text-sm text-gray-400">{q ? 'No note by that name' : 'Type a name'}</li>}
        </ul>
      </div>
    </div>
  )
}
