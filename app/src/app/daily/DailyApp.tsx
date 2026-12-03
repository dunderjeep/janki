'use client'

import { ResizeHandle, usePanelWidth } from '@/components/ResizeHandle'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import OrgEditor, { type OrgEditorHandle } from '@/components/org/OrgEditor'
import { useOpenNote } from '@/components/org/NotePanels'
import RoutinePanel from '@/components/routine/RoutinePanel'
import WordPanel from '@/components/words/WordPanel'
import { PrincipleToday } from '@/components/principles/PrinciplePanel'
import SideNote from '@/components/daily/SideNote'
import DailyAgenda from '@/components/daily/DailyAgenda'
import DailyOnTheGo from '@/components/daily/DailyOnTheGo'
import DailyPeople from '@/components/daily/DailyPeople'
import LinkPicker from '@/components/org/LinkPicker'

type Daily = { date: string; path: string; exists: boolean; text: string; sha: string | null }

const today = () => new Date().toLocaleDateString('sv-SE')
const shift = (day: string, n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE') }
const long = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

/** How long typing must pause before the daily is saved. */
const SAVE_AFTER_MS = 1000

/**
 * A day's daily, open to write in. It saves itself a moment after you stop
 * typing. If the daily changed somewhere else meanwhile (another tab, a tick
 * in Quilt's routine panel), saving stops and asks rather than overwrite it.
 */
export default function DailyApp({ initialDate, embedded = false }: {
  initialDate: string | null
  /** Inside another page (Next's Daily tab): fit its width and leave the address bar alone. */
  embedded?: boolean
}) {
  const router = useRouter()
  const [date, setDate] = useState(initialDate ?? today())
  const [daily, setDaily] = useState<Daily | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<'saved' | 'unsaved' | 'saving' | 'conflict'>('saved')
  const [conflict, setConflict] = useState<{ text: string; sha: string } | null>(null)
  const [making, setMaking] = useState(false)
  const [linking, setLinking] = useState(false)
  /** The daily's sha as last saved here: tells the routine panel to read again. */
  const [savedSha, setSavedSha] = useState<string | null>(null)
  const editor = useRef<OrgEditorHandle>(null)
  const latest = useRef('')
  const sha = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef<Promise<void> | null>(null)
  // Dates are written in the reader's own locale and time zone, which the server can't know: wait for the browser.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const load = useCallback(async (day: string) => {
    setError('')
    const res = await fetch(`/api/org/daily?date=${day}`)
    const body = await res.json()
    if (!res.ok) { setError(body.error ?? 'Could not load the daily'); return }
    latest.current = body.text
    sha.current = body.sha
    setSavedSha(body.sha)
    setDaily(body)
    setStatus('saved')
    setConflict(null)
  }, [])

  useEffect(() => { void load(date) }, [date, load])

  const save = useCallback(async (force = false) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (inFlight.current) await inFlight.current
    const sent = latest.current
    const run = (async () => {
      setStatus('saving')
      const res = await fetch('/api/org/daily', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, text: sent, expectedSha: sha.current, force }),
      })
      const body = await res.json().catch(() => ({}))
      if (res.status === 409) {
        setConflict({ text: body.text, sha: body.sha })
        setStatus('conflict')
        return
      }
      if (!res.ok) { setError(body.error ?? 'Could not save'); setStatus('unsaved'); return }
      sha.current = body.sha
      setSavedSha(body.sha)
      setConflict(null)
      // The stored text is the canonical layout of what was sent; take it only if nothing was typed since.
      if (latest.current === sent && body.text !== sent) {
        latest.current = body.text
        editor.current?.setText(body.text)
      }
      setStatus(latest.current === sent || latest.current === body.text ? 'saved' : 'unsaved')
    })()
    inFlight.current = run
    await run
    inFlight.current = null
  }, [date])

  const changed = useCallback((text: string) => {
    // The text put in from outside (a routine tick) is already what is stored.
    if (text === latest.current) return
    latest.current = text
    if (status === 'conflict') return
    setStatus('unsaved')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { void save() }, SAVE_AFTER_MS)
  }, [save, status])

  // Don't lose the last few keystrokes when leaving.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (status === 'unsaved' || status === 'saving') { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [status])

  const go = async (day: string) => {
    if (status === 'unsaved') await save()
    setDaily(null)
    setDate(day)
    if (!embedded) router.replace(day === today() ? '/daily' : `/daily?date=${day}`)
  }

  const make = async () => {
    setMaking(true)
    try {
      const res = await fetch('/api/org/daily', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date }) })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? 'Could not make the daily')
      latest.current = body.daily.text
      sha.current = body.daily.sha
      setDaily(body.daily)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setMaking(false)
    }
  }

  /**
   * The routine panel ticked a box in this daily: take the new text into the
   * editor. Anything typed is saved first, so the tick lands on top of it.
   */
  const afterTick = async () => {
    if (status === 'unsaved' || status === 'saving') await save()
    const res = await fetch(`/api/org/daily?date=${date}`)
    const body = await res.json()
    if (!res.ok) return
    if (!daily?.exists) { latest.current = body.text; sha.current = body.sha; setDaily(body); return }
    latest.current = body.text
    sha.current = body.sha
    editor.current?.setText(body.text)
    setStatus('saved')
    setConflict(null)
  }

  // Notes open beside the daily; web links in a new tab.
  const openNote = useOpenNote()
  const follow = (target: string) => openNote(target, `daily/${date}.org`)

  const [panels, setPanels] = usePanels()
  // Each side's width, dragged at its inner edge and kept in this browser.
  const [leftW, setLeftW, resetLeftW] = usePanelWidth('daily:left', 320, 220, 640)
  const [rightW, setRightW, resetRightW] = usePanelWidth('daily:right', 400, 260, 900)

  return (
    // The journal comes first. The routine and the word sit to its left on a
    // wide screen, the note beside it (This week) to its right; on a narrower
    // one they fall below it. Either side folds to a thin rail.
    <div
      className={`grid gap-5 lg:grid-cols-[var(--left)_minmax(0,1fr)] xl:grid-cols-[var(--left)_minmax(0,1fr)_var(--right)] ${embedded ? '' : 'mx-auto max-w-[1800px] px-4 py-6'}`}
      style={{ '--left': panels.left ? `${leftW}px` : '2.25rem', '--right': panels.right ? `${rightW}px` : '2.25rem' } as React.CSSProperties}>
      <aside className="relative order-2 lg:order-1 lg:sticky lg:top-4 lg:self-start">
        {panels.left ? (
          <>
          <div className="space-y-3 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
            <FoldButton side="left" onClick={() => setPanels({ left: false })} />
            <PrincipleToday date={date} />
            <RoutinePanel date={date} refreshKey={savedSha} onChanged={() => void afterTick()} />
            <RoutinePanel list="consider" date={date} refreshKey={savedSha} onChanged={() => void afterTick()} />
            <WordPanel date={date} onChanged={() => void afterTick()} />
          </div>
          <ResizeHandle side="left" width={leftW} onWidth={setLeftW} onReset={resetLeftW} min={220} max={640} offset="-0.625rem" className="hidden lg:block" />
          </>
        ) : <Rail side="left" label="Routine · principle · word" onClick={() => setPanels({ left: true })} />}
      </aside>
      <main className="order-1 min-w-0 lg:order-2">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button onClick={() => go(shift(date, -1))} className="rounded-md border border-gray-200 px-2 py-1 text-sm text-gray-600 hover:bg-gray-50" aria-label="Previous day">‹</button>
        <input type="date" value={date} onChange={(e) => e.target.value && go(e.target.value)} className="rounded-md border border-gray-200 px-2 py-1 text-sm" />
        <button onClick={() => go(shift(date, 1))} className="rounded-md border border-gray-200 px-2 py-1 text-sm text-gray-600 hover:bg-gray-50" aria-label="Next day">›</button>
        {mounted && date !== today() && <button onClick={() => go(today())} className="text-sm text-sky-800 hover:underline">Today</button>}
        <span className="ml-auto text-xs text-gray-500" role="status">
          {status === 'saved' && daily?.exists && 'Saved'}
          {status === 'unsaved' && 'Typing…'}
          {status === 'saving' && 'Saving…'}
          {status === 'conflict' && <span className="text-amber-700">Not saved: changed elsewhere</span>}
        </span>
      </div>
      <h1 className="mb-1 text-2xl font-semibold text-gray-900">{mounted ? long(date) : date}</h1>
      <p className="mb-3 text-xs text-gray-500">
        Ctrl+K links a note · click follows a link · click a box to tick it ·{' '}
        <Link href="/next?tab=plan" className="text-sky-800 hover:underline">plan in Next</Link>
      </p>

      {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      {conflict && (
        <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          This daily changed somewhere else since you opened it (perhaps a tick in Quilt, or another tab).
          <div className="mt-1.5 flex gap-3">
            <button className="underline" onClick={() => { latest.current = conflict.text; sha.current = conflict.sha; editor.current?.setText(conflict.text); setConflict(null); setStatus('saved') }}>
              Use the other version
            </button>
            <button className="underline" onClick={() => { sha.current = conflict.sha; void save(true) }}>Keep what I typed</button>
          </div>
        </div>
      )}

      {daily && !daily.exists && (
        <div className="rounded-xl border border-dashed border-gray-300 p-6 text-center">
          <p className="mb-3 text-sm text-gray-600">No daily for this day yet.</p>
          <button onClick={make} disabled={making} className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50">
            {making ? 'Making…' : 'Make it from the template'}
          </button>
          <p className="mt-2 text-xs text-gray-400">The journal from Templates/routine.org. The routine, goals and the rest are in the panels.</p>
        </div>
      )}

      {daily?.exists && (
        <div className="rounded-xl border border-gray-200 bg-white px-5">
          <OrgEditor key={`${date}:${daily.sha === null ? 'new' : 'loaded'}`} ref={editor} initial={daily.text} onChange={changed}
            onLinkRequest={() => setLinking(true)} onFollow={follow} onSave={() => void save()} placeholderText="Write…" />
        </div>
      )}

      </main>

      <aside className="relative order-3 lg:col-span-2 xl:col-span-1 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:self-start">
        {panels.right ? (
          <>
          <div className="space-y-2 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
            <FoldButton side="right" onClick={() => setPanels({ right: false })} />
            <DailyAgenda date={date} onPick={(d) => void go(d)} />
            <DailyOnTheGo />
            <DailyPeople />
            <SideNote />
          </div>
          <ResizeHandle side="right" width={rightW} onWidth={setRightW} onReset={resetRightW} min={260} max={900} offset="-0.625rem" className="hidden xl:block" />
          </>
        ) : <Rail side="right" label="Calendar · on the go · people · notes" onClick={() => setPanels({ right: true })} />}
      </aside>

      {linking && <LinkPicker onPick={(h) => { setLinking(false); editor.current?.insert(`[[id:${h.orgId}][${h.title.replace(/[[\]]/g, '')}]]`) }} onClose={() => { setLinking(false); editor.current?.focus() }} />}
    </div>
  )
}

