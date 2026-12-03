'use client'

/**
 * Org links opened beside the page, the way Emacs opens a link in the other window.
 *
 * Clicking an `id:` or `file:` link puts that note in a column on the right. Several
 * can be open at once: the newest goes on top, opening one that is already there
 * moves it to the top instead of opening it twice, and each one can be folded,
 * popped out into its own window, or closed. A link inside a side note opens
 * another side note. A link inside a popped-out window opens another popped-out
 * window, so a window you pulled out stays where you put it.
 *
 * `https:` links are web pages and open in a new tab, as they always have.
 *
 * The column also has a search box, for opening any org note by its name or its
 * text without a link to it. Ctrl+Shift+F, or the button at the bottom right,
 * opens the column at the search box when nothing is open.
 */
import { createContext, Fragment, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import OrgText from '@/app/quilt/org/OrgText'
import { orgFilePath } from '@/lib/orgFileLink'
import { ResizeHandle, usePanelWidth } from '@/components/ResizeHandle'

/** A note to show: by org id, by the path of the file whose note it is, or by its record key (a whole file). */
export type NoteRef = { id: string } | { file: string } | { rkey: string }

const keyOf = (r: NoteRef) => ('id' in r ? `id:${r.id}` : 'file' in r ? `file:${r.file}` : `rkey:${r.rkey}`)
const query = (r: NoteRef) =>
  'id' in r ? `id=${encodeURIComponent(r.id)}` : 'file' in r ? `file=${encodeURIComponent(r.file)}` : `rkey=${encodeURIComponent(r.rkey)}`

/** The note an org link target points at; null for web links and anything else. */
export function noteRefOf(target: string, from = ''): NoteRef | null {
  if (target.startsWith('id:')) return { id: target.slice(3).split('::')[0] }
  const file = orgFilePath(target, from)
  return file ? { file } : null
}

/** Opens a note in a window of its own. Each call is a new window. */
export function popOut(ref: NoteRef) {
  window.open(`/next/note?${query(ref)}`, '_blank', 'popup,width=560,height=760')
}

/** Follows a web link; returns false when the target is not one. */
function openWeb(target: string): boolean {
  if (!/^https?:\/\//.test(target)) return false
  window.open(target, '_blank', 'noopener')
  return true
}

type Opener = (target: string, from?: string) => void

/** Outside a NotePanels column (a popped-out window), notes open as new windows. */
const OpenNote = createContext<Opener>((target, from) => {
  if (openWeb(target)) return
  const ref = noteRefOf(target, from)
  if (ref) popOut(ref)
})

export const useOpenNote = () => useContext(OpenNote)

const ORG_LINK = /\[\[([^\]]+)\](?:\[([^\]]*)\])?\]/g

/**
 * One line of org text, such as a task title, with its links clickable and the
 * rest as plain text. Clicks stop here, so a link inside a clickable row opens
 * the link and not the row.
 */
export function OrgInline({ text, from }: { text: string; from?: string }) {
  const open = useOpenNote()
  if (!text.includes('[[')) return <>{text}</>
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(ORG_LINK)) {
    out.push(<Fragment key={`t${m.index}`}>{text.slice(last, m.index)}</Fragment>)
    const target = m[1]
    const go = (e: { stopPropagation: () => void; preventDefault: () => void }) => { e.stopPropagation(); e.preventDefault(); open(target, from) }
    out.push(
      <span key={`l${m.index}`} role="link" tabIndex={0} title={target}
        className="cursor-pointer text-sky-800 underline decoration-sky-300 underline-offset-2 hover:decoration-sky-700"
        onClick={go} onKeyDown={(e) => e.key === 'Enter' && go(e)}>
        {m[2] || m[1]}
      </span>,
    )
    last = m.index! + m[0].length
  }
  out.push(<Fragment key="end">{text.slice(last)}</Fragment>)
  return <>{out}</>
}

type Note = { id: string; title: string; text: string; file: string; rkey?: string; sha?: string }

function useNote(ref: NoteRef) {
  const [note, setNote] = useState<Note | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [round, setRound] = useState(0)
  const q = query(ref)
  useEffect(() => {
    let live = true
    setError(null)
    fetch(`/api/org/node?${q}`)
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not read the note'); return j })
      .then((j) => live && setNote(j))
      .catch((e) => live && setError(String(e.message ?? e)))
    return () => { live = false }
  }, [q, round])
  const reload = useCallback(() => setRound((n) => n + 1), [])
  return { note, error, reload }
}

/**
 * Saves a note's text: a whole file (no org id) through the Org app's file API,
 * otherwise the text under the note's heading. Either refuses if the note
 * changed since it was read.
 */
