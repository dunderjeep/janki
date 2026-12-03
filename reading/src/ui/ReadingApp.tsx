'use client'
/**
 * Reading: what is waiting to be read, and a quiet reader.
 *
 *   the list, and search   |   the document   |   about it: find, details, contents, links, appearance
 *
 * The side panels fold away, as in Org. Things arrive from Mail ("Read later"
 * sends the email here and deletes it from the mailbox), from a file (PDF,
 * HTML, Markdown, text: pick it or drop it on the page) or pasted in.
 *
 * Search on the left looks through every document's words and shows where
 * each matched; opening one marks the matches and goes to the first. Find on
 * the right searches the open document. The reader shows HTML and Markdown
 * cleaned (no styles, no scripts, remote images only when asked) in your type
 * size, font and colours, and remembers how far down you got. An email can
 * also be seen as sent, in a sandbox. PDFs open in the browser's own viewer.
 *
 * Something to keep rather than read (a receipt, a reference) is filed in a
 * folder such as Receipts: off To read, and found again under Filed.
 *
 * Keys: j / k next and previous, f finished, - / = type size, space to page,
 * / search the list, n / N next and previous match, Esc back to the list.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { DocumentSummary, DocumentView, Folder, Shelf } from '../lib/store'
import { findPattern, PROSE_CSS, readable } from './clean'
import MetaPanel, { minutes, THEMES, type Contents, type Prefs } from './MetaPanel'

export type ReadingAppProps = {
  documents: DocumentSummary[]
  /** How many are still to read. */
  unread: number
  /** The folders things are filed in for reference. */
  folders: Folder[]
}

/** Offered as folders before anything is filed in them. */
const STARTER_FOLDERS = ['Receipts', 'Reference']

