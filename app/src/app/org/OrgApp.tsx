'use client'

/**
 * Org: every note as a file to edit, without the graph.
 *
 *   notes, newest edit first   |   the note, to edit   |   about it: links in and out, headings
 *
 * The side panels fold away. A link clicked in a note (or a connection in the
 * right panel) opens beside the note, the way Emacs opens a link in the other
 * window; links followed from there replace it, with ‹ to go back.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import NoteList from './NoteList'
import NotePane, { type NotePaneHandle } from './NotePane'
import MetaPanel from './MetaPanel'
import { getJson, resolveLink, type Summary, type Target } from './shared'

type Pane = 'main' | 'beside'
type Panels = { left: boolean; right: boolean }
const PANELS_KEY = 'janki:org-panels'

function usePanels(): [Panels, (c: Partial<Panels>) => void] {
  const [panels, set] = useState<Panels>({ left: true, right: true })
  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PANELS_KEY) ?? 'null')
      if (p && typeof p.left === 'boolean' && typeof p.right === 'boolean') set(p)
    } catch { /* both open */ }
  }, [])
  const change = useCallback((c: Partial<Panels>) => set((p) => {
    const next = { ...p, ...c }
    try { localStorage.setItem(PANELS_KEY, JSON.stringify(next)) } catch { /* not kept */ }
    return next
  }), [])
  return [panels, change]
}

const btn = 'shrink-0 rounded px-1.5 py-0.5 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-900'

function Fold({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  return (
    <button onClick={onClick} title="Fold this panel away" aria-label={`Fold the ${side} panel`} className={`${btn} max-lg:hidden`}>
      {side === 'left' ? '«' : '»'}
    </button>
  )
}

function Rail({ side, label, onClick }: { side: 'left' | 'right'; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} title="Unfold" aria-label={`Unfold the ${side} panel`}
      className="flex h-full w-full flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white py-3 text-xs text-gray-500 hover:border-gray-300 hover:text-gray-900">
      <span aria-hidden>{side === 'left' ? '»' : '«'}</span>
      <span className="[writing-mode:vertical-rl]">{label}</span>
    </button>
  )
}

