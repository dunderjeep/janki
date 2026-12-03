'use client'

/**
 * Docs in Next: a project's documents, and the ones made from a task, written
 * in Scatterbrain's own editor (it saves as you type, keeps snapshots, and
 * stops rather than overwrite a change made elsewhere). Each doc is an item in
 * the project's Scatterbrain work, so it is there in Scatterbrain as well.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import EditorPane, { type Flush } from '@/app/scatterbrain/EditorPane'
import type { Actions } from '@/app/scatterbrain/Workspace'
import type { ItemView } from '@/lib/scatterbrain/types'
import type { DocInfo } from '@/lib/chains/docs'
import type { SitePub, SiteView } from '@/lib/sites/copy'
import { api, message } from './NextList'

const asItem = (d: DocInfo): ItemView => ({
  id: d.id, parentId: null, kind: 'note', title: d.title, synopsis: '', notes: '', status: 'draft', orgPath: null,
  povCharacterId: null, wordCount: d.words, targetWords: null, position: 0, characterIds: [],
})

/** Scatterbrain opens a work at its last-opened item, so say which one first. */
async function openInScatterbrain(d: DocInfo) {
  await fetch(`/api/scatterbrain/works/${d.workId}/opened`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itemId: d.id }),
  }).catch(() => {})
  window.location.href = `/scatterbrain/${d.workId}`
}

const SITE_KEY = /^[a-z0-9-]{1,32}$/

/**
 * Publish to site (lib/sites/SITE-COPY.md): freezes the doc's saved text as
 * the site's next revision. The site pulls it when it is next built; editing
 * afterwards changes nothing there until it is published again.
 */