async function api<T = { ok: true }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const res = await fetch(`/api/reading/${path}`, {
    method,
    headers: body && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? body : body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`)
  return data as T
}

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const btn = 'rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-amber-600 disabled:opacity-50'
const primary = 'rounded-lg bg-amber-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50'
const fold = 'shrink-0 rounded px-1.5 py-0.5 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-900'
const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)
}

function shortDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
}

const SOURCE: Record<string, string> = { mail: 'Email', upload: 'File', paste: 'Pasted' }

// ── Kept in this browser: the reader's settings and which panels are open ─────

function useStored<T extends object>(key: string, initial: T): [T, (p: Partial<T>) => void] {
  const [value, setValue] = useState(initial)
  useEffect(() => {
    try { setValue({ ...initial, ...JSON.parse(localStorage.getItem(key) ?? '{}') }) } catch { /* defaults */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const set = useCallback((p: Partial<T>) => setValue((old) => {
    const next = { ...old, ...p }
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* not kept */ }
    return next
  }), [key])
  return [value, set]
}

const DEFAULT_PREFS: Prefs = { size: 19, theme: 'light', font: 'serif', wide: false }

function Fold({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  return (
    <button onClick={onClick} title="Fold this panel away" aria-label={`Fold the ${side} panel`} className={`${fold} max-lg:hidden`}>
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

/** A search snippet: the matches came marked between \u0001 and \u0002. */
function Snippet({ text }: { text: string }) {
  const parts: ReactNode[] = []
  text.split('\u0001').forEach((chunk, i) => {
    if (i === 0) { parts.push(chunk); return }
    const [hit, rest = ''] = chunk.split('\u0002')
    parts.push(<mark key={i} className="rounded bg-amber-200 px-0.5 text-gray-900">{hit}</mark>, rest)
  })
  return <span className="mt-1 line-clamp-3 block text-xs leading-snug text-gray-600">{parts}</span>
}

// ── The list ──────────────────────────────────────────────────────────────────

function Row({ d, open, onOpen }: { d: DocumentSummary; open: boolean; onOpen: () => void }) {
  const unopened = !d.openedAt && !d.finishedAt
  return (
    <button onClick={onOpen} className={`block w-full rounded-lg px-2 py-2 text-left hover:bg-amber-50 ${open ? 'bg-amber-50 ring-1 ring-amber-200' : ''}`}>
      <span className="flex items-baseline justify-between gap-2">
        <span className={`line-clamp-2 text-sm ${unopened ? 'font-semibold text-gray-900' : 'text-gray-800'}`}>{d.title}</span>
        {/* In the reader's own time zone and language, which the server can't know: the browser's text wins. */}
        <span className="shrink-0 text-[11px] text-gray-500" suppressHydrationWarning>{shortDate(d.addedAt)}</span>
      </span>
      <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-gray-500">
        <span className="truncate">{[d.byline, SOURCE[d.source] ?? d.source, d.kind === 'pdf' ? 'PDF' : minutes(d.words)].filter(Boolean).join(' · ')}</span>
        {d.filedIn
          ? <span className="ml-auto shrink-0 text-sky-800">▤ {d.filedIn}</span>
          : d.finishedAt && <span className="ml-auto shrink-0 text-emerald-700">✓ read</span>}
      </span>
      {d.snippet && <Snippet text={d.snippet} />}
      {!d.finishedAt && !d.filedIn && d.progress > 0.02 && (
        <span className="mt-1.5 block h-0.5 w-full overflow-hidden rounded bg-gray-100" aria-label={`${Math.round(d.progress * 100)}% read`}>
          <span className="block h-full bg-amber-600" style={{ width: `${Math.round(d.progress * 100)}%` }} />
        </span>
      )}
    </button>
  )
}

type HostProject = { id: string; title: string; group: string; section?: string }

/**
 * Filing it away for reference: a folder already used, a starter one, or a
 * new name; under a project (when the host has projects); or unfiling.
 */
export function FileMenu({ doc, folders, onFile, onProject }: {
  doc: DocumentSummary
  folders: Folder[]
  onFile: (folder: string | null) => void
  onProject: (project: HostProject) => void
}) {
  const [openMenu, setOpenMenu] = useState(false)
  const [name, setName] = useState('')
  const [projects, setProjects] = useState<HostProject[] | null>(null)
  const [findProject, setFindProject] = useState('')
  useEffect(() => { setOpenMenu(false); setName(''); setFindProject('') }, [doc.id])
  // The host's projects, fetched the first time the menu opens.
  useEffect(() => {
    if (!openMenu || projects) return
    api<{ projects: HostProject[] }>('projects').then((r) => setProjects(r.projects)).catch(() => setProjects([]))
  }, [openMenu, projects])
  const [findIn, setFindIn] = useState<Record<string, string>>({})
  useEffect(() => { setFindIn({}) }, [doc.id])
  const pq = findProject.trim().toLowerCase()
  // Places with a section (jobs) get a block of their own; the rest are projects.
  const plain = (projects ?? []).filter((p) => !p.section)
  const sections = [...new Set((projects ?? []).flatMap((p) => (p.section ? [p.section] : [])))]
  const shownProjects = plain.filter((p) => !pq || p.title.toLowerCase().includes(pq))
  const fold = (t: string) => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const shownIn = (section: string) => {
    const words = fold(findIn[section] ?? '').split(/\s+/).filter(Boolean)
    return (projects ?? []).filter((p) => p.section === section && words.every((w) => fold(p.title).includes(w))).slice(0, words.length ? 8 : 5)
  }
  const names = [...new Set([...folders.map((f) => f.name), ...STARTER_FOLDERS])].sort((a, b) => a.localeCompare(b))
  const choose = (f: string | null) => { setOpenMenu(false); setName(''); onFile(f) }
  return (
    <span className="relative">
      <button className={btn} onClick={() => setOpenMenu((o) => !o)} aria-expanded={openMenu}
        title={doc.filedIn ? `Filed in ${doc.filedIn}: move it, or unfile it` : 'Keep it for reference, in a folder such as Receipts (e)'}>
        {doc.filedIn ? `▤ ${doc.filedIn}` : '▤ File…'}
      </button>
      {openMenu && (
        <>
          <span className="fixed inset-0 z-30" onClick={() => setOpenMenu(false)} aria-hidden />
          <span className="absolute right-0 top-full z-40 mt-1 block w-64 rounded-lg border border-gray-200 bg-white p-1.5 text-left shadow-lg">
            <span className="block px-1.5 pb-1 text-[11px] uppercase tracking-wide text-gray-500">File it in</span>
            {names.map((n) => (
              <button key={n} onClick={() => choose(n)} disabled={n === doc.filedIn}
                className="flex w-full items-center justify-between rounded px-1.5 py-1 text-sm text-gray-800 hover:bg-amber-50 disabled:font-semibold disabled:hover:bg-transparent">
                <span className="truncate">▤ {n}</span>
                <span className="text-[11px] text-gray-400">{n === doc.filedIn ? 'here' : folders.find((f) => f.name === n)?.count ?? ''}</span>
              </button>
            ))}
            <form className="mt-1 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (name.trim()) choose(name.trim()) }}>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New folder…" aria-label="New folder" autoFocus
                onKeyDown={(e) => { if (e.key === 'Escape') setOpenMenu(false) }}
                className="min-w-0 flex-1 rounded border border-gray-200 px-1.5 py-0.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" />
              <button className={btn} disabled={!name.trim()}>File</button>
            </form>
            {sections.map((section) => {
              const shown = shownIn(section)
              const total = (projects ?? []).filter((p) => p.section === section).length
              return (
                <span key={section} className="mt-2 block border-t border-gray-100 pt-1.5">
                  <span className="block px-1.5 pb-1 text-[11px] uppercase tracking-wide text-gray-500">Under a {section}</span>
                  <input value={findIn[section] ?? ''} onChange={(e) => setFindIn((f) => ({ ...f, [section]: e.target.value }))}
                    placeholder={`Find one of ${total} ${section}s…`} aria-label={`Find a ${section}`}
                    onKeyDown={(e) => { if (e.key === 'Escape') setOpenMenu(false); if (e.key === 'Enter' && shown[0]) { e.preventDefault(); setOpenMenu(false); onProject(shown[0]) } }}
                    className="mb-1 w-full rounded border border-gray-200 px-1.5 py-0.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" />
                  <span className="block max-h-48 overflow-y-auto">
                    {shown.map((p) => (
                      <button key={p.id} onClick={() => { setOpenMenu(false); onProject(p) }} title={`Linked from the ${section}, and filed here under its name`}
                        className="flex w-full items-center rounded px-1.5 py-1 text-left text-sm text-gray-800 hover:bg-amber-50">
                        <span className="truncate">{p.title}</span>
                      </button>
                    ))}
                    {shown.length === 0 && <span className="block px-1.5 text-xs text-gray-400">No {section} matches.</span>}
                  </span>
                </span>
              )
            })}
            {(projects === null || plain.length > 0) && (
              <span className="mt-2 block border-t border-gray-100 pt-1.5">
                <span className="block px-1.5 pb-1 text-[11px] uppercase tracking-wide text-gray-500">Under a project</span>
                {projects === null ? <span className="block px-1.5 text-xs text-gray-400">Loading…</span> : (
                  <>
                    {plain.length > 6 && (
                      <input value={findProject} onChange={(e) => setFindProject(e.target.value)} placeholder="Find a project…" aria-label="Find a project"
                        onKeyDown={(e) => { if (e.key === 'Escape') setOpenMenu(false); if (e.key === 'Enter' && shownProjects[0]) { e.preventDefault(); setOpenMenu(false); onProject(shownProjects[0]) } }}
                        className="mb-1 w-full rounded border border-gray-200 px-1.5 py-0.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" />
                    )}
                    <span className="block max-h-48 overflow-y-auto">
                      {shownProjects.map((p) => (
                        <button key={p.id} onClick={() => { setOpenMenu(false); onProject(p) }} title={`On ${p.title}'s Documents tab, and filed here under its name`}
                          className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-sm text-gray-800 hover:bg-amber-50">
                          <span className="truncate">{p.title}</span>
                          <span className="shrink-0 text-[11px] text-gray-400">{p.group}</span>
                        </button>
                      ))}
                      {shownProjects.length === 0 && <span className="block px-1.5 text-xs text-gray-400">No project matches.</span>}
                    </span>
                  </>
                )}
              </span>
            )}
            {doc.filedIn && (
              <button onClick={() => choose(null)} className="mt-1 w-full rounded px-1.5 py-1 text-left text-xs text-gray-600 hover:bg-gray-100">
                Unfile: back on the list
              </button>
            )}
          </span>
        </>
      )}
    </span>
  )
}