async function saveNote(note: Note, text: string) {
  const res = note.rkey
    ? await fetch(`/api/notes/files/${encodeURIComponent(note.rkey)}`, {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, expectedSha: note.sha ?? null }),
      })
    : await fetch('/api/org/node', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: note.id, expected: note.text, text }),
      })
  if (res.ok) return
  const j = await res.json().catch(() => ({}))
  throw new Error(res.status === 409 ? 'This note changed elsewhere since you opened it. Cancel to reload it.' : j.error ?? 'Could not save the note')
}

/** The note's text in a box to edit. Ctrl+Enter or Ctrl+S saves, Escape cancels. */
function NoteEditor({ note, onDone }: { note: Note; onDone: (saved: boolean) => void }) {
  const [text, setText] = useState(note.text)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.focus()
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight + 4, window.innerHeight * 0.55)}px`
  }, [])
  const save = async () => {
    if (text === note.text) return onDone(false)
    setBusy(true); setError(null)
    try { await saveNote(note, text); onDone(true) } catch (e) { setError(String((e as Error).message ?? e)); setBusy(false) }
  }
  return (
    <div className="space-y-1.5">
      <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} spellCheck
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key === 's')) { e.preventDefault(); if (!busy) save() }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onDone(false) }
        }}
        className="block min-h-[8rem] w-full resize-y rounded border border-gray-300 bg-white p-2 font-mono text-xs text-gray-800 focus:border-sky-500 focus:outline-none" />
      {error && <p className="text-xs text-red-700">{error}</p>}
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-[11px] text-gray-400">Ctrl+Enter saves · Esc cancels</span>
        <button className={btn} onClick={() => onDone(false)} disabled={busy}>Cancel</button>
        <button onClick={save} disabled={busy}
          className="rounded bg-sky-700 px-2 py-0.5 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-50">
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  )
}

/** A note's text, or the box to edit it, and the reload after a save. */
function EditableNote({ note, editing, setEditing, reload }: { note: Note; editing: boolean; setEditing: (on: boolean) => void; reload: () => void }) {
  return editing
    ? <NoteEditor key={note.sha ?? note.text} note={note} onDone={(saved) => { setEditing(false); if (saved) reload() }} />
    : <div onDoubleClick={() => setEditing(true)} title="Double-click to edit"><NoteBody note={note} /></div>
}

/** A note's text, its links opening through whatever opener is around it. */
export function NoteBody({ note }: { note: Note }) {
  const open = useOpenNote()
  return note.text.trim()
    ? <div className="text-sm text-gray-800"><OrgText text={note.text} known={() => true} onFollow={() => {}} onLink={(t) => open(t, note.file)} /></div>
    : <p className="text-xs italic text-gray-400">This note has no text under its heading.</p>
}

/** The full page of a popped-out window. */
export function NoteWindow({ target }: { target: NoteRef }) {
  const { note, error, reload } = useNote(target)
  const [editing, setEditing] = useState(false)
  useEffect(() => { if (note) document.title = note.title }, [note])
  return (
    <div className="mx-auto max-w-2xl px-5 py-4">
      {error && <p className="text-sm text-red-700">{error}</p>}
      {!note && !error && <p className="text-sm text-gray-400">Reading…</p>}
      {note && (
        <>
          <div className="mb-3 flex items-baseline gap-2 border-b border-gray-200 pb-2">
            <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-gray-900">{note.title}</h1>
            {!editing && <button className={btn} onClick={() => setEditing(true)}>Edit</button>}
            {note.rkey
              ? <a href={`/org?n=${encodeURIComponent(note.rkey)}`} target="_blank" rel="noreferrer"
                  className="text-xs text-gray-500 hover:text-sky-800">in Org ↗</a>
              : <a href={`/quilt/org?focus=${encodeURIComponent(note.id)}`} target="_blank" rel="noreferrer"
                  className="text-xs text-gray-500 hover:text-sky-800">on the graph ↗</a>}
          </div>
          <EditableNote note={note} editing={editing} setEditing={setEditing} reload={reload} />
        </>
      )}
    </div>
  )
}

const btn = 'rounded px-1.5 py-0.5 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-900'

function SidePanel({ r, folded, onFold, onClose }: { r: NoteRef; folded: boolean; onFold: () => void; onClose: () => void }) {
  const { note, error, reload } = useNote(r)
  const [editing, setEditing] = useState(false)
  return (
    <section className="rounded-lg border border-gray-200 bg-white shadow-sm">
      <header className="flex items-center gap-1 border-b border-gray-100 px-2 py-1.5">
        <button onClick={onFold} className="min-w-0 flex-1 truncate text-left text-sm font-medium text-gray-900"
          aria-expanded={!folded} title={folded ? 'Show' : 'Fold'}>
          <span className="mr-1 inline-block w-3 text-gray-400">{folded ? '▸' : '▾'}</span>
          {note?.title ?? ('file' in r ? r.file : 'Note')}
        </button>
        {note && !editing && (
          <button className={btn} title="Edit this note" aria-label="Edit"
            onClick={() => { setEditing(true); if (folded) onFold() }}>✎</button>
        )}
        <button className={btn} title="Pop out into its own window" aria-label="Pop out"
          onClick={() => { popOut(r); onClose() }}>⧉</button>
        <button className={btn} title="Close" aria-label="Close" onClick={onClose}>✕</button>
      </header>
      {!folded && (
        <div className="max-h-[60vh] overflow-y-auto px-3 py-2">
          {error && <p className="text-xs text-red-700">{error}</p>}
          {!note && !error && <p className="text-xs text-gray-400">Reading…</p>}
          {note && <EditableNote note={note} editing={editing} setEditing={setEditing} reload={reload} />}
        </div>
      )}
    </section>
  )
}

type Hit = { rkey: string; idx: number; orgId: string | null; title: string; olp: string[]; snippet?: string }

/** Where a search hit opens: its org id, or else (a file with no :ID:) the whole file. */
const refOfHit = (h: Hit): NoteRef | null => (h.orgId ? { id: h.orgId } : h.idx === 0 ? { rkey: h.rkey } : null)

/** ⟦match⟧ in a search snippet, as marked text. */
function Snippet({ text }: { text: string }) {
  return <>{text.split(/(⟦[^⟧]*⟧)/).map((part, i) =>
    part.startsWith('⟦') ? <mark key={i} className="rounded-sm bg-amber-100 px-0.5 text-gray-900">{part.slice(1, -1)}</mark> : part)}</>
}

/**
 * Finds any org note by name, then by text, and opens the one picked in the column.
 * Arrow keys move, Enter opens (Shift+Enter pops it out), Escape clears, then leaves.
 */
function NoteSearch({ onPick, onLeave, focusKey }: { onPick: (r: NoteRef, out: boolean) => void; onLeave: () => void; focusKey: number }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ q: string; names: Hit[]; text: Hit[] } | null>(null)
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (focusKey) input.current?.focus() }, [focusKey])

  useEffect(() => {
    const query = q.trim()
    if (!query) { setHits(null); return }
    const ctl = new AbortController()
    const t = setTimeout(async () => {
      try {
        const get = (u: string) => fetch(u, { signal: ctl.signal }).then((r) => r.json()).then((j) => (j.hits ?? []) as Hit[])
        const [names, text] = await Promise.all([
          get(`/api/notes/find?q=${encodeURIComponent(query)}&limit=15`),
          get(`/api/notes/search?q=${encodeURIComponent(query)}&limit=30`),
        ])
        const seen = new Set(names.map((h) => `${h.rkey}:${h.idx}`))
        setHits({
          q: query,
          names: names.filter((h) => refOfHit(h)),
          text: text.filter((h) => refOfHit(h) && !seen.has(`${h.rkey}:${h.idx}`)),
        })
        setAt(0)
      } catch { /* a newer search replaced it */ }
    }, 150)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q])

  const all = hits ? [...hits.names, ...hits.text] : []
  const pick = (h: Hit, out: boolean) => { const r = refOfHit(h); if (r) onPick(r, out) }
  const row = (h: Hit, i: number) => (
    <li key={`${h.rkey}:${h.idx}`}>
      <button onMouseEnter={() => setAt(i)} onClick={(e) => pick(h, e.shiftKey)}
        title="Click opens it here · Shift+click pops it out"
        className={`block w-full rounded-md px-2 py-1 text-left ${i === at ? 'bg-sky-50' : 'hover:bg-gray-100'}`}>
        <span className={`block truncate text-sm ${i === at ? 'text-sky-900' : 'text-gray-800'}`}>{h.title}</span>
        {h.olp.length > 0 && <span className="block truncate text-[11px] text-gray-400">in {h.olp.join(' › ')}</span>}
        {h.snippet && <span className="mt-0.5 line-clamp-2 block text-xs text-gray-600"><Snippet text={h.snippet} /></span>}
      </button>
    </li>
  )
  const label = 'px-2 pb-0.5 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400'

  return (
    <div className="border-b border-gray-200 px-2 py-2">
      <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} type="search" placeholder="Find any org note…"
        aria-label="Find any org note"
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); if (q) setQ(''); else { input.current?.blur(); onLeave() } }
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(a + 1, all.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(a - 1, 0)) }
          if (e.key === 'Enter' && all[at]) { e.preventDefault(); pick(all[at], e.shiftKey) }
        }}
        className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
      {hits && (
        <div className="mt-1 max-h-[45vh] overflow-y-auto">
          <h3 className={label}>By name</h3>
          <ul>{hits.names.map((h, i) => row(h, i))}</ul>
          {hits.names.length === 0 && <p className="px-2 text-xs text-gray-400">No note by that name</p>}
          <h3 className={label}>In the text</h3>
          <ul>{hits.text.map((h, i) => row(h, hits.names.length + i))}</ul>
          {hits.text.length === 0 && <p className="px-2 text-xs text-gray-400">No text matches “{hits.q}”</p>}
        </div>
      )}
    </div>
  )
}

/** The most notes kept open beside the page; the oldest closes past this. */
const MOST = 6

/**
 * Wraps a page so org links in it open beside it. While notes are open the page
 * makes room for the column on wide screens; on narrow ones the column lies over it.
 */
export function NotePanels({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ ref: NoteRef; folded: boolean }[]>([])
  // Shown with nothing open after Ctrl+Shift+F or the Find button; bumping it focuses the search box.
  const [searching, setSearching] = useState(0)
  // The column's width, dragged at its left edge; the page makes the same room for it on a wide screen.
  const [width, setWidth, resetWidth] = usePanelWidth('notes:column', 440, 300, 1000)
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const q = window.matchMedia('(min-width: 1280px)')
    const on = () => setWide(q.matches)
    on()
    q.addEventListener('change', on)
    return () => q.removeEventListener('change', on)
  }, [])

  const show = useCallback((ref: NoteRef) => {
    setOpen((list) => [{ ref, folded: false }, ...list.filter((p) => keyOf(p.ref) !== keyOf(ref))].slice(0, MOST))
  }, [])

  const opener = useCallback<Opener>((target, from) => {
    if (openWeb(target)) return
    const ref = noteRefOf(target, from)
    if (ref) show(ref)
  }, [show])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'f' || !e.shiftKey || !(e.ctrlKey || e.metaKey) || e.altKey) return
      e.preventDefault()
      setSearching((n) => n + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Escape closes the newest, unless you are typing somewhere.
  useEffect(() => {
    if (!open.length) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.key !== 'Escape' || el.closest('input, textarea, [contenteditable="true"]')) return
      setOpen((list) => list.slice(1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open.length])

  return (
    <OpenNote.Provider value={opener}>
      <div style={(open.length || searching) && wide ? { paddingRight: width } : undefined}>{children}</div>
      {!open.length && !searching && (
        <button onClick={() => setSearching(1)} title="Find any org note (Ctrl+Shift+F)"
          className="fixed bottom-4 right-4 z-30 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-600 shadow-sm hover:text-sky-800">
          Find note
        </button>
      )}
      {(open.length > 0 || searching > 0) && (
        <aside style={{ maxWidth: width }} className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-gray-200 bg-gray-50/95 shadow-xl backdrop-blur xl:shadow-none">
          <ResizeHandle side="right" width={width} onWidth={setWidth} onReset={resetWidth} min={300} max={1000} offset="0px" className="hidden sm:block" />
          <div className="flex items-center gap-2 border-b border-gray-200 px-3 py-2">
            <span className="flex-1 text-xs font-medium uppercase tracking-wide text-gray-500">
              {open.length === 0 ? 'Notes' : open.length === 1 ? 'Open note' : `${open.length} open notes`}
            </span>
            {open.length > 1 && (
              <button className={btn} onClick={() => setOpen((l) => l.map((p) => ({ ...p, folded: true })))}>Fold all</button>
            )}
            <button className={btn} onClick={() => { setOpen([]); setSearching(0) }}>{open.length > 1 ? 'Close all' : 'Close'}</button>
          </div>
          <NoteSearch focusKey={searching}
            onPick={(r, out) => (out ? popOut(r) : show(r))}
            onLeave={() => { if (!open.length) setSearching(0) }} />
          <div className="flex-1 space-y-2 overflow-y-auto p-2">
            {open.map((p, i) => (
              <SidePanel key={keyOf(p.ref)} r={p.ref} folded={p.folded}
                onFold={() => setOpen((l) => l.map((q, j) => (j === i ? { ...q, folded: !q.folded } : q)))}
                onClose={() => { if (open.length === 1) setSearching(0); setOpen((l) => l.filter((_, j) => j !== i)) }} />
            ))}
          </div>
        </aside>
      )}
    </OpenNote.Provider>
  )
}
