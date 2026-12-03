'use client'

/**
 * One plan note (this week, this month, …) open to read and write, folded to
 * its title until opened. It saves a moment after typing stops, as the daily
 * does, and stops and asks if the note changed somewhere else meanwhile.
 * Boxes tick with a click; links open beside the page.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import OrgEditor, { type OrgEditorHandle } from '@/components/org/OrgEditor'
import { useOpenNote } from '@/components/org/NotePanels'

type Loaded = { path: string; title: string; text: string; sha: string | null }

export default function OrgNoteCard({ path, title, badge, startOpen = false, onSaved, height = 'max-h-[70vh]' }: {
  path: string
  title: string
  badge?: string
  startOpen?: boolean
  onSaved?: () => void
  /** How tall the open note may grow before it scrolls. */
  height?: string
}) {
  const [open, setOpen] = useState(startOpen)
  const [note, setNote] = useState<Loaded | null>(null)
  const [status, setStatus] = useState<'saved' | 'unsaved' | 'saving' | 'conflict'>('saved')
  const [error, setError] = useState('')
  const [other, setOther] = useState<{ text: string; sha: string } | null>(null)
  const editor = useRef<OrgEditorHandle>(null)
  const latest = useRef('')
  const sha = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const openNote = useOpenNote()

  const load = useCallback(async () => {
    const res = await fetch(`/api/plan/note?path=${encodeURIComponent(path)}`)
    const body = await res.json()
    if (!res.ok) { setError(body.error ?? 'Could not read the note'); return }
    latest.current = body.text
    sha.current = body.sha
    setNote(body)
    setStatus('saved')
  }, [path])
  useEffect(() => { if (open && !note) void load() }, [open, note, load])

  const save = useCallback(async (force = false) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    const sent = latest.current
    setStatus('saving')
    const res = await fetch('/api/plan/note', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, text: sent, expectedSha: sha.current, force }),
    })
    const body = await res.json().catch(() => ({}))
    if (res.status === 409) { setOther({ text: body.text, sha: body.sha }); setStatus('conflict'); return }
    if (!res.ok) { setError(body.error ?? 'Could not save'); setStatus('unsaved'); return }
    sha.current = body.sha
    setOther(null)
    if (latest.current === sent && body.text !== sent) { latest.current = body.text; editor.current?.setText(body.text) }
    setStatus(latest.current === sent || latest.current === body.text ? 'saved' : 'unsaved')
    onSaved?.()
  }, [path, onSaved])

  const changed = useCallback((text: string) => {
    if (text === latest.current) return
    latest.current = text
    if (status === 'conflict') return
    setStatus('unsaved')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { void save() }, 1000)
  }, [save, status])

  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void save() } }, [save])

  return (
    <section className="rounded-xl border border-gray-200 bg-white">
      <header className="flex items-center gap-2 px-4 py-2.5">
        <button onClick={() => setOpen((o) => !o)} className="flex min-w-0 flex-1 items-baseline gap-2 text-left" aria-expanded={open}>
          <span className="w-3 text-gray-400">{open ? '▾' : '▸'}</span>
          <span className="truncate text-sm font-semibold text-gray-900">{title}</span>
          {badge && <span className="text-xs text-gray-500">{badge}</span>}
        </button>
        {open && (
          <span className="text-[11px] text-gray-400" role="status">
            {status === 'unsaved' && 'Typing…'}
            {status === 'saving' && 'Saving…'}
            {status === 'conflict' && <span className="text-amber-700">Not saved: changed elsewhere</span>}
          </span>
        )}
      </header>
      {open && (
        <div className="border-t border-gray-100 px-4">
          {error && <p className="py-2 text-xs text-red-700">{error}</p>}
          {other && (
            <div className="my-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              This note changed somewhere else since it opened.
              <span className="ml-2 inline-flex gap-3">
                <button className="underline" onClick={() => { latest.current = other.text; sha.current = other.sha; editor.current?.setText(other.text); setOther(null); setStatus('saved') }}>Use the other version</button>
                <button className="underline" onClick={() => { sha.current = other.sha; void save(true) }}>Keep mine</button>
              </span>
            </div>
          )}
          {!note && !error && <p className="py-2 text-xs text-gray-400">Reading…</p>}
          {note && (
            <div className={`${height} overflow-y-auto [&_.cm-content]:!pb-6 [&_.cm-content]:!pt-2 [&_.cm-editor]:!text-[15px]`}>
              <OrgEditor ref={editor} initial={note.text} onChange={changed} onSave={() => void save()} className="min-h-[4rem]"
                onFollow={(t) => openNote(t, path)} placeholderText="Write…" />
            </div>
          )}
        </div>
      )}
    </section>
  )
}
