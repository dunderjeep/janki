'use client'

/**
 * Principles. `today` shows the one to keep in mind today, with its if-then
 * and a quick "practised / missed" log; `all` is the collection, to add to as
 * you go, edit, pause, or pick one for today.
 */
import { useCallback, useEffect, useState } from 'react'
import { OrgInline } from '@/components/org/NotePanels'
import type { PrinciplesDay, PrincipleView } from '@/lib/principles'
import { foldMark, useFolded } from '@/components/useFolded'

export const PRINCIPLES_EVENT = 'janki:principles'

async function call(url: string, body?: unknown): Promise<PrinciplesDay> {
  const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong')
  return json
}

function usePrinciples(date: string) {
  const [day, setDay] = useState<PrinciplesDay | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { setDay(await call(`/api/principles?date=${date}`)); setError('') } catch (e) { setError((e as Error).message) }
  }, [date])
  useEffect(() => {
    void load()
    const again = () => void load()
    window.addEventListener(PRINCIPLES_EVENT, again)
    return () => window.removeEventListener(PRINCIPLES_EVENT, again)
  }, [load])
  const op = async (body: object) => {
    try {
      setDay(await call('/api/principles', { date, ...body }))
      setError('')
      window.dispatchEvent(new Event(PRINCIPLES_EVENT))
    } catch (e) { setError((e as Error).message) }
  }
  return { day, error, op }
}

const DOT = { practised: 'bg-violet-500 border-violet-500', missed: 'bg-white border-violet-300', none: 'bg-transparent border-gray-200' }

function Dots({ p }: { p: PrincipleView }) {
  return (
    <span className="flex gap-px" aria-hidden>
      {p.recent.map((r) => (
        <span key={r.date} title={`${r.date}: ${r.mark ?? 'nothing logged'}`} className={`h-2.5 w-2 rounded-[2px] border ${DOT[r.mark ?? 'none']}`} />
      ))}
    </span>
  )
}