/** Adding: pick files (or drop them anywhere on the page), or paste text in. */
function AddPanel({ onAdded, onClose, upload }: { onAdded: (id: string) => void; onClose: () => void; upload: (files: File[]) => Promise<void> }) {
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [markdown, setMarkdown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  return (
    <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50/60 p-2">
      <div className="flex items-center gap-2">
        <button className={primary} onClick={() => picker.current?.click()}>Choose files…</button>
        <button className="ml-auto text-xs text-gray-500 hover:underline" onClick={onClose}>Close</button>
        <input ref={picker} type="file" multiple hidden accept=".pdf,.html,.htm,.xhtml,.md,.markdown,.txt,.text,.org,text/*,application/pdf"
          onChange={async (e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) await upload(f) }} />
      </div>
      <p className="mt-1 text-[11px] text-gray-500">PDF, HTML, Markdown or text, up to 40 MB. Or drop files on the page.</p>
      <form className="mt-2 space-y-1.5" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError('')
        try {
          const r = await api<{ id: string }>('documents', 'POST', { title, text, kind: markdown ? 'markdown' : 'text' })
          setTitle(''); setText('')
          onAdded(r.id)
        } catch (err) { setError(msg(err)) } finally { setBusy(false) }
      }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional)" aria-label="Title"
          className="w-full rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" />
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="…or paste the text here" aria-label="Text" rows={4}
          className="w-full rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" />
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" className="accent-amber-700" checked={markdown} onChange={(e) => setMarkdown(e.target.checked)} /> Markdown</label>
          <button className={`${btn} ml-auto`} disabled={busy || !text.trim()}>{busy ? '…' : 'Add to the list'}</button>
        </div>
        {error && <p className="text-xs text-red-700">{error}</p>}
      </form>
    </div>
  )
}

