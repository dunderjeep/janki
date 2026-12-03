'use client'

/**
 * Next's calendar: your events, your tasks' SCHEDULED and DEADLINE days, and
 * your anniversaries, in a day, week or month, all read from and written to
 * your org notes (see lib/calendar.ts).
 *
 * Beside it: a small month to jump about, your next actions to drag onto a
 * time (time-blocking), and what is coming up. Keys: t today, d/w/m the view,
 * ←/→ or j/k to move, n to add.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dragTask, type DraggedTask } from '@/components/chains/gtd'
import { ResizeHandle, usePanelWidth } from '@/components/ResizeHandle'
import type { NextAction } from '@/lib/chains/tree'
import { KIND_LABEL, lookOf, type Entry, type Kind } from './entry'
import {
  addDays, addMonths, longDate, mondayOf, monthGrid, monthTitle, shortDate, todayIso, weekNumber, weekTitle,
} from './dates'
import { parseQuick } from './quick'
import TimeGrid from './TimeGrid'
import MonthGrid from './MonthGrid'
import MiniMonth from './MiniMonth'
import { EntryCard, EventEditor, draftOf, whenOf, type Draft } from './Editor'

type View = 'day' | 'week' | 'month'
const VIEW_KEY = 'janki:calendar-view'
const KINDS: Kind[] = ['event', 'scheduled', 'deadline', 'anniversary']

async function call<T = Record<string, unknown>>(body: object): Promise<T> {
  const r = await fetch('/api/calendar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? 'The calendar could not do that')
  return j as T
}

const refOf = (e: Entry) => ({ file: e.file, pos: e.pos, title: e.heading, kind: e.kind, date: e.date })
const inputOf = (d: Draft) => ({ ...d, notes: d.notes ?? null })

export default function CalendarTab({ actions, onChanged, onLocate }: {
  /** Next's actions, to drag onto a time. */
  actions: NextAction[]
  /** Next reloads its lists after the calendar changes a task. */
  onChanged: () => Promise<void> | void
  /** Shows a chain task in Next's outline. */
  onLocate: (chainId: string) => void
}) {
  const [view, setViewState] = useState<View>('week')
  const [cursor, setCursor] = useState(todayIso)
  const [today, setToday] = useState(todayIso)
  const [data, setData] = useState<{ entries: Entry[]; dailies: string[]; eventsNote: string } | null>(null)
  const [error, setError] = useState('')
  const [flash, setFlash] = useState('')
  const [hidden, setHidden] = useState<Set<Kind>>(new Set())
  const [card, setCard] = useState<{ e: Entry; at: DOMRect } | null>(null)
  const [editor, setEditor] = useState<{ draft: Draft; entry?: Entry } | null>(null)
  const [quick, setQuick] = useState('')
  const quickRef = useRef<HTMLInputElement>(null)
  const [side, setSide, resetSide] = usePanelWidth('next:calendar:side', 290, 220, 560)

  useEffect(() => {
    try { const v = localStorage.getItem(VIEW_KEY); if (v === 'day' || v === 'week' || v === 'month') setViewState(v) } catch { /* default */ }
    const t = setInterval(() => setToday(todayIso()), 60_000)
    return () => clearInterval(t)
  }, [])
  const setView = (v: View) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v) } catch { /* not kept */ } }

  const [from, to] = useMemo((): [string, string] => {
    if (view === 'day') return [cursor, cursor]
    if (view === 'week') { const m = mondayOf(cursor); return [m, addDays(m, 6)] }
    const g = monthGrid(cursor)
    return [g[0], g[41]]
  }, [view, cursor])

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/calendar?from=${from}&to=${to}`)
      const j = await r.json()
      if (!r.ok) throw new Error(j.error ?? 'Could not read the calendar')
      setData((d) => ({ entries: j.entries, dailies: j.dailies, eventsNote: j.eventsNote ?? d?.eventsNote ?? 'schedule.org' }))
      setError('')
    } catch (e) { setError((e as Error).message) }
  }, [from, to])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [load])

  // What is coming up: the next 30 days, whatever is on screen.
  const [ahead, setAhead] = useState<Entry[]>([])
  const loadAhead = useCallback(async () => {
    const r = await fetch(`/api/calendar?from=${today}&to=${addDays(today, 30)}`).catch(() => null)
    if (r?.ok) setAhead((await r.json()).entries)
  }, [today])
  useEffect(() => { void loadAhead() }, [loadAhead])

  const say = (s: string) => { setFlash(s); setTimeout(() => setFlash((f) => (f === s ? '' : f)), 4000) }
  const after = async (said: string, touchesTasks = true) => {
    say(said)
    await Promise.all([load(), loadAhead(), touchesTasks ? onChanged() : null])
  }
  const attempt = async (f: () => Promise<void>) => { try { await f() } catch (e) { setError((e as Error).message) } }

  const entries = useMemo(() => (data?.entries ?? []).filter((e) => !hidden.has(e.kind)), [data, hidden])
  const byKey = useCallback((k: string) => data?.entries.find((e) => e.key === k), [data])
  const dailies = useMemo(() => new Set(data?.dailies ?? []), [data])
  const counts = useMemo(() => Object.fromEntries(KINDS.map((k) => [k, (data?.entries ?? []).filter((e) => e.kind === k).length])) as Record<Kind, number>, [data])

  const step = (n: number) => setCursor((c) => (view === 'day' ? addDays(c, n) : view === 'week' ? addDays(c, 7 * n) : addMonths(c, n)))

  // Keys, when not typing.
  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      const el = ev.target as HTMLElement
      if (ev.ctrlKey || ev.metaKey || ev.altKey || el.closest('input, textarea, select, [contenteditable="true"]') || editor) return
      const map: Record<string, () => void> = {
        t: () => setCursor(todayIso()), d: () => setView('day'), w: () => setView('week'), m: () => setView('month'),
        ArrowLeft: () => step(-1), ArrowRight: () => step(1), j: () => step(1), k: () => step(-1),
        n: () => quickRef.current?.focus(),
      }
      if (map[ev.key]) { ev.preventDefault(); map[ev.key]() }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }) // re-bound each render so step sees the view

  // ── Actions ──────────────────────────────────────────────────────────────
  const create = (s: { date: string; time: string | null; endTime: string | null }) =>
    setEditor({ draft: { title: '', date: s.date, endDate: null, time: s.time, endTime: s.endTime, repeat: null, location: null, notes: null, tags: [] } })

  const move = (e: Entry, t: { date: string; time: string | null; endTime: string | null }) => attempt(async () => {
    if (t.date === e.date && t.time === e.time && t.endTime === e.endTime) return
    // Show it there at once; the reload confirms it.
    setData((d) => d && { ...d, entries: d.entries.map((x) => (x.key === e.key ? { ...x, ...t, endDate: x.endDate ? addDays(t.date, Math.round((Date.parse(x.endDate) - Date.parse(x.date)) / 86_400_000)) : null } : x)) })
    const r = await call<{ series?: boolean }>({ op: 'move', ref: refOf(e), to: t })
    await after(`${e.heading}: ${shortDate(t.date)}${t.time ? ` ${t.time}` : ''}${r.series ? ' (the whole series moved)' : ''}`, e.kind !== 'event')
  })

  const dropTask = (t: DraggedTask, date: string, time: string | null) => attempt(async () => {
    const r = await fetch('/api/gtd/snooze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ place: t.domain, id: t.id, until: time ? `${date} ${time}` : date }) })
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Could not schedule that')
    await after(`${t.title}: scheduled ${shortDate(date)}${time ? ` ${time}` : ''}`)
  })

  const remove = (e: Entry) => attempt(async () => {
    const what = e.kind === 'event'
      ? (e.repeat ? `Delete “${e.heading}”, every time it repeats?` : `Delete “${e.heading}”?`)
      : null
    if (what && !confirm(what)) return
    await call({ op: 'remove', ref: refOf(e) })
    setCard(null); setEditor(null)
    await after(e.kind === 'event' ? `Deleted ${e.heading}` : `${e.heading}: off the calendar, still a task`, e.kind !== 'event')
  })

  const done = (e: Entry) => attempt(async () => {
    await call({ op: 'done', ref: refOf(e) })
    setCard(null)
    await after(e.repeat ? `${e.heading}: done, on to its next date` : `${e.heading}: done`)
  })

  const save = async (d: Draft, entry?: Entry) => {
    if (entry) await call({ op: 'update', ref: refOf(entry), event: inputOf(d), notesEditable: entry.notesEditable })
    else await call({ op: 'create', event: inputOf(d) })
    setEditor(null)
    await after(entry ? `Saved ${d.title}` : `Added ${d.title}, ${shortDate(d.date)}${d.time ? ` ${d.time}` : ''}`, !!entry && entry.kind !== 'event')
    if (d.date < from || d.date > to) setCursor(d.date)
  }

  const parsed = useMemo(() => (quick.trim() ? parseQuick(quick, today, view === 'month' && cursor.slice(0, 7) !== today.slice(0, 7) ? cursor : view === 'month' ? today : cursor) : null), [quick, today, cursor, view])
  const addQuick = () => attempt(async () => {
    if (!parsed) return
    await save({ ...parsed, notes: null })
    setQuick('')
  })

  const title = view === 'day' ? longDate(cursor) : view === 'week' ? weekTitle(mondayOf(cursor)) : monthTitle(cursor)
  const nextActions = useMemo(() => actions.filter((a) => a.source === 'chain' && a.id), [actions])

  return (
    <div>
      {/* ── Header ──────────────────────────────────────────────────────── */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button onClick={() => setCursor(todayIso())} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50" title="Today (t)">Today</button>
        <div className="flex">
          <button onClick={() => step(-1)} className="rounded-l-lg border border-gray-200 px-2.5 py-1.5 text-gray-600 hover:bg-gray-50" aria-label="Back" title="Back (←)">‹</button>
          <button onClick={() => step(1)} className="-ml-px rounded-r-lg border border-gray-200 px-2.5 py-1.5 text-gray-600 hover:bg-gray-50" aria-label="On" title="On (→)">›</button>
        </div>
        <h2 className="min-w-0 text-lg font-semibold text-gray-900">
          {title}
          {view !== 'month' && <span className="ml-2 text-xs font-normal text-gray-400">week {weekNumber(cursor)}</span>}
        </h2>

        <form className="relative order-last w-full lg:order-none lg:ml-4 lg:w-auto lg:min-w-[22rem] lg:flex-1" onSubmit={(e) => { e.preventDefault(); void addQuick() }}>
          <input ref={quickRef} value={quick} onChange={(e) => setQuick(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { setQuick(''); quickRef.current?.blur() } }}
            placeholder="Add: Dentist fri 14-15 @clinic #health · every week · 3/12 - 6/12   (n)"
            aria-label="Quick add an event"
            className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm focus:border-sky-500 focus:outline-none" />
          {parsed && (
            <div className="absolute inset-x-0 top-full z-30 mt-1 flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-950 shadow">
              <span className="min-w-0 flex-1 truncate">
                <b className="font-medium">{parsed.title}</b> · {parsed.endDate ? `${shortDate(parsed.date)} – ${shortDate(parsed.endDate)}` : `${shortDate(parsed.date)}${parsed.time ? ` ${parsed.time}–${parsed.endTime}` : ', all day'}`}
                {parsed.repeat && ` · repeats ${parsed.repeat}`}{parsed.location && ` · @ ${parsed.location}`}{parsed.tags.length > 0 && ` · ${parsed.tags.map((t) => `#${t}`).join(' ')}`}
              </span>
              <span className="shrink-0 text-sky-700">Enter adds · </span>
              <button type="button" className="shrink-0 underline" onClick={() => { setEditor({ draft: { ...parsed, notes: null } }); setQuick('') }}>more…</button>
            </div>
          )}
        </form>

        <div className="ml-auto flex rounded-lg border border-gray-200 p-0.5 text-sm" role="tablist" aria-label="View">
          {(['day', 'week', 'month'] as View[]).map((v) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} title={`${v} (${v[0]})`}
              className={`rounded-md px-3 py-1 capitalize ${view === v ? 'bg-sky-700 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{v}</button>
          ))}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
        {KINDS.map((k) => {
          const on = !hidden.has(k)
          const look = lookOf({ kind: k, tags: [] } as unknown as Entry)
          return (
            <button key={k} aria-pressed={on} onClick={() => setHidden((h) => { const n = new Set(h); if (on) n.add(k); else n.delete(k); return n })}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 ${on ? 'border-gray-300 text-gray-800' : 'border-gray-200 text-gray-400 line-through'}`}>
              <span aria-hidden className={`h-2 w-2 rounded-full ${on ? look.dot : 'bg-gray-300'}`} />
              {KIND_LABEL[k]} <span className="tabular-nums text-gray-400">{counts[k] ?? 0}</span>
            </button>
          )
        })}
        {flash && <span role="status" className="ml-2 rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-900">{flash}</span>}
        {error && <span role="alert" className="ml-2 rounded-full bg-red-50 px-2.5 py-0.5 text-red-800">{error} <button className="underline" onClick={() => { setError(''); void load() }}>retry</button></span>}
        <span className="ml-auto hidden text-gray-400 xl:inline">drag to make · drag to move · drop a next action on a time to block it</span>
      </div>

      {/* ── Body ────────────────────────────────────────────────────────── */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_var(--side)]" style={{ '--side': `${side}px` } as React.CSSProperties}>
        <div className="min-w-0 overflow-x-auto">
          {!data && !error && <div className="h-[60vh] animate-pulse rounded-xl border border-gray-200 bg-gray-50" />}
          {data && view !== 'month' && (
            <TimeGrid days={view === 'day' ? [cursor] : Array.from({ length: 7 }, (_, i) => addDays(mondayOf(cursor), i))}
              entries={entries} dailies={dailies} today={today} entryByKey={byKey}
              onOpen={(e, at) => setCard({ e, at })} onCreate={create} onMove={move} onDropTask={dropTask}
              onDay={(d) => { setCursor(d); setView('day') }} />
          )}
          {data && view === 'month' && (
            <MonthGrid cursor={cursor} entries={entries} dailies={dailies} today={today} entryByKey={byKey}
              onOpen={(e, at) => setCard({ e, at })} onCreate={create} onMove={move} onDropTask={dropTask}
              onDay={(d) => { setCursor(d); setView('day') }} onWeek={(d) => { setCursor(d); setView('week') }} />
          )}
        </div>

        <aside className="relative space-y-4 lg:sticky lg:top-4 lg:self-start">
          <ResizeHandle side="right" width={side} onWidth={setSide} onReset={resetSide} min={220} max={560} offset="-0.625rem" className="hidden lg:block" />
          <MiniMonth cursor={cursor} today={today} from={from} to={to} dailies={dailies} entries={data?.entries ?? []}
            onPick={(d) => setCursor(d)} />

          <section className="rounded-xl border border-gray-200 bg-white p-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Coming up</h3>
            <ul className="mt-1.5 max-h-64 space-y-1 overflow-y-auto">
              {ahead.filter((e) => e.date >= today).slice(0, 14).map((e) => (
                <li key={e.key}>
                  <button className="flex w-full min-w-0 items-baseline gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-gray-50"
                    onClick={(ev) => { setCursor(e.date); setCard({ e, at: ev.currentTarget.getBoundingClientRect() }) }}>
                    <span aria-hidden className={`h-1.5 w-1.5 shrink-0 translate-y-[-1px] rounded-full ${lookOf(e).dot}`} />
                    <span className="w-[5.5rem] shrink-0 tabular-nums text-gray-500">{e.date === today ? 'Today' : e.date === addDays(today, 1) ? 'Tomorrow' : shortDate(e.date)}</span>
                    <span className="min-w-0 flex-1 truncate text-gray-800">{e.kind === 'deadline' && '⚑ '}{e.heading}</span>
                    {e.time && <span className="shrink-0 tabular-nums text-gray-400">{e.time}</span>}
                  </button>
                </li>
              ))}
              {ahead.length === 0 && <li className="text-xs text-gray-400">Nothing in the next 30 days.</li>}
            </ul>
          </section>

          <section className="rounded-xl border border-gray-200 bg-white p-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Block time for</h3>
            <p className="mb-1.5 text-[11px] text-gray-400">Drag a next action onto an hour (or a day) to schedule it then.</p>
            <ul className="max-h-[40vh] space-y-1 overflow-y-auto">
              {nextActions.slice(0, 40).map((a) => (
                <li key={a.key} draggable onDragStart={(ev) => dragTask(ev, { domain: a.domain, id: a.id!, title: a.title })}
                  className="cursor-grab rounded-md border border-gray-100 bg-gray-50 px-2 py-1 text-xs text-gray-800 hover:border-emerald-300 active:cursor-grabbing"
                  title={[a.domainTitle, ...a.path, a.title].join(' › ')}>
                  <span className="block truncate">{a.title}</span>
                  {a.path.length > 0 && <span className="block truncate text-[10px] text-gray-400">{a.path.join(' › ')}</span>}
                </li>
              ))}
              {nextActions.length === 0 && <li className="text-xs text-gray-400">No next actions waiting.</li>}
            </ul>
          </section>
        </aside>
      </div>

      {card && (
        <EntryCard e={card.e} at={card.at} onClose={() => setCard(null)}
          onEdit={() => { setEditor({ draft: draftOf(card.e), entry: card.e }); setCard(null) }}
          onDone={() => void done(card.e)} onRemove={() => void remove(card.e)}
          onLocate={card.e.chainId && card.e.place ? () => { onLocate(card.e.chainId!); setCard(null) } : undefined} />
      )}
      {editor && (
        <EventEditor initial={editor.draft} entry={editor.entry} eventsNote={data?.eventsNote ?? 'schedule.org'}
          onClose={() => setEditor(null)} onSave={(d) => save(d, editor.entry)}
          onRemove={editor.entry ? async () => { await remove(editor.entry!) } : undefined} />
      )}
    </div>
  )
}

export { whenOf }
