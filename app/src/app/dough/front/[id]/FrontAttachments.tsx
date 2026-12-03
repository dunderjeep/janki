'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { DocEditor } from '@/components/chains/docs'
import { api, message } from '@/components/chains/NextList'
import type { DocInfo } from '@/lib/chains/docs'
import type { Attachable, FrontAttachment } from '@/lib/dough/frontAttachments'
import { imageSrc } from '@/lib/porcupin/types'
import { useOpenNote } from '@/components/org/NotePanels'
import { readTransfer, uploadFile, uploadUrl, type UploadResult } from '@/app/porcupin/intake'
import type { BoardView } from '@/lib/porcupin/types'

const isEditable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

const asDoc = (a: Attachable): DocInfo => ({
  id: a.refId, workId: a.workId!, title: a.title, words: a.words ?? 0, updatedAt: a.updatedAt ?? '',
})

function Thumb({ a }: { a: Attachable }) {
  if (a.kind === 'reading') return <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-amber-50 text-lg">📖</span>
  if (a.kind === 'note') return <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-amber-50 text-lg">🗂</span>
  if (a.kind === 'pin') {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={imageSrc(a.refId, 'thumb')} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
  }
  return <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-fuchsia-50 text-lg">📄</span>
}

function Label({ a }: { a: Attachable }) {
  return (
    <span className="min-w-0">
      <span className="block truncate text-sm text-gray-900">{a.title}</span>
      <span className="block truncate text-xs text-gray-500">
        {a.kind === 'pin' ? 'Porcupin' : a.kind === 'note' ? 'Reference' : a.kind === 'reading' ? 'Reading' : 'Scatterbrain'}{a.detail ? ` · ${a.detail}` : ''}
        {a.kind === 'scatterbrain' && a.words !== null && ` · ${a.words.toLocaleString()} words`}
      </span>
    </span>
  )
}

