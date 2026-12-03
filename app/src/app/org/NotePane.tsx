'use client'

/**
 * One note open to edit, as org text. It saves itself a moment after typing
 * stops, and on leaving. If the note changed elsewhere since it was opened,
 * saving stops and asks, as the daily does.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react'
import OrgEditor, { type OrgEditorHandle } from '@/components/org/OrgEditor'
import LinkPicker from '@/components/org/LinkPicker'
import { getJson, titleIn, type Target } from './shared'

type File = { rkey: string; path: string | null; title: string; text: string; sha: string; updatedAt: string }
type Status = 'saved' | 'unsaved' | 'saving' | 'conflict'

const SAVE_AFTER_MS = 1000

export type NotePaneHandle = { revealHeading: (idx: number) => void }

const NotePane = forwardRef<NotePaneHandle, {
  target: Target
  /** A link clicked in this note: its target and this note's path. */
  onFollow: (target: string, fromPath: string | null) => void
  /** Saved: the note's title (as its text now says) and when. */
  onSaved: (rkey: string, title: string | null) => void
  onFocus?: () => void
  /** Buttons for the header's right end. */
  actions?: ReactNode
  /** A tint for the pane that the meta panel is describing. */
  active?: boolean
}>(function NotePane({ target, onFollow, onSaved, onFocus, actions, active }, ref) {
  const { rkey } = target
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<Status>('saved')
  const [conflict, setConflict] = useState<{ text: string; sha: string } | null>(null)
  const [linking, setLinking] = useState(false)
  const editor = useRef<OrgEditorHandle>(null)
  const latest = useRef('')
  const sha = useRef<string | null>(null)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef<Promise<void> | null>(null)
  const cb = useRef({ onSaved })
  cb.current = { onSaved }

  useImperativeHandle(ref, () => ({ revealHeading: (idx) => editor.current?.revealHeading(idx) }), [])

  useEffect(() => {
    let live = true
    setFile(null); setError('')
    getJson<File>(`/api/notes/files/${rkey}`)
      .then((f) => {
        if (!live) return
        latest.current = f.text
        sha.current = f.sha
        dirty.current = false
        setFile(f)
        setStatus('saved')
        setConflict(null)
      })
      .catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [rkey])

  // Land on the heading asked for, once the text is in, and again whenever it is asked for anew.
  useEffect(() => {
    if (!file) return
    const t = setTimeout(() => editor.current?.revealHeading(target.idx ?? 0), 0)
    return () => clearTimeout(t)
  }, [file, target.idx, target.n])

  const save = useCallback(async (force = false) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (inFlight.current) await inFlight.current
    if (!dirty.current && !force) return
    const sent = latest.current
    const run = (async () => {
      setStatus('saving')
      try {
        const res = await fetch(`/api/notes/files/${rkey}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: sent, expectedSha: sha.current, force }),
          keepalive: sent.length < 60_000,
        })
        const body = await res.json().catch(() => ({}))
        if (res.status === 409) { setConflict({ text: body.text, sha: body.sha }); setStatus('conflict'); return }
        if (!res.ok) { setError(body.error ?? 'Could not save'); setStatus('unsaved'); return }
        sha.current = body.sha
        setConflict(null)
        setError('')
        if (latest.current === sent) {
          dirty.current = false
          // The stored text is the canonical layout of what was sent; take it only if nothing was typed since.
          if (body.text !== sent) { latest.current = body.text; editor.current?.setText(body.text) }
          setStatus('saved')
        } else setStatus('unsaved')
        cb.current.onSaved(rkey, titleIn(sent))
      } catch {
        setStatus('unsaved')
        setError('Could not reach janki to save')
      }
    })()
    inFlight.current = run
    await run
    inFlight.current = null
  }, [rkey])

  const changed = useCallback((text: string) => {
    if (text === latest.current) return
    latest.current = text
    dirty.current = true
    if (conflict) return
    setStatus('unsaved')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { void save() }, SAVE_AFTER_MS)
  }, [save, conflict])

  // Leaving this note (another opened in its place, or the pane closed): save what was typed.
  useEffect(() => () => { if (dirty.current) void save() }, [save])
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  return (
    <section onFocus={onFocus} onMouseDown={onFocus}
      className={`flex h-full min-h-[60vh] flex-col rounded-xl border bg-white ${active ? 'border-sky-300 ring-1 ring-sky-100' : 'border-gray-200'}`}>
      <header className="flex items-center gap-2 border-b border-gray-100 px-4 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-gray-900">{file?.title ?? (error ? 'Not opened' : 'Opening…')}</div>
          {file?.path && <div className="truncate text-[11px] text-gray-400">{file.path}</div>}
        </div>
        <span className="shrink-0 text-xs text-gray-500" role="status">
          {status === 'saved' && file && 'Saved'}
          {status === 'unsaved' && 'Typing…'}
          {status === 'saving' && 'Saving…'}
          {status === 'conflict' && <span className="text-amber-700">Not saved</span>}
        </span>
        {file && (
          <button onClick={() => setLinking(true)} title="Link a note (Ctrl+K)"
            className="shrink-0 rounded px-1.5 py-0.5 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-900">+ link</button>
        )}
        {actions}
      </header>

      {error && <p className="mx-4 mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {conflict && (
        <div className="mx-4 mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          This note changed somewhere else since you opened it.
          <div className="mt-1.5 flex gap-3">
            <button className="underline" onClick={() => {
              latest.current = conflict.text; sha.current = conflict.sha; dirty.current = false
              editor.current?.setText(conflict.text); setConflict(null); setStatus('saved')
            }}>Use the other version</button>
            <button className="underline" onClick={() => { sha.current = conflict.sha; void save(true) }}>Keep what I typed</button>
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-5">
        {file && (
          <OrgEditor key={rkey} ref={editor} initial={file.text} onChange={changed} className="min-h-full"
            onLinkRequest={() => setLinking(true)} onFollow={(t) => onFollow(t, file.path)} onSave={() => void save()} placeholderText="Write…" />
        )}
      </div>

      {linking && (
        <LinkPicker
          onPick={(h) => { setLinking(false); editor.current?.insert(`[[id:${h.orgId}][${h.title.replace(/[[\]]/g, '')}]]`) }}
          onClose={() => { setLinking(false); editor.current?.focus() }} />
      )}
    </section>
  )
})

export default NotePane
