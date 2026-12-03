'use client'
/**
 * One open workbook: its title, save state, export and the rest along the
 * top, and Univer beneath. Used by the Sheets page and by any host page that
 * edits a workbook in place (a project's Sheets tab, say).
 *
 * The host says what happens when the pane wants another workbook open (a
 * copy, or the newer one after a clash) and when this one is deleted.
 */
import { forwardRef, useCallback, useImperativeHandle, useRef, useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import type { WorkbookSummary, WorkbookView } from '../lib/store'
import type { EditorHandle, SaveState } from './Editor'
import { api, btn, msg } from './common'

// Univer runs in the browser only.
const Editor = dynamic(() => import('./Editor'), { ssr: false, loading: () => <div className="flex-1" /> })

const STATE_TEXT: Record<SaveState, string> = {
  saved: 'Saved', unsaved: 'Unsaved changes', saving: 'Saving…', clash: 'Changed elsewhere', error: 'Not saved',
}

export type WorkbookHandle = {
  /** Saves now, if anything changed. False if the last changes could not be saved. */
  flush(): Promise<boolean>
}

export type WorkbookProps = {
  book: WorkbookView
  /** Open another workbook in this one's place: a copy, or this one afresh (`id` is its own). */
  onOpen(id: string): void | Promise<void>
  /** This workbook was deleted. */
  onDeleted(): void | Promise<void>
  /** Renamed or otherwise changed in a way a list would show. */
  onChanged?(summary?: WorkbookSummary): void
  /** Before the title (a back button, say). */
  leading?: ReactNode
  /** After the built-in actions. */
  actions?: ReactNode
  /** Leave out Delete (when the host offers its own way to let go of a workbook). */
  noDelete?: boolean
}

export const Workbook = forwardRef<WorkbookHandle, WorkbookProps>(function Workbook(
  { book, onOpen, onDeleted, onChanged, leading, actions, noDelete }, ref,
) {
  const [title, setTitle] = useState(book.title)
  const [state, setState] = useState<SaveState>('saved')
  const [stateInfo, setStateInfo] = useState(book.updatedAt)
  const [error, setError] = useState('')
  const editor = useRef<EditorHandle>(null)
  // Set once this pane is done with (deleted, or replaced after a clash): nothing more to save.
  const done = useRef(false)

  useImperativeHandle(ref, () => ({
    flush: async () => done.current || !editor.current || editor.current.flush(),
  }), [])

  const leave = async (then: () => void | Promise<void>) => {
    done.current = true
    await then()
  }

  const rename = async (next: string) => {
    if (!next.trim() || next === title) return
    try {
      await editor.current?.flush()
      const s = await api<WorkbookSummary>(`books/${book.id}`, 'PATCH', { title: next })
      setTitle(s.title)
      onChanged?.(s)
    } catch (e) { setError(msg(e)) }
  }

  const exportAs = async (format: 'xlsx' | 'ods' | 'csv') => {
    await editor.current?.flush()
    const sheet = format === 'csv' ? editor.current?.activeSheetId() : null
    window.location.href = `/api/sheets/books/${book.id}/export?format=${format}${sheet ? `&sheet=${encodeURIComponent(sheet)}` : ''}`
  }

  const copy = async () => {
    await editor.current?.flush()
    try { await onOpen((await api<{ id: string }>(`books/${book.id}/copy`, 'POST')).id) } catch (e) { setError(msg(e)) }
  }

  const remove = async () => {
    if (!confirm(`Delete “${title}”? This can't be undone.`)) return
    try {
      await api(`books/${book.id}`, 'DELETE')
      await leave(onDeleted)
    } catch (e) { setError(msg(e)) }
  }

  // After a clash: keep what is on screen as a copy, or take the newer one.
  const keepMine = async () => {
    const data = editor.current?.snapshot()
    if (!data) return
    try {
      const { id } = await api<{ id: string }>('books', 'POST', { title: `${title} (my changes)`, data })
      await leave(() => onOpen(id))
    } catch (e) { setError(msg(e)) }
  }
  const takeTheirs = () => leave(() => onOpen(book.id))

  const onState = useCallback((s: SaveState, info?: { updatedAt?: string; error?: string }) => {
    setState(s)
    if (info?.updatedAt) setStateInfo(info.updatedAt)
    if (s === 'error' && info?.error) setError(info.error)
    if (s === 'saved') setError('')
  }, [])

  return (
    <>
      <header className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-2 py-1.5">
        {leading}
        <input key={book.id + title} defaultValue={title} aria-label="Workbook title"
          onFocus={(e) => e.target.select()} onBlur={(e) => void rename(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { (e.target as HTMLInputElement).value = title; (e.target as HTMLInputElement).blur() } }}
          className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-sm font-semibold text-gray-900 hover:bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500" />
        <span data-sheets="state" className={`text-[11px] ${state === 'clash' || state === 'error' ? 'text-red-700' : 'text-gray-500'}`}
          title={stateInfo ? `Last saved ${new Date(stateInfo).toLocaleString()}` : undefined} suppressHydrationWarning>
          {state === 'saved' && <span aria-hidden className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-emerald-600 align-middle" />}
          {STATE_TEXT[state]}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="text-[11px] text-gray-500">Export</span>
          <button className={btn} onClick={() => void exportAs('xlsx')} title="Excel workbook, every sheet">.xlsx</button>
          <button className={btn} onClick={() => void exportAs('ods')} title="OpenDocument (LibreOffice), every sheet">.ods</button>
          <button className={btn} onClick={() => void exportAs('csv')} title="The sheet on show, values only">.csv</button>
        </span>
        <button className={btn} onClick={() => void copy()}>Copy</button>
        {!noDelete && <button className={`${btn} hover:border-red-600 hover:text-red-700`} onClick={() => void remove()}>Delete</button>}
        {actions}
      </header>
      {state === 'clash' && (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <span className="flex-1">This workbook was changed in another tab or on another device. Your changes since then are not saved.</span>
          <button className={btn} onClick={() => void keepMine()}>Keep mine as a copy</button>
          <button className={btn} onClick={() => void takeTheirs()}>Open the newer one</button>
        </div>
      )}
      {error && state !== 'clash' && <p role="alert" className="border-b border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-800">{error}</p>}
      <Editor key={book.id + ':' + book.version} ref={editor} workbook={book} onState={onState} />
    </>
  )
})