type Panels = { left: boolean; right: boolean }
const PANELS_KEY = 'janki:daily-panels'

/** Which side panels are open, remembered in this browser. */
function usePanels(): [Panels, (change: Partial<Panels>) => void] {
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

function FoldButton({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  return (
    <div className={`flex ${side === 'left' ? 'justify-end' : 'justify-start'}`}>
      <button onClick={onClick} title="Fold this side away" aria-label={`Fold the ${side} panel`}
        className="rounded px-1.5 py-0.5 text-xs text-gray-400 hover:bg-gray-100 hover:text-gray-800">
        {side === 'left' ? '« fold' : 'fold »'}
      </button>
    </div>
  )
}

/** A folded side: a thin strip on a wide screen, a bar on a narrow one. Click to unfold. */
function Rail({ side, label, onClick }: { side: 'left' | 'right'; label: string; onClick: () => void }) {
  return (
    // The left side stands beside the daily from lg up, the right from xl up.
    <button onClick={onClick} title="Unfold" aria-label={`Unfold the ${side} panel`}
      className={`flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-2 py-2 text-xs text-gray-500 hover:border-gray-300 hover:text-gray-900 ${side === 'left' ? 'lg:min-h-[12rem] lg:flex-col lg:py-3' : 'xl:min-h-[12rem] xl:flex-col xl:py-3'}`}>
      <span aria-hidden>{side === 'left' ? '»' : '«'}</span>
      <span className={side === 'left' ? 'lg:[writing-mode:vertical-rl]' : 'xl:[writing-mode:vertical-rl]'}>{label}</span>
    </button>
  )
}