// ── Reading one ───────────────────────────────────────────────────────────────

/** An email as it was sent, in a sandbox: nothing runs, remote images only when asked. */
function AsSent({ html, images }: { html: string; images: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:${images ? ' https: http:' : ''}`
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>body{font-family:system-ui,sans-serif;font-size:15px;color:#111;background:#fff;margin:12px;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>${html}</body></html>`
  const fit = () => {
    const f = ref.current
    if (f?.contentDocument?.body) f.style.height = `${Math.max(200, f.contentDocument.documentElement.scrollHeight + 16)}px`
  }
  // allow-same-origin only so the height can be measured; with no allow-scripts it runs nothing.
  return <iframe ref={ref} title="As sent" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} onLoad={fit} className="w-full rounded-lg border border-gray-200 bg-white" />
}

/** Scrolls `el` to near the top of the scroll box `box`, moving nothing else on the page. */
function reveal(box: HTMLElement, el: Element, smooth = true) {
  const top = box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3
  box.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' })
}

// ── The page ──────────────────────────────────────────────────────────────────

export function ReadingApp({ documents: initialDocuments, unread: initialUnread, folders: initialFolders }: ReadingAppProps) {
  const [list, setList] = useState(initialDocuments)
  const [unread, setUnread] = useState(initialUnread)
  const [folders, setFolders] = useState(initialFolders)
  /** On the Filed shelf: the one folder shown, or all of them. */
  const [folder, setFolder] = useState<string | null>(null)
  const [shelf, setShelf] = useState<Shelf>('unread')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [flash, setFlash] = useState('')
  const [dragging, setDragging] = useState(false)
  const [prefs, setPrefs] = useStored<Prefs>('janki.reading.prefs', DEFAULT_PREFS)
  const [panels, setPanels] = useStored('janki:reading-panels', { left: true, right: true })
  const search = useRef<HTMLInputElement>(null)
  const findBox = useRef<HTMLInputElement>(null)
  const first = useRef(true)

  // The open document.
  const [doc, setDoc] = useState<DocumentView | null>(null)
  const [docError, setDocError] = useState('')
  const [images, setImages] = useState(false)
  const [asSent, setAsSent] = useState(false)
  const [find, setFind] = useState('')
  const [hit, setHit] = useState(0)
  const [contents, setContents] = useState<Contents>({ headings: [], links: [] })
  const [progress, setProgress] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  const prose = useRef<HTMLDivElement>(null)
  /** Where to go once the words are on the page: back to where it was left, or to the first match. */
  const landing = useRef<'progress' | 'hit' | null>(null)

  const reload = useCallback(async () => {
    const p = new URLSearchParams({ shelf })
    if (q.trim()) p.set('q', q.trim())
    const r = await api<{ documents: DocumentSummary[]; unread: number; folders: Folder[] }>(`documents?${p}`)
    setList(r.documents)
    setUnread(r.unread)
    setFolders(r.folders)
    setFolder((f) => (f && r.folders.some((x) => x.name === f) ? f : null))
  }, [shelf, q])

  useEffect(() => {
    if (first.current) { first.current = false; return }
    const t = setTimeout(() => void reload().catch((e) => setFlash(msg(e))), 200)
    return () => clearTimeout(t)
  }, [reload])

  // ?d=<id> opens that one; the address follows what is open.
  useEffect(() => {
    const d = new URLSearchParams(window.location.search).get('d')
    if (d) setOpen(d)
    else if (initialDocuments.length === 0) setAdding(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    const u = new URL(window.location.href)
    if (open) u.searchParams.set('d', open)
    else u.searchParams.delete('d')
    window.history.replaceState(null, '', u)
  }, [open])

  // Opening one: fetched whole; a search on the list carries into it.
  useEffect(() => {
    setDoc(null); setDocError(''); setImages(false); setAsSent(false); setHit(0)
    setContents({ headings: [], links: [] })
    if (!open) return
    const carried = q.trim()
    setFind(carried)
    landing.current = carried ? 'hit' : 'progress'
    let live = true
    api<DocumentView>(`documents/${open}`).then((d) => {
      if (!live) return
      setDoc(d)
      setProgress(d.progress)
      setList((l) => l.map((x) => (x.id === d.id ? { ...x, openedAt: d.openedAt } : x)))
    }).catch((e) => live && setDocError(msg(e)))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const pattern = useMemo(() => findPattern(find), [find])
  const shown = useMemo(() => (doc && doc.kind !== 'pdf' ? readable(doc.kind, doc.body, images, pattern, doc.title) : null), [doc, images, pattern])
  useEffect(() => setHit(0), [pattern])

  // Once the words are on the page: its contents for the meta panel, and where to land.
  useLayoutEffect(() => {
    const s = scroller.current
    const p = prose.current
    if (!s || !shown) return
    if (p && !asSent) {
      const headings = [...p.querySelectorAll('h1, h2, h3, h4')].map((h) => ({ level: Number(h.tagName[1]), text: (h.textContent ?? '').replace(/\s+/g, ' ').trim() })).filter((h) => h.text)
      const seen = new Set<string>()
      const links: Contents['links'] = []
      for (const a of p.querySelectorAll('a[href]')) {
        const href = a.getAttribute('href') ?? ''
        if (!/^https?:\/\//i.test(href) || seen.has(href)) continue
        try { new URL(href) } catch { continue }
        seen.add(href)
        links.push({ href, text: (a.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) })
      }
      setContents({ headings, links })
    } else setContents({ headings: [], links: [] })
    const go = landing.current
    landing.current = null
    if (go === 'hit' && shown.hits && p) {
      const m = p.querySelector('mark[data-hit="0"]')
      if (m) { reveal(s, m, false); return }
    }
    if (go) {
      const at = doc?.progress ?? 0
      s.scrollTop = at > 0.01 && at < 0.99 ? at * (s.scrollHeight - s.clientHeight) : 0
    }
  }, [shown, asSent, doc?.progress])

  // The current match, marked and brought into view.
  useEffect(() => {
    const p = prose.current
    const s = scroller.current
    if (!p || !s || !shown?.hits) return
    p.querySelectorAll('mark.rd-current').forEach((m) => m.classList.remove('rd-current'))
    const m = p.querySelector(`mark[data-hit="${hit}"]`)
    if (m) { m.classList.add('rd-current'); reveal(s, m) }
  }, [hit, shown])

  /** Opening from the list; the one already open takes up the list's search as its find, too. */
  const openDoc = useCallback((id: string) => {
    if (id !== open) { setOpen(id); return }
    const carried = q.trim()
    if (carried && carried !== find) { landing.current = 'hit'; setFind(carried) }
  }, [open, q, find])

  const changed = useCallback((d: DocumentSummary) => {
    setList((l) => l.map((x) => (x.id === d.id ? { ...x, ...d } : x)))
    setDoc((cur) => (cur && cur.id === d.id ? { ...cur, ...d } : cur))
  }, [])

  // How far down, kept a moment after scrolling stops.
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const onScroll = () => {
    const s = scroller.current
    if (!s || !doc) return
    const room = s.scrollHeight - s.clientHeight
    const p = room > 0 ? Math.min(1, s.scrollTop / room) : 1
    setProgress(p)
    clearTimeout(saveTimer.current)
    if (doc.finishedAt) return
    const id = doc.id
    saveTimer.current = setTimeout(() => {
      api<DocumentSummary>(`documents/${id}`, 'PATCH', { progress: p }).then(changed).catch(() => undefined)
    }, 800)
  }
  useEffect(() => () => clearTimeout(saveTimer.current), [open])

  /** Finished: off the "to read" list, and on to the next one there. Or back on it. */
  const finish = useCallback(async (finished: boolean) => {
    if (!doc) return
    try {
      const r = await api<DocumentSummary>(`documents/${doc.id}`, 'PATCH', { finished })
      changed(r)
      window.dispatchEvent(new Event('janki:counts'))
      if (finished && shelf === 'unread') {
        const i = list.findIndex((d) => d.id === doc.id)
        const after = list[i + 1] ?? list[i - 1] ?? null
        setList((l) => l.filter((d) => d.id !== doc.id))
        setOpen(after && after.id !== doc.id ? after.id : null)
      }
      void reload().catch(() => undefined)
    } catch (e) { setDocError(msg(e)) }
  }, [doc, changed, shelf, list, reload])

  /**
   * Filed for reference, in a folder or under a project (or unfiled): off the
   * list it was on, and on to the next there.
   */
  const fileIn = useCallback(async (to: string | null, project?: HostProject) => {
    if (!doc) return
    try {
      const r = project
        ? await api<DocumentSummary>(`documents/${doc.id}/project`, 'POST', { project: project.id })
        : await api<DocumentSummary>(`documents/${doc.id}`, 'PATCH', { filedIn: to })
      changed(r)
      window.dispatchEvent(new Event('janki:counts'))
      setFlash(project ? (project.section ? `Linked from the ${project.section} ${project.title}, and filed under its name` : `On ${project.title}'s Documents, and filed under its name`) : to ? `Filed in ${to}` : 'Unfiled: back on the list')
      const leaves = to ? shelf === 'unread' || shelf === 'finished' : shelf === 'filed'
      if (leaves) {
        const i = list.findIndex((d) => d.id === doc.id)
        const after = list[i + 1] ?? list[i - 1] ?? null
        setList((l) => l.filter((d) => d.id !== doc.id))
        setOpen(after && after.id !== doc.id ? after.id : null)
      }
      void reload().catch(() => undefined)
    } catch (e) { setDocError(msg(e)) }
  }, [doc, changed, shelf, list, reload])

  const remove = useCallback(async () => {
    if (!doc || !window.confirm(`Delete “${doc.title}” from Reading?`)) return
    try {
      await api(`documents/${doc.id}`, 'DELETE')
      setList((l) => l.filter((d) => d.id !== doc.id))
      setOpen(null)
      void reload().catch(() => undefined)
      window.dispatchEvent(new Event('janki:counts'))
    } catch (e) { setDocError(msg(e)) }
  }, [doc, reload])

  const rename = useCallback(async (title: string) => {
    if (!doc) return
    try { changed(await api<DocumentSummary>(`documents/${doc.id}`, 'PATCH', { title })) } catch (e) { setDocError(msg(e)) }
  }, [doc, changed])

  const upload = useCallback(async (files: File[]) => {
    setFlash(`Adding ${files.length} file${files.length === 1 ? '' : 's'}…`)
    let last = ''
    const failed: string[] = []
    for (const f of files) {
      const form = new FormData()
      form.append('file', f)
      try { last = (await api<{ id: string }>('documents/upload', 'POST', form)).id } catch (e) { failed.push(`${f.name}: ${msg(e)}`) }
    }
    setFlash(failed.length ? failed.join('; ') : `Added ${files.length}`)
    if (last) { setShelf('unread'); setQ(''); setAdding(false); await reload().catch(() => undefined); setOpen(last) }
    window.dispatchEvent(new Event('janki:counts'))
  }, [reload])

  const visible = useMemo(() => (shelf === 'filed' && folder ? list.filter((d) => d.filedIn === folder) : list), [list, shelf, folder])
  const filedCount = folders.reduce((n, f) => n + f.count, 0)
  const index = visible.findIndex((d) => d.id === open)
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '/') { e.preventDefault(); if (!panels.left) setPanels({ left: true }); setTimeout(() => search.current?.focus()) }
      else if (e.key === 'j') setOpen(visible[Math.min(visible.length - 1, index + 1)]?.id ?? null)
      else if (e.key === 'k') setOpen(visible[Math.max(0, index - 1)]?.id ?? null)
      else if (e.key === 'e' && doc && !doc.filedIn) { e.preventDefault(); void fileIn('Reference') }
      else if (e.key === 'Escape') setOpen(null)
      else if (e.key === 'f' && doc) void finish(!doc.finishedAt)
      else if (e.key === '-') setPrefs({ size: Math.max(13, prefs.size - 1) })
      else if (e.key === '=' || e.key === '+') setPrefs({ size: Math.min(30, prefs.size + 1) })
      else if ((e.key === 'n' || e.key === 'N') && shown?.hits) setHit((h) => (h + (e.key === 'n' ? 1 : -1) + shown.hits) % shown.hits)
      else if (e.key === ' ' && scroller.current) {
        e.preventDefault()
        scroller.current.scrollBy({ top: (scroller.current.clientHeight - 60) * (e.shiftKey ? -1 : 1), behavior: 'smooth' })
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [visible, index, doc, finish, fileIn, prefs.size, setPrefs, shown, panels.left, setPanels])

  const theme = THEMES[prefs.theme]
  const vars = { '--rd-link': theme.link, '--rd-rule': theme.rule, '--rd-muted': theme.muted, '--rd-hit': theme.hit, '--rd-hit-current': theme.hitCurrent } as React.CSSProperties
  const fromMail = doc?.source === 'mail' && doc.kind === 'html'
  const cols = {
    '--l': panels.left ? 'minmax(0,1fr)' : '2.25rem',
    '--r': panels.right ? 'minmax(0,1fr)' : '2.25rem',
  } as React.CSSProperties

  return (
    <div
      className="relative grid gap-3 p-3 lg:h-[calc(100dvh-3.5rem)] lg:grid-cols-[var(--l)_minmax(0,3fr)_var(--r)]" style={cols}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
      onDrop={(e) => {
        setDragging(false)
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        void upload([...e.dataTransfer.files])
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-amber-600 bg-amber-50/85 text-lg font-medium text-amber-900">
          Drop to add to Reading
        </div>
      )}

      {/* Left: the list, and search across everything. */}
      <aside data-reading="list" className={`min-h-0 lg:h-full ${open ? 'max-lg:hidden' : 'max-lg:h-[calc(100dvh-5rem)]'}`}>
        {panels.left ? (
          <div className="flex h-full flex-col rounded-xl border border-gray-200 bg-white p-2">
            <div className="flex items-center gap-1 pb-1">
              <h1 className="flex-1 px-1 text-sm font-semibold text-gray-900">Reading</h1>
              <button className={fold} onClick={() => setAdding((a) => !a)}>{adding ? 'Close' : '+ Add'}</button>
              <Fold side="left" onClick={() => setPanels({ left: false })} />
            </div>
            <span role="group" aria-label="Shelf" className="mb-1.5 inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
              {([['unread', `To read${unread ? ` ${unread}` : ''}`], ['filed', `Filed${filedCount ? ` ${filedCount}` : ''}`], ['finished', 'Finished'], ['all', 'All']] as [Shelf, string][]).map(([v, l]) => (
                <button key={v} onClick={() => setShelf(v)} aria-pressed={shelf === v}
                  className={`flex-1 rounded-md px-2 py-0.5 text-xs ${shelf === v ? 'bg-gray-800 text-white' : 'text-gray-600 hover:text-gray-900'}`}>{l}</button>
              ))}
            </span>
            <div className="relative mb-1.5">
              <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles and text…  ( / )" aria-label="Search reading" type="search"
                onKeyDown={(e) => { if (e.key === 'Enter' && visible[0]) openDoc(visible[0].id); if (e.key === 'Escape') { setQ(''); e.currentTarget.blur() } }}
                className="w-full rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" />
            </div>
            {shelf === 'filed' && folders.length > 0 && (
              <div role="group" aria-label="Folder" className="mb-1.5 flex flex-wrap gap-1">
                {[[null, 'All folders', filedCount] as const, ...folders.map((f) => [f.name, f.name, f.count] as const)].map(([v, l, n]) => (
                  <button key={v ?? '*'} onClick={() => setFolder(v)} aria-pressed={folder === v}
                    className={`rounded-full px-2 py-0.5 text-[11px] ${folder === v ? 'bg-sky-800 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                    {v ? '▤ ' : ''}{l} <span className="opacity-70">{n}</span>
                  </button>
                ))}
              </div>
            )}
            {q.trim() && <p className="mb-1 px-1 text-[11px] text-gray-500">{visible.length} found{shelf !== 'all' ? ` in ${{ unread: 'To read', filed: 'Filed', finished: 'Finished', all: '' }[shelf]}` : ''}{shelf !== 'all' && <> · <button className="underline" onClick={() => setShelf('all')}>search all</button></>}</p>}
            {flash && <p role="status" className="mb-1 px-1 text-xs text-gray-600">{flash}</p>}
            {adding && <AddPanel onClose={() => setAdding(false)} upload={upload}
              onAdded={async (id) => { setAdding(false); setShelf('unread'); setQ(''); await reload().catch(() => undefined); setOpen(id); window.dispatchEvent(new Event('janki:counts')) }} />}
            <div className="min-h-0 flex-1 overflow-y-auto">
              {visible.length === 0 && (
                <p className="p-2 text-sm text-gray-500">
                  {q ? `Nothing matches “${q}”.` : shelf === 'finished' ? 'Nothing finished yet.' : shelf === 'filed' ? 'Nothing filed yet. Open something and press “▤ File…” to keep it for reference, in Receipts or a folder of your own.' : 'Nothing to read. Add a file, paste some text, or press “Read later” on an email in Mail.'}
                </p>
              )}
              <ul className="space-y-0.5">
                {visible.map((d, i) => (
                  <li key={d.id}>
                    {shelf === 'filed' && !folder && !q.trim() && d.filedIn !== visible[i - 1]?.filedIn && (
                      <p className="px-2 pb-0.5 pt-2 text-[11px] font-medium uppercase tracking-wide text-sky-900">▤ {d.filedIn}</p>
                    )}
                    <Row d={d} open={d.id === open} onOpen={() => openDoc(d.id)} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : <Rail side="left" label="List · search" onClick={() => setPanels({ left: true })} />}
      </aside>

      {/* Middle: the document. */}
      <section data-reading="reader" className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white lg:h-full ${open ? 'max-lg:h-[calc(100dvh-5rem)]' : 'max-lg:hidden'}`}>
        {!open && (
          <div className="flex h-full items-center justify-center p-8 text-center text-sm text-gray-400">
            <p>Open something from the list.<br />Keys: j / k to move, f finished, e file in Reference, − / = type size, space to page,<br />/ search, n / N next match, Esc back.</p>
          </div>
        )}
        {open && (
          <>
            <div className="flex flex-wrap items-center gap-1.5 border-b border-gray-200 px-3 py-1.5">
              <button className="text-sm text-gray-600 hover:text-gray-900 lg:hidden" onClick={() => setOpen(null)}>← List</button>
              <span className="min-w-0 flex-1 truncate text-xs text-gray-500" title={doc?.title}>{doc ? [doc.byline, SOURCE[doc.source]].filter(Boolean).join(' · ') : ''}</span>
              {fromMail && (
                <span role="group" aria-label="View" className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
                  {([['clean', 'Clean'], ['sent', 'As sent']] as const).map(([v, l]) => (
                    <button key={v} onClick={() => setAsSent(v === 'sent')} aria-pressed={asSent === (v === 'sent')}
                      className={`rounded-md px-2 py-0.5 text-xs ${asSent === (v === 'sent') ? 'bg-gray-800 text-white' : 'text-gray-600 hover:text-gray-900'}`}>{l}</button>
                  ))}
                </span>
              )}
              {doc && <FileMenu doc={doc} folders={folders} onFile={(f) => void fileIn(f)} onProject={(p) => void fileIn(p.title, p)} />}
              {doc && !doc.filedIn && (doc.finishedAt
                ? <button className={btn} onClick={() => void finish(false)} title="Back on the list (f)">Not finished</button>
                : <button className={btn} onClick={() => void finish(true)} title="Off the list, and on to the next (f)">✓ Finished</button>)}
            </div>
            {doc && doc.kind !== 'pdf' && (
              <div className="h-0.5 w-full bg-gray-100" aria-hidden><div className="h-full bg-amber-600" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
            )}
            {docError && <p className="m-4 text-sm text-red-700">{docError}</p>}
            {!doc && !docError && <p className="m-4 text-sm text-gray-400">Opening…</p>}

            {doc?.kind === 'pdf' && (
              <iframe title={doc.title} src={`/api/reading/documents/${doc.id}/file`} className="min-h-0 w-full flex-1 border-0 bg-gray-100" />
            )}

            {doc && shown && (
              <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto" style={{ background: theme.bg, color: theme.fg, ...vars }}>
                <style>{PROSE_CSS}</style>
                <article className={`mx-auto px-5 py-8 sm:px-8 ${prefs.wide ? 'max-w-[54rem]' : 'max-w-[38rem]'}`}
                  style={{ fontSize: `${prefs.size}px`, fontFamily: prefs.font === 'serif' ? 'Charter, "Bitstream Charter", "Iowan Old Style", Georgia, Cambria, "Times New Roman", serif' : undefined }}>
                  <header className="mb-8 border-b pb-5" style={{ borderColor: theme.rule }}>
                    <h1 className="text-[1.6em] font-bold leading-tight">{doc.title}</h1>
                    <p className="mt-2 text-[0.78em]" style={{ color: theme.muted }}>
                      {[doc.byline, doc.writtenAt && new Date(doc.writtenAt).toLocaleDateString(undefined, { dateStyle: 'medium' }), minutes(doc.words) && `${minutes(doc.words)} read`].filter(Boolean).join(' · ')}
                    </p>
                    {!images && (shown.held > 0 || asSent) && (
                      <p className="mt-2 text-[0.72em]" style={{ color: theme.muted }}>
                        {shown.held > 0 ? `${shown.held} image${shown.held === 1 ? '' : 's'} from the web held back. ` : 'Remote images held back. '}
                        <button className="underline" style={{ color: theme.link }} onClick={() => setImages(true)}>Show images</button>
                      </p>
                    )}
                  </header>
                  {asSent && fromMail
                    ? <AsSent html={doc.body} images={images} />
                    : <div ref={prose} className="rd-prose" dangerouslySetInnerHTML={{ __html: shown.html }} />}
                  <footer className="mt-12 flex flex-col items-center gap-2 border-t pt-6 text-[0.8em]" style={{ borderColor: theme.rule, color: theme.muted }}>
                    {doc.filedIn
                      ? <span>Filed in {doc.filedIn}.</span>
                      : doc.finishedAt
                      ? <span>Finished {shortDate(doc.finishedAt)}.</span>
                      : <button className={primary} onClick={() => void finish(true)}>✓ Finished, next</button>}
                  </footer>
                </article>
              </div>
            )}
          </>
        )}
      </section>

      {/* Right: about the open document. */}
      <aside data-reading="meta" className="min-h-0 lg:h-full">
        {panels.right ? (
          <div className="flex h-full flex-col rounded-xl border border-gray-200 bg-white p-3">
            <div className="flex justify-end"><Fold side="right" onClick={() => setPanels({ right: false })} /></div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <MetaPanel doc={doc} contents={contents} find={find} setFind={setFind} hits={shown?.hits ?? 0} hit={hit} onHit={setHit}
                onHeading={(i) => {
                  const h = [...(prose.current?.querySelectorAll('h1, h2, h3, h4') ?? [])].filter((x) => x.textContent?.trim())[i]
                  if (h && scroller.current) reveal(scroller.current, h)
                }}
                prefs={prefs} setPrefs={setPrefs} onRename={(t) => void rename(t)} onFinish={(f) => void finish(f)} onDelete={() => void remove()} findBox={findBox} />
            </div>
          </div>
        ) : <Rail side="right" label="Find · details · contents" onClick={() => setPanels({ right: true })} />}
      </aside>
    </div>
  )
}
