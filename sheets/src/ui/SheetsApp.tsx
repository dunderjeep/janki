'use client'
/**
 * Sheets: your workbooks, and the one you have open.
 *
 *   the list, and search   |   the workbook, in Univer
 *
 * A workbook lives in janki's database whole (Univer's own snapshot), saved a
 * moment after each change. Files come in by Open file… or a drop on the page
 * (.xlsx, .xls, .ods, .csv, .tsv) and go out by Export (.xlsx, .ods, or the
 * sheet on show as .csv). The list folds away, as in Org and Reading.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkbookSummary, WorkbookView } from '../lib/store'
import { ACCEPT, api, btn, fold, importFiles, msg, primary, shortDate } from './common'
import { Workbook, type WorkbookHandle } from './Workbook'

export type SheetsAppProps = {
  workbooks: WorkbookSummary[]
  /** The workbook to open first (from ?id=). */
  openId?: string | null
}

function useFolded(): [boolean, (v: boolean) => void] {
  const KEY = 'janki:sheets-panels'
  const [open, setOpen] = useState(true)
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (v.left === false) setOpen(false) } catch { /* default */ }
  }, [])
  return [open, (v: boolean) => {
    setOpen(v)
    try { localStorage.setItem(KEY, JSON.stringify({ left: v })) } catch { /* not kept */ }
  }]
}

export function SheetsApp({ workbooks: initial, openId }: SheetsAppProps) {
  const [books, setBooks] = useState(initial)
  const [q, setQ] = useState('')
  const [openBook, setOpenBook] = useState<WorkbookView | null>(null)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [listOpen, setListOpen] = useFolded()
  const pane = useRef<WorkbookHandle>(null)
  const picker = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async (query = q) => {
    try { setBooks((await api<{ workbooks: WorkbookSummary[] }>(`books${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`)).workbooks) }
    catch (e) { setError(msg(e)) }
  }, [q])

  // Search as you type, a beat after the last key.
  useEffect(() => {
    const t = setTimeout(() => void refresh(q), 250)
    return () => clearTimeout(t)
  }, [q, refresh])

  const open = useCallback(async (id: string | null) => {
    if (pane.current && !(await pane.current.flush())) {
      if (!confirm('The last changes to this workbook were not saved. Leave it anyway?')) return
    }
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('id', id); else url.searchParams.delete('id')
    window.history.replaceState(null, '', url)
    if (!id) { setOpenBook(null); void refresh(); return }
    setOpening(true)
    setError('')
    try {
      const wb = await api<WorkbookView>(`books/${id}`)
      setOpenBook(wb)
    } catch (e) { setError(msg(e)); setOpenBook(null) } finally { setOpening(false) }
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (openId) void open(openId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const create = async () => {
    setBusy(true)
    try { await open((await api<{ id: string }>('books', 'POST', { title: 'Untitled' })).id) } catch (e) { setError(msg(e)) } finally { setBusy(false) }
  }

  const upload = async (files: File[]) => {
    setBusy(true)
    setError('')
    const ids = await importFiles(files, setError)
    setBusy(false)
    if (ids.length) await open(ids[ids.length - 1])
  }

  const cols = { '--l': listOpen ? 'minmax(15rem,18rem)' : '2.25rem' } as React.CSSProperties

  return (
    <div
      className="relative grid gap-3 p-3 lg:h-[calc(100dvh-3.5rem)] lg:grid-cols-[var(--l)_minmax(0,1fr)]" style={cols}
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
        <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-emerald-600 bg-emerald-50/85 text-lg font-medium text-emerald-900">
          Drop a spreadsheet to open it in Sheets
        </div>
      )}
      <input ref={picker} type="file" multiple hidden accept={ACCEPT}
        onChange={async (e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) await upload(f) }} />

      {/* Left: every workbook, and search through titles and cells. */}
      <aside data-sheets="list" className={`min-h-0 lg:h-full ${openBook ? 'max-lg:hidden' : 'max-lg:h-[calc(100dvh-5rem)]'}`}>
        {listOpen ? (
          <div className="flex h-full flex-col rounded-xl border border-gray-200 bg-white p-2">
            <div className="flex items-center gap-1 pb-1.5">
              <h1 className="flex-1 px-1 text-sm font-semibold text-gray-900">Sheets</h1>
              <button className={fold} onClick={() => picker.current?.click()} disabled={busy} title=".xlsx, .xls, .ods, .csv or .tsv — or drop files on the page">Open file…</button>
              <button className={fold} onClick={create} disabled={busy}>+ New</button>
              <button onClick={() => setListOpen(false)} title="Fold this panel away" aria-label="Fold the list" className={`${fold} max-lg:hidden`}>«</button>
            </div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles and cells" aria-label="Search workbooks" type="search"
              className="mb-1.5 w-full rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            <ul className="-mx-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1">
              {books.map((b) => (
                <li key={b.id}>
                  <button onClick={() => void open(b.id)}
                    className={`block w-full rounded-lg px-2 py-1.5 text-left hover:bg-emerald-50 ${openBook?.id === b.id ? 'bg-emerald-50 ring-1 ring-emerald-200' : ''}`}>
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="line-clamp-2 text-sm text-gray-900">{b.title}</span>
                      <span className="shrink-0 text-[11px] text-gray-500" suppressHydrationWarning>{shortDate(b.updatedAt)}</span>
                    </span>
                    <span className="block truncate text-[11px] text-gray-500">
                      {[`${b.sheets} sheet${b.sheets === 1 ? '' : 's'}`, b.sourceName].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
              {!books.length && (
                <li className="px-2 py-6 text-center text-xs text-gray-500">
                  {q.trim() ? 'Nothing matches.' : <>No workbooks yet. Start a <button className="underline" onClick={create}>new one</button>, or open or drop a spreadsheet file.</>}
                </li>
              )}
            </ul>
          </div>
        ) : (
          <button onClick={() => setListOpen(true)} title="Unfold" aria-label="Unfold the list"
            className="flex h-full w-full flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white py-3 text-xs text-gray-500 hover:border-gray-300 hover:text-gray-900">
            <span aria-hidden>»</span>
            <span className="[writing-mode:vertical-rl]">Sheets</span>
          </button>
        )}
      </aside>

      {/* Right: the workbook. */}
      <section className={`flex min-h-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white max-lg:h-[calc(100dvh-5rem)] ${openBook ? '' : 'max-lg:hidden'}`}>
        {openBook ? (
          <Workbook key={openBook.id + ':' + openBook.version} ref={pane} book={openBook}
            onOpen={(id) => { pane.current = null; return open(id) }}
            onDeleted={() => { pane.current = null; return open(null) }}
            onChanged={() => void refresh()}
            leading={<button className={`${fold} lg:hidden`} onClick={() => void open(null)}>‹ All</button>} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            {opening ? <p className="text-sm text-gray-500">Opening…</p> : (
              <>
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                <p className="max-w-sm text-sm text-gray-600">Pick a workbook on the left, start a new one, or drop an .xlsx, .ods or .csv file here.</p>
                <div className="flex gap-2">
                  <button className={primary} onClick={create} disabled={busy}>New workbook</button>
                  <button className={btn} onClick={() => picker.current?.click()} disabled={busy}>Open file…</button>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
