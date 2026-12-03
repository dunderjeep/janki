'use client'

/**
 * Every note, most recently edited first; or, with something typed, the notes
 * and headings whose names match and the headings whose text does.
 * Click opens in the main pane, Shift+click beside it.
 */
import { forwardRef, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ago, getJson, type Summary, type Target } from './shared'

type FindHit = { rkey: string; idx: number; orgId: string | null; title: string; olp: string[]; tags: string[]; todo: string | null }
type SearchHit = FindHit & { snippet: string }

const PAGE = 150

/** ⟦match⟧ in a search snippet, as marked text. */
function Snippet({ text }: { text: string }) {
  const out: ReactNode[] = []
  text.split(/(⟦[^⟧]*⟧)/).forEach((part, i) => {
    out.push(part.startsWith('⟦') ? <mark key={i} className="rounded-sm bg-amber-100 px-0.5 text-gray-900">{part.slice(1, -1)}</mark> : part)
  })
  return <>{out}</>
}

const NoteList = forwardRef<HTMLInputElement, {
  notes: Summary[] | null
  error: string
  current: string | null
  onOpen: (t: Target, beside: boolean) => void
  onNew: () => void
}>(function NoteList({ notes, error, current, onOpen, onNew }, searchRef) {
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [found, setFound] = useState<{ q: string; names: FindHit[]; text: SearchHit[] } | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t) }, [])

  useEffect(() => {
    const query = q.trim()
    if (!query) { setFound(null); return }
    const ctl = new AbortController()
    const t = setTimeout(async () => {
      try {
        const [names, text] = await Promise.all([
          getJson<{ hits: FindHit[] }>(`/api/notes/find?q=${encodeURIComponent(query)}&limit=25`, { signal: ctl.signal }),
          getJson<{ hits: SearchHit[] }>(`/api/notes/search?q=${encodeURIComponent(query)}&limit=60`, { signal: ctl.signal }),
        ])
        setFound({ q: query, names: names.hits, text: text.hits })
      } catch { /* replaced by a newer search */ }
    }, 160)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q])

  const byRkey = useMemo(() => new Map((notes ?? []).map((n) => [n.rkey, n])), [notes])
  const open = (t: Target) => (e: React.MouseEvent) => onOpen(t, e.shiftKey)

  const row = 'block w-full rounded-md px-2 py-1.5 text-left hover:bg-gray-100'

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1.5 pb-2">
        <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes…  ( / )" type="search"
          onKeyDown={(e) => e.key === 'Escape' && setQ('')}
          className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
        <button onClick={onNew} title="New note" className="shrink-0 rounded-lg border border-gray-200 px-2 py-1.5 text-sm text-gray-600 hover:bg-gray-50">＋</button>
      </div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {!found && !notes && !error && <p className="px-2 text-sm text-gray-400">Reading…</p>}

        {!found && notes && (
          <ul>
            {notes.slice(0, shown).map((n) => (
              <li key={n.rkey}>
                <button onClick={open({ rkey: n.rkey })} title={n.path ?? undefined}
                  className={`${row} ${n.rkey === current ? 'bg-sky-50 hover:bg-sky-100' : ''}`}>
                  <span className="flex items-baseline gap-2">
                    <span className={`min-w-0 flex-1 truncate text-sm ${n.rkey === current ? 'font-medium text-sky-900' : 'text-gray-800'}`}>{n.title || n.path}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-gray-400">{ago(n.updatedAt, now)}</span>
                  </span>
                  {n.path?.includes('/') && <span className="block truncate text-[11px] text-gray-400">{n.path.slice(0, n.path.lastIndexOf('/'))}/</span>}
                </button>
              </li>
            ))}
            {notes.length > shown && (
              <li><button onClick={() => setShown((s) => s + PAGE * 2)} className="w-full px-2 py-2 text-left text-xs text-sky-800 hover:underline">
                Show more ({(notes.length - shown).toLocaleString()} older)
              </button></li>
            )}
            {notes.length === 0 && <li className="px-2 text-sm text-gray-400">No notes yet. ＋ makes one.</li>}
          </ul>
        )}

        {found && (
          <>
            <h3 className="px-2 pb-1 pt-1 text-[11px] font-medium uppercase tracking-wide text-gray-400">By name</h3>
            <ul>
              {found.names.map((h) => (
                <li key={`${h.rkey}:${h.idx}`}>
                  <button onClick={open({ rkey: h.rkey, idx: h.idx, n: Date.now() })} className={row}>
                    <span className="block truncate text-sm text-gray-800">{h.title}</span>
                    {h.idx > 0 && <span className="block truncate text-[11px] text-gray-400">in {byRkey.get(h.rkey)?.title ?? h.olp[0] ?? ''}</span>}
                  </button>
                </li>
              ))}
              {found.names.length === 0 && <li className="px-2 pb-1 text-xs text-gray-400">No note by that name</li>}
            </ul>
            <h3 className="px-2 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wide text-gray-400">In the text</h3>
            <ul>
              {found.text.map((h) => (
                <li key={`${h.rkey}:${h.idx}`}>
                  <button onClick={open({ rkey: h.rkey, idx: h.idx, n: Date.now() })} className={row}>
                    <span className="block truncate text-sm text-gray-800">{h.title}</span>
                    <span className="block truncate text-[11px] text-gray-400">
                      {h.idx > 0 ? (byRkey.get(h.rkey)?.title ?? h.olp[0] ?? '') : (byRkey.get(h.rkey)?.path ?? '')}
                    </span>
                    {h.snippet && <span className="mt-0.5 line-clamp-2 block text-xs text-gray-600"><Snippet text={h.snippet} /></span>}
                  </button>
                </li>
              ))}
              {found.text.length === 0 && <li className="px-2 text-xs text-gray-400">No text matches “{found.q}”</li>}
            </ul>
          </>
        )}
      </div>
    </div>
  )
})

export default NoteList