function PublishToSite({ doc, flush, sites, onSites }: {
  doc: DocInfo
  flush: () => Promise<boolean>
  sites: SitePub[]
  onSites: (sites: SitePub[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [known, setKnown] = useState<SiteView[]>([])
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const show = async () => {
    setOpen(true)
    setError('')
    const r = await api<{ sites: SiteView[] }>('/api/sites').catch(() => ({ sites: [] as SiteView[] }))
    setKnown(r.sites)
    setKey((k) => k || sites[0]?.site || (r.sites.length === 1 ? r.sites[0].site : ''))
  }
  const site = key.trim()
  const current = known.find((k) => k.site === site)?.current
  const hint = !SITE_KEY.test(site)
    ? 'Lower-case letters, digits and dashes, like cc'
    : !current
      ? `A new copy for ${site}: rev 1`
      : current.docId === doc.id
        ? `${site} shows this doc (rev ${current.rev}); this makes rev ${current.rev + 1}`
        : `Replaces “${current.title}” on ${site} (rev ${current.rev})`

  const publish = async () => {
    if (!SITE_KEY.test(site) || busy) return
    setBusy(true)
    setError('')
    try {
      if (!(await flush())) throw new Error('The doc is not saved yet; once it says Saved, publish again')
      const pub = await api<SitePub>(`/api/sites/${site}/publish`, 'POST', { doc: doc.id })
      onSites([...sites.filter((s) => s.site !== pub.site), pub].sort((a, b) => a.site.localeCompare(b.site)))
      setOpen(false)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  const unpublish = async (s: string) => {
    setError('')
    try {
      await api(`/api/sites/${s}/publish`, 'DELETE')
      onSites(sites.filter((x) => x.site !== s))
    } catch (err) {
      setError(message(err))
    }
  }

  return (
    <div className="relative flex shrink-0 items-center gap-2 text-xs">
      {sites.map((s) => (
        <span key={s.site} className="flex items-center gap-1.5 text-gray-500" data-site-pub={s.site}>
          <span title={`Frozen ${new Date(s.publishedAt).toLocaleString()}`}>Published to <b className="font-semibold text-gray-700">{s.site}</b>, rev {s.rev}</span>
          <button className="text-gray-400 hover:text-gray-700 hover:underline" title={`Take ${s.site}'s copy down: the site keeps its built-in text`} onClick={() => void unpublish(s.site)}>Unpublish</button>
        </span>
      ))}
      <button className="text-sky-800 hover:underline" aria-expanded={open} onClick={() => (open ? setOpen(false) : void show())}>Publish to site</button>
      {!open && error && <span role="alert" className="text-red-700">{error}</span>}
      {open && (
        <form
          className="absolute right-0 top-full z-10 mt-2 w-80 space-y-1.5 rounded-lg border border-gray-200 bg-white p-3 shadow-lg"
          onSubmit={(e) => { e.preventDefault(); void publish() }}
        >
          <label className="block text-[11px] font-medium uppercase tracking-wide text-gray-500" htmlFor="site-key">Site</label>
          <div className="flex gap-1.5">
            <input
              id="site-key" autoFocus list="site-keys" spellCheck={false} autoComplete="off" maxLength={32}
              className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2.5 py-1 font-mono text-sm" placeholder="cc"
              value={key} onChange={(e) => setKey(e.target.value.toLowerCase())}
            />
            <datalist id="site-keys">{known.map((k) => <option key={k.site} value={k.site} />)}</datalist>
            <button disabled={busy || !SITE_KEY.test(site)} className="rounded-lg border border-gray-200 px-2.5 py-1 text-gray-700 hover:border-sky-500 disabled:opacity-50">{busy ? '…' : 'Publish'}</button>
          </div>
          <p className={SITE_KEY.test(site) || !site ? 'text-gray-500' : 'text-red-700'}>{site ? hint : 'Which site, like cc or shop'}</p>
          <p className="text-gray-400">Freezes the saved text. The site picks it up when it is next built.</p>
          {error && <p role="alert" className="text-red-700">{error}</p>}
        </form>
      )}
    </div>
  )
}

/** One doc open to write in, over the page. Closing it keeps everything: it has already saved. */
export function DocEditor({ doc, onClose, publish = false }: {
  doc: DocInfo
  onClose: () => void
  /** Offer Publish to site (a project's docs). */
  publish?: boolean
}) {
  const [words, setWords] = useState(doc.words)
  const [sites, setSites] = useState<SitePub[]>(doc.sites ?? [])
  const flushRef = useRef<Flush | null>(null)
  const flush = useCallback(async () => (flushRef.current ? flushRef.current() : true), [])
  const [note, setNote] = useState('')
  const actions: Actions = {
    refresh: async () => {},
    note: setNote,
    addItem: async () => {},
    move: async () => {},
    patchItem: (_id, patch) => { if (typeof patch.wordCount === 'number') setWords(patch.wordCount) },
    setSessionWords: () => {},
    select: () => {},
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label={doc.title} className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="flex items-center gap-3 border-b border-gray-200 px-4 py-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">{doc.title}</h2>
        {publish && <PublishToSite doc={doc} flush={flush} sites={sites} onSites={setSites} />}
        <button className="text-xs text-sky-800 hover:underline" onClick={() => void openInScatterbrain(doc)}>Open in Scatterbrain</button>
        <button className="rounded-md border border-gray-200 px-2.5 py-1 text-sm text-gray-700 hover:bg-gray-50" onClick={onClose}>Done</button>
      </div>
      {note && <p className="bg-amber-50 px-4 py-1.5 text-xs text-amber-900">{note}</p>}
      <div className="min-h-0 flex-1">
        <EditorPane item={asItem(doc)} words={words} actions={actions} flushRef={flushRef} />
      </div>
    </div>
  )
}

function DocList({ docs, onOpen, onUnlist }: { docs: DocInfo[]; onOpen: (d: DocInfo) => void; onUnlist?: (d: DocInfo) => void }) {
  if (!docs.length) return null
  return (
    <ul className="space-y-1">
      {docs.map((d) => (
        <li key={d.id} className="flex items-center gap-2 text-sm">
          <button className="min-w-0 truncate text-left text-sky-800 hover:underline" onClick={() => onOpen(d)}>📄 {d.title}</button>
          <span className="shrink-0 text-xs text-gray-400">{d.words.toLocaleString()} words</span>
          {d.sites?.map((s) => (
            <span key={s.site} className="shrink-0 text-xs text-emerald-700" title={`Published to ${s.site}, rev ${s.rev}`}>↗ {s.site} r{s.rev}</span>
          ))}
          {onUnlist && <button className="shrink-0 text-xs text-gray-400 hover:text-gray-700" title="Take it off this task (it stays in the project)" onClick={() => onUnlist(d)}>×</button>}
        </li>
      ))}
    </ul>
  )
}

function NewDoc({ onCreate }: { onCreate: (title: string) => Promise<void> }) {
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <form className="flex gap-1.5" onSubmit={async (e) => {
      e.preventDefault()
      if (!title.trim() || busy) return
      setBusy(true)
      setError('')
      try {
        await onCreate(title.trim())
        setTitle('')
      } catch (err) {
        setError(message(err))
      } finally {
        setBusy(false)
      }
    }}>
      <input className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2.5 py-1 text-sm" placeholder="+ New doc: its name" value={title} onChange={(e) => setTitle(e.target.value)} />
      <button disabled={busy || !title.trim()} className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs text-gray-700 hover:border-sky-500 disabled:opacity-50">{busy ? '…' : 'Create'}</button>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </form>
  )
}

/** A project's docs, and a box to start a new one, which opens straight away to write in. */
export function ProjectDocs({ place, project }: { place: string; project: string }) {
  const [docs, setDocs] = useState<DocInfo[] | null>(null)
  const [open, setOpen] = useState<DocInfo | null>(null)
  const reload = useCallback(async () => {
    const r = await api<{ docs: DocInfo[] }>(`/api/gtd/docs?place=${place}&project=${encodeURIComponent(project)}`)
    setDocs(r.docs)
    return r.docs
  }, [place, project])
  useEffect(() => { void reload() }, [reload])
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">Docs</p>
      <DocList docs={docs ?? []} onOpen={setOpen} />
      <NewDoc onCreate={async (title) => {
        const made = await api<{ id: string }>('/api/gtd/docs', 'POST', { place, project, title })
        const all = await reload()
        setOpen(all.find((d) => d.id === made.id) ?? null)
      }} />
      {open && <DocEditor doc={open} publish onClose={() => { setOpen(null); void reload() }} />}
    </div>
  )
}

/** The docs made from a task (they live in its project), and a box to make one. */
export function TaskDocs({ place, project, task }: { place: string; project: string; task: string }) {
  const [docs, setDocs] = useState<DocInfo[]>([])
  const [open, setOpen] = useState<DocInfo | null>(null)
  const reload = useCallback(async () => {
    const r = await api<{ docs: DocInfo[] }>(`/api/gtd/docs?place=${place}&task=${encodeURIComponent(task)}`)
    setDocs(r.docs)
    return r.docs
  }, [place, task])
  useEffect(() => { void reload() }, [reload])
  return (
    <div className="space-y-1">
      <DocList docs={docs} onOpen={setOpen} onUnlist={async (d) => { await api('/api/gtd/docs', 'DELETE', { place, task, doc: d.id }); await reload() }} />
      <NewDoc onCreate={async (title) => {
        const made = await api<{ id: string }>('/api/gtd/docs', 'POST', { place, project, task, title })
        const all = await reload()
        setOpen(all.find((d) => d.id === made.id) ?? null)
      }} />
      {open && <DocEditor doc={open} publish onClose={() => { setOpen(null); void reload() }} />}
    </div>
  )
}