function IfThen({ p, className = '' }: { p: PrincipleView; className?: string }) {
  if (!p.when && !p.then) return null
  return (
    <p className={`text-sm text-gray-700 ${className}`}>
      {p.when && <><span className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">When</span> {p.when} </>}
      {p.then && <><span className="text-violet-400">→</span> <span className="font-medium text-gray-900">{p.then}</span></>}
    </p>
  )
}

// ── Today ────────────────────────────────────────────────────────────────────

export function PrincipleToday({ date }: { date: string }) {
  const { day, error, op } = usePrinciples(date)
  const [note, setNote] = useState('')
  const [mode, setMode] = useState<'view' | 'choose' | 'edit' | 'all'>('view')
  const [open, toggle] = useFolded('daily:principle')
  const choosing = mode === 'choose'
  const p = day?.today
  const logged = p?.log.filter((l) => l.date === date) ?? []
  const log = (ok: boolean) => { if (p) { void op({ op: 'log', id: p.id, ok, note }); setNote('') } }

  return (
    <section className="rounded-xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white px-4 py-3">
      <div className="flex items-baseline gap-2">
        <button onClick={toggle} aria-expanded={open} className="flex min-w-0 flex-1 items-baseline gap-1.5 text-left">
          <span aria-hidden className="w-3 shrink-0 text-xs text-violet-400">{foldMark(open)}</span>
          <h2 className="shrink-0 text-xs font-medium uppercase tracking-wide text-violet-800">Principle for today</h2>
          {!open && p && <span className="min-w-0 truncate text-sm font-medium text-gray-900">{p.raw.replace(/\[\[[^\]]*\]\[([^\]]*)\]\]/g, '$1')}</span>}
        </button>
        {open && day && (
          <span className="flex shrink-0 gap-2 text-[11px] text-violet-700">
            {mode !== 'view'
              ? <button className="hover:underline" onClick={() => setMode('view')}>{mode === 'all' ? 'done' : 'cancel'}</button>
              : <>
                  {day.all.length > 1 && <button className="hover:underline" onClick={() => setMode('choose')}>choose</button>}
                  {p && <button className="hover:underline" onClick={() => setMode('edit')}>edit</button>}
                  <button className="hover:underline" onClick={() => setMode('all')} title="Add, edit, pause or delete principles">all{day.all.length ? ` (${day.all.length})` : ''}</button>
                </>}
          </span>
        )}
      </div>
      {open && <>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
      {day && !p && mode === 'view' && (
        <p className="mt-1 text-sm text-gray-500">
          No principles yet. <button className="text-violet-700 hover:underline" onClick={() => setMode('all')}>Add one</button>
        </p>
      )}
      {mode === 'all' && <div className="mt-1.5"><PrincipleList date={date} bare /></div>}
      {mode === 'edit' && p && (
        <ul className="mt-1">
          <EditRow p={p} onSave={(b) => { void op({ op: 'update', id: p.id, ...b }); setMode('view') }} onCancel={() => setMode('view')}
            onDelete={() => { if (window.confirm('Delete this principle and its log?')) { void op({ op: 'delete', id: p.id }); setMode('view') } }}
            onPause={() => { void op({ op: 'update', id: p.id, paused: !p.paused }); setMode('view') }} paused={p.paused} />
        </ul>
      )}
      {choosing && day && (
        <ul className="mt-1.5 max-h-56 space-y-0.5 overflow-y-auto">
          {day.all.map((x) => (
            <li key={x.id}>
              <button onClick={() => { void op({ op: 'pick', id: x.id }); setMode('view') }}
                className={`w-full rounded px-1.5 py-0.5 text-left text-sm hover:bg-white ${x.id === p?.id ? 'font-medium text-violet-900' : 'text-gray-800'} ${x.paused ? 'opacity-50' : ''}`}>
                <OrgInline text={x.raw} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {p && mode === 'view' && (
        <>
          <p className="mt-0.5 text-lg font-semibold leading-snug text-gray-900"><OrgInline text={p.raw} /></p>
          <IfThen p={p} className="mt-0.5" />
          <div className="mt-2 flex items-center gap-2">
            <Dots p={p} />
            <span className="text-[11px] text-gray-500">{p.practised} day{p.practised === 1 ? '' : 's'} practised</span>
          </div>
          {logged.length > 0 && (
            <ul className="mt-1.5 space-y-0.5">
              {logged.map((l, i) => (
                <li key={i} className={`text-xs ${l.ok ? 'text-violet-900' : 'text-gray-500'}`}>{l.ok ? '✓ practised' : '· missed'}{l.note ? `: ${l.note}` : ''}</li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="When? How early did I notice?"
              onKeyDown={(e) => e.key === 'Enter' && log(true)}
              className="min-w-0 flex-1 rounded border border-violet-200 bg-white px-2 py-1 text-xs focus:border-violet-500 focus:outline-none" />
            <button onClick={() => log(true)} className="rounded bg-violet-600 px-2.5 py-1 text-xs text-white hover:bg-violet-700">Practised</button>
            <button onClick={() => log(false)} className="rounded border border-violet-200 px-2.5 py-1 text-xs text-violet-800 hover:bg-violet-50">Missed it</button>
          </div>
        </>
      )}
      </>}
    </section>
  )
}

// ── All of them ──────────────────────────────────────────────────────────────

export function PrincipleList({ date, bare = false }: { date: string; /** Inside another card: no frame or title. */ bare?: boolean }) {
  const { day, error, op } = usePrinciples(date)
  const [raw, setRaw] = useState('')
  const [when, setWhen] = useState('')
  const [then, setThen] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const add = () => {
    if (!raw.trim()) return
    void op({ op: 'add', raw, when, then })
    setRaw(''); setWhen(''); setThen('')
  }
  const field = 'min-w-0 rounded border border-gray-200 px-2 py-1 text-sm focus:border-violet-500 focus:outline-none'

  return (
    <section className={bare ? '' : 'rounded-xl border border-gray-200 bg-white px-4 py-3'}>
      <div className={`flex items-baseline gap-2 ${bare ? 'hidden' : ''}`}>
        <h2 className="text-sm font-semibold text-gray-900">{day?.title ?? 'Principles'}</h2>
        {day && <span className="text-xs text-gray-500">{day.all.filter((p) => !p.paused).length} in rotation</span>}
      </div>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
      <ul className="mt-1.5 divide-y divide-gray-50">
        {day?.all.map((p) => editing === p.id
          ? <EditRow key={p.id} p={p} onSave={(b) => { void op({ op: 'update', id: p.id, ...b }); setEditing(null) }} onCancel={() => setEditing(null)}
              onDelete={() => { if (window.confirm('Delete this principle and its log?')) { void op({ op: 'delete', id: p.id }); setEditing(null) } }} />
          : (
            <li key={p.id} className={`group py-1.5 ${p.paused ? 'opacity-50' : ''}`}>
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 text-sm font-medium text-gray-900">
                  {day.today?.id === p.id && <span className="mr-1 text-violet-600" title="Today's">●</span>}
                  <OrgInline text={p.raw} />
                </span>
                <Dots p={p} />
              </div>
              <IfThen p={p} className="text-xs" />
              <div className="mt-0.5 flex gap-3 text-[11px] text-gray-400 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                {day.today?.id !== p.id && <button className="hover:text-violet-700" onClick={() => void op({ op: 'pick', id: p.id })}>Today</button>}
                <button className="hover:text-gray-900" onClick={() => setEditing(p.id)}>Edit</button>
                <button className="hover:text-gray-900" onClick={() => void op({ op: 'update', id: p.id, paused: !p.paused })}>{p.paused ? 'Back in rotation' : 'Pause'}</button>
              </div>
            </li>
          ))}
      </ul>
      {day && day.all.length === 0 && <p className="mt-1 text-sm text-gray-500">Collect the principles you want to live by. Give each an if-then to make it something to do.</p>}
      <div className={`mt-2 space-y-1.5 rounded-lg p-2 ${bare ? 'bg-white/70' : 'bg-gray-50'}`}>
        <input value={raw} onChange={(e) => setRaw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="A principle (e.g. Change something)" className={`${field} w-full`} />
        <div className={`flex gap-1.5 ${bare ? 'flex-wrap' : ''}`}>
          <input value={when} onChange={(e) => setWhen(e.target.value)} placeholder="When… (optional)" className={`${field} flex-1`} />
          <input value={then} onChange={(e) => setThen(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="then… (optional)" className={`${field} flex-1`} />
          <button onClick={add} disabled={!raw.trim()} className="rounded bg-violet-600 px-3 py-1 text-sm text-white hover:bg-violet-700 disabled:opacity-40">Add</button>
        </div>
      </div>
    </section>
  )
}

function EditRow({ p, onSave, onCancel, onDelete, onPause, paused }: {
  p: PrincipleView
  onSave: (b: { raw: string; when: string; then: string }) => void
  onCancel: () => void
  onDelete: () => void
  onPause?: () => void
  paused?: boolean
}) {
  const [raw, setRaw] = useState(p.raw)
  const [when, setWhen] = useState(p.when)
  const [then, setThen] = useState(p.then)
  const field = 'w-full rounded border border-gray-200 px-2 py-1 text-sm focus:border-violet-500 focus:outline-none'
  return (
    <li className="space-y-1 py-2">
      <input value={raw} onChange={(e) => setRaw(e.target.value)} className={field} aria-label="Name" autoFocus
        onKeyDown={(e) => { if (e.key === 'Enter' && raw.trim()) onSave({ raw, when, then }); if (e.key === 'Escape') onCancel() }} />
      <input value={when} onChange={(e) => setWhen(e.target.value)} placeholder="When…" className={field} aria-label="When" />
      <input value={then} onChange={(e) => setThen(e.target.value)} placeholder="then…" className={field} aria-label="Then" />
      <div className="flex gap-2 text-xs">
        <button onClick={() => onSave({ raw, when, then })} className="rounded bg-violet-600 px-2.5 py-1 text-white hover:bg-violet-700">Save</button>
        <button onClick={onCancel} className="text-gray-500 hover:underline">Cancel</button>
        {onPause && <button onClick={onPause} className="text-gray-500 hover:underline">{paused ? 'Back in rotation' : 'Pause'}</button>}
        <button onClick={onDelete} className="ml-auto text-gray-400 hover:text-red-700">Delete</button>
      </div>
    </li>
  )
}
