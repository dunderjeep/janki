'use client'

import { useEffect, useState } from 'react'

export type Hit = { orgId: string | null; title: string; olp: string[] }

/** Find a note by name and link to it: the org-roam-node-insert of janki. */
export default function LinkPicker({ onPick, onClose }: { onPick: (h: Hit & { orgId: string }) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<(Hit & { orgId: string })[]>([])
  const [at, setAt] = useState(0)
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
  return (
    <div role="dialog" aria-label="Link a note" className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-[15vh]" onClick={onClose}>
      <div className="w-full max-w-lg rounded-xl bg-white p-3 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Link to which note?"
          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(a + 1, hits.length - 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(a - 1, 0)) }
            if (e.key === 'Enter' && hits[at]) { e.preventDefault(); onPick(hits[at]) }
          }} />
        <ul className="mt-2 max-h-80 overflow-y-auto">
          {hits.map((h, i) => (
            <li key={h.orgId}>
              <button onClick={() => onPick(h)} onMouseEnter={() => setAt(i)}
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