export default function OrgApp({ initial }: { initial: string | null }) {
  const [notes, setNotes] = useState<Summary[] | null>(null)
  const [listError, setListError] = useState('')
  const [main, setMain] = useState<Target | null>(initial ? { rkey: initial } : null)
  const [beside, setBeside] = useState<Target[]>([])
  const [active, setActive] = useState<Pane>('main')
  const [metaKey, setMetaKey] = useState(0)
  const [panels, setPanels] = usePanels()
  const [linkError, setLinkError] = useState('')
  const panes = { main: useRef<NotePaneHandle>(null), beside: useRef<NotePaneHandle>(null) }
  const search = useRef<HTMLInputElement>(null)
  const side = beside.at(-1) ?? null

  useEffect(() => {
    getJson<{ notes: Summary[] }>('/api/notes/notes')
      .then(({ notes }) => {
        setNotes(notes)
        // With nothing asked for, open the note edited last.
        setMain((m) => m ?? (notes[0] ? { rkey: notes[0].rkey } : null))
      })
      .catch((e) => setListError(e.message === 'Unauthorized' ? 'Link a Bluesky account to use your notes.' : e.message))
  }, [])

  // The address bar says which note is open, so a reload or a bookmark comes back to it.
  useEffect(() => {
    if (!main) return
    const url = `/org?n=${main.rkey}`
    if (location.pathname + location.search !== url) history.replaceState(history.state, '', url)
  }, [main])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, [contenteditable="true"]')) return
      if (e.key === 'Escape' && side) { setBeside((s) => s.slice(0, -1)); return }
      if (e.key === '/') { e.preventDefault(); if (!panels.left) setPanels({ left: true }); setTimeout(() => search.current?.focus(), 0) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [panels.left, setPanels, side])

  const openMain = useCallback((t: Target) => { setMain(t); setActive('main') }, [])
  const openBeside = useCallback((t: Target) => {
    setBeside((stack) => (stack.at(-1)?.rkey === t.rkey ? [...stack.slice(0, -1), t] : [...stack, t].slice(-30)))
    setActive('beside')
  }, [])

  const follow = useCallback(async (target: string, fromPath: string | null) => {
    setLinkError('')
    try {
      const t = await resolveLink(target, fromPath)
      if (t) openBeside({ ...t, n: Date.now() })
    } catch (e) {
      setLinkError(`That link goes nowhere: ${(e as Error).message}`)
    }
  }, [openBeside])

  const saved = useCallback((rkey: string, title: string | null) => {
    setNotes((list) => {
      if (!list) return list
      const at = list.findIndex((n) => n.rkey === rkey)
      if (at < 0) return list
      const n = { ...list[at], updatedAt: new Date().toISOString(), ...(title ? { title } : {}) }
      return [n, ...list.slice(0, at), ...list.slice(at + 1)]
    })
    setMetaKey((k) => k + 1)
  }, [])

  const make = async () => {
    const title = prompt('Title of the new note?')?.trim()
    if (!title) return
    try {
      const made = await getJson<{ rkey: string; path: string }>('/api/notes/files', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title }),
      })
      setNotes((list) => [{ rkey: made.rkey, title, path: made.path, tags: [], updatedAt: new Date().toISOString() }, ...(list ?? [])])
      openMain({ rkey: made.rkey })
    } catch (e) {
      setListError((e as Error).message)
    }
  }

  const swap = () => {
    if (!side || !main) return
    setMain(side)
    setBeside((stack) => [...stack.slice(0, -1), main])
    setActive('main')
  }

  const metaFor = active === 'beside' && side ? side : main
  const cols = {
    '--l': panels.left ? 'minmax(0,1fr)' : '2.25rem',
    '--r': panels.right ? 'minmax(0,1fr)' : '2.25rem',
  } as React.CSSProperties

  return (
    <div data-org="grid" className="grid gap-3 p-3 lg:h-[calc(100dvh-3.5rem)] lg:grid-cols-[var(--l)_minmax(0,3fr)_var(--r)]" style={cols}>
      <aside data-org="list" className="min-h-0 max-lg:h-[45vh] lg:h-full">
        {panels.left ? (
          <div className="flex h-full flex-col rounded-xl border border-gray-200 bg-white p-2">
            <div className="flex items-center pb-1">
              <h1 className="flex-1 px-1 text-sm font-semibold text-gray-900">Org</h1>
              {notes && <span className="px-1 text-[11px] text-gray-400">{notes.length.toLocaleString()} notes</span>}
              <Fold side="left" onClick={() => setPanels({ left: false })} />
            </div>
            <div className="min-h-0 flex-1">
              <NoteList ref={search} notes={notes} error={listError} current={main?.rkey ?? null} onNew={() => void make()}
                onOpen={(t, toSide) => (toSide ? openBeside(t) : openMain(t))} />
            </div>
          </div>
        ) : <Rail side="left" label="Notes · search" onClick={() => setPanels({ left: true })} />}
      </aside>

      <div data-org="panes" className="flex min-h-0 min-w-0 flex-col gap-3 lg:h-full lg:flex-row">
        {linkError && (
          <p className="fixed left-1/2 top-16 z-50 cursor-pointer -translate-x-1/2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 shadow"
            onClick={() => setLinkError('')}>{linkError}</p>
        )}
        <div className="min-h-0 min-w-0 flex-1">
          {main
            ? <NotePane key={main.rkey} ref={panes.main} target={main} onFollow={follow} onSaved={saved}
                active={!!side && active === 'main'} onFocus={() => setActive('main')} />
            : <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-gray-300 text-sm text-gray-400">
                {notes?.length === 0 ? 'No notes yet.' : 'Pick a note on the left.'}
              </div>}
        </div>
        {side && (
          <div className="min-h-0 min-w-0 flex-1">
            <NotePane key={side.rkey} ref={panes.beside} target={side} onFollow={follow} onSaved={saved}
              active={active === 'beside'} onFocus={() => setActive('beside')}
              actions={<>
                {beside.length > 1 && <button className={btn} title="Back" aria-label="Back" onClick={() => setBeside((s) => s.slice(0, -1))}>‹</button>}
                <button className={btn} title="Swap with the main note" aria-label="Swap" onClick={swap}>⇄</button>
                <button className={btn} title="Close (Esc closes one at a time)" aria-label="Close" onClick={() => { setBeside([]); setActive('main') }}>✕</button>
              </>} />
          </div>
        )}
      </div>

      <aside data-org="meta" className="min-h-0 lg:h-full">
        {panels.right ? (
          <div className="flex h-full flex-col rounded-xl border border-gray-200 bg-white p-3">
            <div className="flex justify-end"><Fold side="right" onClick={() => setPanels({ right: false })} /></div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <MetaPanel rkey={metaFor?.rkey ?? null} refreshKey={metaKey} onOpen={openBeside}
                label={side ? (active === 'beside' ? 'Beside' : 'Main') : undefined}
                onJump={(idx) => panes[active === 'beside' && side ? 'beside' : 'main'].current?.revealHeading(idx)} />
            </div>
          </div>
        ) : <Rail side="right" label="Links · headings" onClick={() => setPanels({ right: true })} />}
      </aside>
    </div>
  )
}
