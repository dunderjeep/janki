'use client'
/**
 * A project's Sheets tab: the workbooks linked to it, one open in place in
 * Univer. Link any workbook from Sheets (search titles and cells), start a new
 * one, or open or drop a spreadsheet file; each lands in Sheets as well, and
 * an edit here is an edit there.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, message } from '@/components/chains/NextList'
import type { FrontSheet } from '@/lib/dough/frontSheets'
import {
  ACCEPT, importFiles, sheetsApi, shortDate, Workbook,
  type WorkbookHandle, type WorkbookSummary, type WorkbookView,
} from 'sheets/ui'

const small = 'rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-sky-600 disabled:opacity-50'

/** Search every workbook in Sheets; pick one to link it (or open it, if it is linked already). */
function Picker({ linked, onPick, onNew, onFile, onClose, busy }: {
  linked: Set<string>
  onPick(id: string): void
  onNew(): void
  onFile(): void
  onClose?: () => void
  busy: boolean
}) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<WorkbookSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      sheetsApi<{ workbooks: WorkbookSummary[] }>(`books${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)
        .then((r) => { if (live) { setHits(r.workbooks.slice(0, 30)); setError(null) } })
        .catch((err) => { if (live) setError(message(err)) })
    }, 200)
    return () => { live = false; clearTimeout(t) }
  }, [q])
  return (
    <div className="rounded-lg border border-sky-200 bg-white p-3">
      <div className="flex flex-wrap gap-2">
        <input
          autoFocus type="search" aria-label="Search workbooks"
          className="min-w-0 flex-1 basis-56 rounded-md border border-gray-200 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          placeholder="Search Sheets: titles and cells"
          value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') onClose?.() }}
        />
        <button className={small} onClick={onNew} disabled={busy}>+ New workbook</button>
        <button className={small} onClick={onFile} disabled={busy} title=".xlsx, .xls, .ods, .csv or .tsv — or drop files on this tab">Open file…</button>
        {onClose && <button className="text-xs text-gray-500 hover:text-gray-800" onClick={onClose}>Close</button>}
      </div>
      {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
      <ul className="mt-2 max-h-72 divide-y divide-gray-100 overflow-y-auto">
        {hits === null ? <li className="py-2 text-xs text-gray-500">Searching…</li>
          : hits.length === 0 ? <li className="py-2 text-xs text-gray-500">{q.trim() ? 'Nothing in Sheets matches.' : 'No workbooks in Sheets yet.'}</li>
          : hits.map((w) => (
            <li key={w.id}>
              <button className="flex w-full items-baseline gap-3 px-1 py-1.5 text-left text-sm hover:bg-sky-50" onClick={() => onPick(w.id)}>
                <span className="min-w-0 flex-1 truncate text-gray-900">{w.title}</span>
                <span className="shrink-0 text-[11px] text-gray-500">
                  {linked.has(w.id) ? 'On this page · ' : ''}{w.sheets} sheet{w.sheets === 1 ? '' : 's'} · <span suppressHydrationWarning>{shortDate(w.updatedAt)}</span>
                </span>
              </button>
            </li>
          ))}
      </ul>
    </div>
  )
}

export default function FrontSheets({ frontId, frontTitle }: { frontId: string; frontTitle: string }) {
  const KEY = `janki:front-sheet:${frontId}`
  const [linked, setLinked] = useState<FrontSheet[] | null>(null)
  const [book, setBook] = useState<WorkbookView | null>(null)
  const [opening, setOpening] = useState(false)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pane = useRef<WorkbookHandle>(null)
  const picker = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const r = await api<{ sheets: FrontSheet[] }>(`/api/dough/fronts/${frontId}/sheets`)
    setLinked(r.sheets)
    return r.sheets
  }, [frontId])

  const open = useCallback(async (id: string | null) => {
    if (pane.current && !(await pane.current.flush())) {
      if (!confirm('The last changes to this workbook were not saved. Leave it anyway?')) return
    }
    try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY) } catch { /* not kept */ }
    setError(null)
    if (!id) { setBook(null); return }
    setOpening(true)
    try { setBook(await sheetsApi<WorkbookView>(`books/${id}`)) } catch (err) { setError(message(err)); setBook(null) } finally { setOpening(false) }
  }, [KEY])

  // First: the workbook last open on this page, else the first one linked.
  useEffect(() => {
    void (async () => {
      try {
        const list = await load()
        let last: string | null = null
        try { last = localStorage.getItem(KEY) } catch { /* none */ }
        const pick = list.find((s) => s.workbookId === last) ?? list[0]
        if (pick) await open(pick.workbookId)
        else setAdding(true)
      } catch (err) { setError(message(err)) }
    })()
  }, [KEY, load, open])

  const link = async (workbookId: string) => {
    try {
      setLinked((await api<{ sheets: FrontSheet[] }>(`/api/dough/fronts/${frontId}/sheets`, 'POST', { workbookId })).sheets)
    } catch (err) { setError(message(err)); return false }
    return true
  }

  const pick = async (workbookId: string) => {
    if (await link(workbookId)) { setAdding(false); await open(workbookId) }
  }

  const create = async () => {
    setBusy(true)
    try { await pick((await sheetsApi<{ id: string }>('books', 'POST', { title: frontTitle })).id) } catch (err) { setError(message(err)) } finally { setBusy(false) }
  }

  const upload = async (files: File[]) => {
    setBusy(true)
    setError(null)
    const ids = await importFiles(files, setError)
    for (const id of ids) await link(id)
    setBusy(false)
    if (ids.length) { setAdding(false); await open(ids[ids.length - 1]) }
  }

  const unlink = async (s: FrontSheet) => {
    if (!confirm(`Take “${s.title}” off this page? It stays in Sheets.`)) return
    try {
      await api(`/api/dough/attachments/${s.id}`, 'DELETE')
      const list = await load()
      if (book?.id === s.workbookId) {
        pane.current = null
        await open(list[0]?.workbookId ?? null)
        if (!list.length) setAdding(true)
      }
    } catch (err) { setError(message(err)) }
  }

  const linkedIds = new Set((linked ?? []).map((s) => s.workbookId))

  return (
    <div
      className="relative space-y-2"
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
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-sky-600 bg-sky-50/85 text-lg font-medium text-sky-900">
          Drop a spreadsheet to add it to this project
        </div>
      )}
      <input ref={picker} type="file" multiple hidden accept={ACCEPT}
        onChange={async (e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) await upload(f) }} />

      <div className="flex flex-wrap items-center gap-1.5">
        {(linked ?? []).map((s) => {
          const on = book?.id === s.workbookId
          return (
            <span key={s.id} className={`inline-flex max-w-full items-center rounded-full border text-sm ${on ? 'border-sky-600 bg-sky-50 text-sky-900' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'}`}>
              <button className="min-w-0 truncate py-0.5 pl-3 pr-1" onClick={() => void open(s.workbookId)} title={`${s.sheets} sheet${s.sheets === 1 ? '' : 's'}, changed ${new Date(s.updatedAt).toLocaleString()}`}>
                {s.title}
              </button>
              <button className="px-2 py-0.5 text-gray-400 hover:text-red-700" onClick={() => void unlink(s)} title="Take off this page (it stays in Sheets)" aria-label={`Take ${s.title} off this page`}>×</button>
            </span>
          )
        })}
        {!adding && <button className="rounded-full border border-dashed border-gray-300 px-3 py-0.5 text-sm text-sky-800 hover:border-sky-600" onClick={() => setAdding(true)}>+ Add a sheet</button>}
      </div>

      {adding && (
        <Picker linked={linkedIds} busy={busy} onPick={(id) => void pick(id)} onNew={() => void create()} onFile={() => picker.current?.click()}
          onClose={linked?.length ? () => setAdding(false) : undefined} />
      )}
      {error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}

      {book ? (
        <div className="flex h-[80vh] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white lg:h-[calc(100vh-10rem)]">
          <Workbook key={book.id + ':' + book.version} ref={pane} book={book}
            onOpen={async (id) => {
              // A copy made here (or kept after a clash) belongs to this project too.
              if (id !== book.id) await link(id)
              pane.current = null
              await open(id)
            }}
            onDeleted={async () => {
              pane.current = null
              const list = await load()
              await open(list[0]?.workbookId ?? null)
              if (!list.length) setAdding(true)
            }}
            onChanged={() => void load()}
            actions={<a className="px-1 text-xs text-sky-800 hover:underline" href={`/sheets?id=${encodeURIComponent(book.id)}`} target="_blank" rel="noopener noreferrer">Open in Sheets ↗</a>}
          />
        </div>
      ) : opening ? (
        <p className="py-10 text-center text-sm text-gray-500">Opening…</p>
      ) : linked === null ? (
        <p className="py-10 text-center text-sm text-gray-500">Loading…</p>
      ) : null}
    </div>
  )
}