/** Search Porcupin, Scatterbrain and Reading, and attach what is picked. */
function Picker({ attached, onPick, onClose }: { attached: Set<string>; onPick: (a: Attachable) => Promise<void>; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Attachable[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      api<{ hits: Attachable[] }>(`/api/dough/attachables?q=${encodeURIComponent(q)}`)
        .then((r) => { if (live) setHits(r.hits) })
        .catch((err) => { if (live) setError(message(err)) })
    }, 200)
    return () => { live = false; clearTimeout(t) }
  }, [q])
  const shown = (hits ?? []).filter((h) => !attached.has(`${h.kind}:${h.refId}`))
  return (
    <div className="rounded-lg border border-sky-200 bg-white p-3">
      <div className="flex gap-2">
        <input
          autoFocus
          className="min-w-0 flex-1 rounded-md border border-gray-200 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          placeholder="Search Porcupin photos, Scatterbrain documents and Reading"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
        />
        <button className="text-xs text-gray-500 hover:text-gray-800" onClick={onClose}>Close</button>
      </div>
      {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
      {hits === null ? (
        <p className="mt-2 text-xs text-gray-500">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="mt-2 text-xs text-gray-500">{q ? 'Nothing matches.' : 'Nothing left to attach.'}</p>
      ) : (
        <>
          {!q && <p className="mt-2 text-xs text-gray-500">The latest of each. Type to search.</p>}
          <ul className="mt-1 max-h-80 divide-y divide-gray-100 overflow-y-auto">
            {shown.map((h) => (
              <li key={`${h.kind}:${h.refId}`}>
                <button className="flex w-full items-center gap-3 px-1 py-1.5 text-left hover:bg-sky-50" onClick={() => void onPick(h)}>
                  <Thumb a={h} />
                  <Label a={h} />
                  <span className="ml-auto shrink-0 text-xs text-sky-800">Attach</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

/**
 * Porcupin photos and Scatterbrain documents on this page. They are kept
 * where they live; here is a link to each, so editing one there shows here.
 */
export default function FrontAttachments({ frontId, frontTitle }: { frontId: string; frontTitle: string }) {
  const [list, setList] = useState<FrontAttachment[] | null>(null)
  const [picking, setPicking] = useState(false)
  const openNote = useOpenNote()
  const [editing, setEditing] = useState<DocInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      setList((await api<{ attachments: FrontAttachment[] }>(`/api/dough/fronts/${frontId}/attachments`)).attachments)
    } catch (err) {
      setError(message(err))
    }
  }, [frontId])
  useEffect(() => void load(), [load])

  // Photos pasted or dropped here go into Porcupin, in the Porcupin project
  // named after this one (made the first time), and are attached to this page.
  const [adding, setAdding] = useState({ done: 0, total: 0 })
  const [notes, setNotes] = useState<string[]>([])
  const [over, setOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const board = useRef<Promise<BoardView> | null>(null)
  const boardFor = useCallback(() => {
    board.current ??= api<BoardView>('/api/porcupin/boards', 'POST', { name: frontTitle, ensure: true })
      .catch((err) => { board.current = null; throw err })
    return board.current
  }, [frontTitle])
  useEffect(() => { board.current = null }, [frontTitle])

  const intake = useCallback(async (jobs: { name: string; run: (boardId: string) => Promise<UploadResult> }[]) => {
    if (jobs.length === 0) return
    setAdding((p) => ({ ...p, total: p.total + jobs.length }))
    let boardId: string
    try {
      boardId = (await boardFor()).id
    } catch (err) {
      setNotes((n) => [...n, `Porcupin project “${frontTitle}”: ${message(err)}`])
      setAdding({ done: 0, total: 0 })
      return
    }
    for (const job of jobs) {
      try {
        const { pin, duplicate } = await job.run(boardId)
        setList((await api<{ attachments: FrontAttachment[] }>(`/api/dough/fronts/${frontId}/attachments`, 'POST', { kind: 'pin', refId: pin.id })).attachments)
        if (duplicate) setNotes((n) => [...n, `${pin.title ?? job.name} was already in Porcupin, so that one is attached rather than a second copy.`])
      } catch (err) {
        setNotes((n) => [...n, `${job.name}: ${message(err)}`])
      } finally {
        setAdding((p) => (p.done + 1 >= p.total ? { done: 0, total: 0 } : { ...p, done: p.done + 1 }))
      }
    }
  }, [boardFor, frontId, frontTitle])

  const receive = useCallback((data: DataTransfer, quiet: boolean) => {
    const { files, urls, source, rejected, fallback, missed } = readTransfer(data)
    if (rejected > 0 && !quiet) setNotes((n) => [...n, `${rejected} file${rejected === 1 ? ' was' : 's were'} skipped: only images go to Porcupin. Other files go in Files below.`])
    if (files.length === 0 && urls.length === 0) {
      if (missed) setNotes((n) => [...n, missed])
      else if (!quiet && rejected === 0) setNotes((n) => [...n, 'That had no image or link in it.'])
      return
    }
    void intake([
      ...files.map((f) => ({ name: f.name, run: (b: string) => uploadFile(f, b, source) })),
      ...urls.map((u) => ({
        name: u.startsWith('data:') ? 'Pasted image' : new URL(u).hostname,
        run: (b: string) => (fallback ? uploadUrl(u, b).catch(() => uploadFile(fallback, b, u)) : uploadUrl(u, b)),
      })),
    ])
  }, [intake])

  // Ctrl+V anywhere on the tab. Words pasted into a field stay words; a
  // picture with no words has nowhere to go there, so it is taken all the same.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const data = e.clipboardData
      if (!data || e.defaultPrevented) return
      const hasFile = Array.from(data.items ?? []).some((i) => i.kind === 'file' && i.type.startsWith('image/'))
      if (isEditable(e.target)) {
        if (!(hasFile && data.getData('text/plain') === '')) return
      } else if (!hasFile && !data.getData('text/html').includes('<img')) {
        return // a bare link or text pasted onto the page is not meant as a photo
      }
      e.preventDefault()
      receive(data, true)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [receive])

  const attach = async (a: Attachable) => {
    setError(null)
    try {
      setList((await api<{ attachments: FrontAttachment[] }>(`/api/dough/fronts/${frontId}/attachments`, 'POST', { kind: a.kind, refId: a.refId })).attachments)
    } catch (err) {
      setError(message(err))
    }
  }
  const detach = async (a: FrontAttachment) => {
    setError(null)
    try {
      await api(`/api/dough/attachments/${a.id}`, 'DELETE')
      await load()
    } catch (err) {
      setError(message(err))
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[11px] font-medium uppercase tracking-wide text-gray-500">From Porcupin, Scatterbrain and Reading</h3>
        {!picking && <button className="text-xs text-sky-800 hover:underline" onClick={() => setPicking(true)}>+ Attach a photo or document</button>}
      </div>
      {picking && (
        <Picker attached={new Set((list ?? []).map((a) => `${a.kind}:${a.refId}`))} onPick={attach} onClose={() => setPicking(false)} />
      )}
      <button
        type="button"
        onClick={() => fileInput.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); receive(e.dataTransfer, false) }}
        className={`flex w-full flex-col items-center gap-0.5 rounded-lg border border-dashed px-3 py-3 text-center text-xs ${
          over ? 'border-amber-600 bg-amber-50 text-amber-900' : 'border-gray-300 text-gray-500 hover:border-amber-500 hover:text-amber-900'
        }`}
      >
        <span className="text-sm font-medium">
          {adding.total > 0 ? `Adding ${Math.min(adding.done + 1, adding.total)} of ${adding.total}…` : over ? 'Drop to add' : 'Paste a photo (Ctrl+V), drop one here, or click to browse'}
        </span>
        <span>Goes to Porcupin, in its project “{frontTitle}”, and is attached here.</span>
      </button>
      <input
        ref={fileInput} type="file" multiple hidden
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          void intake(files.map((f) => ({ name: f.name, run: (b: string) => uploadFile(f, b, null) })))
        }}
      />
      {notes.length > 0 && (
        <div className="flex items-start justify-between gap-3 rounded bg-amber-50 px-3 py-2 text-xs text-amber-950">
          <ul className="min-w-0 space-y-1">{notes.map((n, i) => <li key={i} className="break-words">{n}</li>)}</ul>
          <button className="shrink-0 text-amber-800 hover:underline" onClick={() => setNotes([])}>Dismiss</button>
        </div>
      )}
      {error && <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}
      {list && list.length === 0 && !picking && <p className="text-sm text-gray-500">None attached.</p>}
      {list && list.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
          {list.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2">
              {a.kind === 'note' ? (
                <button className="flex min-w-0 items-center gap-3 text-left hover:opacity-80" title="Read it beside the page" onClick={() => openNote(`id:${a.refId}`)}>
                  <Thumb a={a} />
                  <Label a={a} />
                </button>
              ) : a.kind === 'reading' ? (
                <a href={`/reading?d=${encodeURIComponent(a.refId)}`} className="flex min-w-0 items-center gap-3 hover:opacity-80" title="Open in Reading">
                  <Thumb a={a} />
                  <Label a={a} />
                </a>
              ) : a.kind === 'pin' ? (
                <a href={`/porcupin?pin=${encodeURIComponent(a.refId)}`} className="flex min-w-0 items-center gap-3 hover:opacity-80" title="Open in Porcupin">
                  <Thumb a={a} />
                  <Label a={a} />
                </a>
              ) : (
                <button className="flex min-w-0 items-center gap-3 text-left hover:opacity-80" title="Open to read or write" onClick={() => setEditing(asDoc(a))}>
                  <Thumb a={a} />
                  <Label a={a} />
                </button>
              )}
              <button className="ml-auto shrink-0 text-xs text-gray-400 hover:text-gray-800" title="Take it off this page (it stays where it is)" onClick={() => void detach(a)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <DocEditor doc={editing} onClose={() => { setEditing(null); void load() }} />}
    </div>
  )
}
