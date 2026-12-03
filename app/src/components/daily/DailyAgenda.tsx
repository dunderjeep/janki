'use client'

/**
 * The calendar beside the daily: a small month to move the daily about, and
 * the tasks coming up (and any left overdue), tickable here. It reads the
 * same org agenda as Next's Calendar tab.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import MiniMonth from '@/components/calendar/MiniMonth'
import { addDays, monthGrid, shortDate, todayIso } from '@/components/calendar/dates'
import { lookOf, type Entry } from '@/components/calendar/entry'
import { OrgInline, useOpenNote } from '@/components/org/NotePanels'
import { foldMark, useFolded } from '@/components/useFolded'
import { DEFAULT_CONTEXTS, placesIn, ProcessCard, SnoozeMenu, toThinki, type Place as ListPlace } from '@/components/chains/gtd'
import type { OverallView } from '@/lib/chains/store'
import { chainOp } from '@/components/chains/NextList'

/** How far back an unfinished task still counts as overdue, and how far ahead to look. */
const BACK = 30
const AHEAD = 14
/** Next's and Dough's lists, whose tasks can wait or go to THINKi from here. */
const LISTS: Record<string, string> = { 'tasks.org': 'life', 'dough.org': 'money' }
/** Next's inbox: a snoozed item shows on its day, and is processed with the inbox's own card. */
const INBOX = 'inbox.org'

/** People's events and birthdays always show in Coming up; other events only with "events" ticked. */
const CONTACTS = 'contacts.org'

type Range = { entries: Entry[]; dailies: string[] }

function useAgenda(date: string) {
  const today = todayIso()
  const grid = monthGrid(date)
  const from = [grid[0], addDays(today, -BACK)].sort()[0]
  const to = [grid[41], addDays(today, AHEAD)].sort()[1]
  const [data, setData] = useState<Range | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/calendar?from=${from}&to=${to}`)
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? 'Could not read the calendar')
      setData(body)
      setError('')
    } catch (e) { setError((e as Error).message) }
  }, [from, to])
  useEffect(() => {
    void load()
    const again = () => { if (document.visibilityState === 'visible') void load() }
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [load])
  return { data, error, setError, load, today }
}

export default function DailyAgenda({ date, onPick }: { date: string; onPick: (day: string) => void }) {
  const { data, error, setError, load, today } = useAgenda(date)
  const [calOpen, toggleCal] = useFolded('daily:calendar')
  const [upOpen, toggleUp] = useFolded('daily:upcoming')
  const [withEvents, setWithEvents] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  /** The row being processed in place, and what it said last. */
  const [open, setOpen] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  /** Next's lists and projects, read when an inbox item is first opened, to file it. */
  const [lists, setLists] = useState<{ places: ListPlace[]; contexts: string[] } | null>(null)
  const toggle = async (e: Entry) => {
    const next = open === e.key ? null : e.key
    setOpen(next)
    if (!next || e.file !== INBOX || lists) return
    try {
      const r = await fetch('/api/chains')
      if (!r.ok) throw new Error('Could not read your lists')
      const view = (await r.json()) as OverallView
      setLists({ places: placesIn(view.outline), contexts: [...new Set([...DEFAULT_CONTEXTS, ...view.next.flatMap((a) => a.contexts)])] })
    } catch (err) { setError((err as Error).message) }
  }
  const openNote = useOpenNote()
  const dailies = useMemo(() => new Set(data?.dailies ?? []), [data])

  const { overdue, ahead } = useMemo(() => {
    const seen = new Set<string>()
    const tasks: Entry[] = []
    // Earliest first, so a repeating task shows once, when it is next due.
    for (const e of [...(data?.entries ?? [])].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99'))) {
      const task = (e.kind === 'scheduled' || e.kind === 'deadline') && !e.done
      const dated = e.kind === 'event' || e.kind === 'anniversary'
      if (!task && !(dated && (withEvents || e.file === CONTACTS))) continue
      if (e.date > addDays(today, AHEAD)) continue
      if (!task && e.date < today) continue
      const once = `${e.file}#${e.pos}#${e.kind}`
      if (seen.has(once)) continue
      seen.add(once)
      tasks.push(e)
    }
    return { overdue: tasks.filter((e) => e.date < today), ahead: tasks.filter((e) => e.date >= today) }
  }, [data, today, withEvents])

  const done = async (e: Entry) => {
    setBusy(e.key)
    try {
      const res = await fetch('/api/calendar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'done', ref: { file: e.file, pos: e.pos, title: e.heading, kind: e.kind, date: e.date } }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'Could not mark it done')
      await load()
    } catch (err) { setError((err as Error).message) } finally { setBusy(null) }
  }

  /** One of the in-place decisions on a task; reloads the list after. */
  const act = async (e: Entry, work: () => Promise<string>) => {
    setBusy(e.key)
    try {
      setSaid(await work())
      setOpen(null)
      await load()
    } catch (err) { setError((err as Error).message) } finally { setBusy(null) }
  }
  const ref = (e: Entry) => ({ file: e.file, pos: e.pos, title: e.heading, kind: e.kind, date: e.date })
  const postpone = (e: Entry, when: string) => act(e, async () => {
    // A task with a time keeps one (the picked one); a day-only task stays day-only.
    const date = when.slice(0, 10)
    const time = e.time ? (when.slice(11) || e.time) : null
    const res = await fetch('/api/calendar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'move', ref: ref(e), to: { date, time, endTime: null } }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error ?? 'Could not move it')
    return `${e.heading}: moved to ${shortDate(date)}${body.series ? ' (the whole series)' : ''}`
  })
  const waitFor = (e: Entry, who: string) => act(e, async () => {
    const list = LISTS[e.file]
    await chainOp(list, { op: 'set', id: e.chainId, field: 'WAITING_ON', value: who })
    await chainOp(list, { op: 'set', id: e.chainId, field: 'todo', value: 'WAIT' })
    return `${e.heading}: waiting for ${who}`
  })
  const think = (e: Entry) => act(e, async () => {
    const r = LISTS[e.file] && e.chainId
      ? await toThinki({ place: LISTS[e.file], taskId: e.chainId })
      : await (async () => {
          const res = await fetch('/api/thinki', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'add', title: e.heading }) })
          const body = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(body.error ?? 'Could not put it in THINKi')
          return body as { already?: boolean }
        })()
    return r.already ? `${e.heading}: already in THINKi` : `${e.heading}: in THINKi’s hopper`
  })

  const dayLabel = (d: string) => (d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : shortDate(d))

  const row = (e: Entry) => {
    // Only a TODO can be ticked done; a scheduled heading without one (a project) just shows.
    const task = (e.kind === 'scheduled' || e.kind === 'deadline') && Boolean(e.todo)
    return (
      <li key={e.key} className="group py-0.5 text-xs">
       <div className="flex min-w-0 items-baseline gap-2">
        {task
          ? <input type="checkbox" checked={false} disabled={busy === e.key} onChange={() => void done(e)} title="Mark it done"
              className="h-3.5 w-3.5 shrink-0 translate-y-[2px] accent-emerald-600" aria-label={`Done: ${e.heading}`} />
          : <span aria-hidden className={`h-1.5 w-1.5 shrink-0 translate-y-[-1px] rounded-full ${lookOf(e).dot}`} />}
        <span className="w-[5.5rem] shrink-0 tabular-nums text-gray-500">
          <button className="hover:text-sky-800 hover:underline" onClick={() => onPick(e.date)} title="Open that day's daily">{dayLabel(e.date)}</button>
        </span>
        <span className={`min-w-0 flex-1 ${e.node ? 'cursor-pointer hover:text-sky-800' : ''} text-gray-800`}
          onClick={() => e.node && openNote(`id:${e.node}`)} title={[e.place, ...e.olp, e.heading].filter(Boolean).join(' › ')}>
          {e.kind === 'deadline' && <span className="text-red-600" title="Deadline">⚑ </span>}
          {e.priority && <span className="text-gray-400">[#{e.priority}] </span>}
          {/* Whose it is, for a contact's event or reminder (a birthday already says). */}
          {/* olp starts with the note's own title; the contact is next. */}
          {e.file === CONTACTS && e.kind !== 'anniversary' && e.olp[1] && <span className="text-sky-800">{e.olp[1]} · </span>}
          <OrgInline text={e.heading} />
        </span>
        {e.time && <span className="shrink-0 tabular-nums text-gray-400">{e.time}</span>}
        {e.kind !== 'anniversary' && (
          <button onClick={() => void toggle(e)} aria-expanded={open === e.key} aria-label={`Process: ${e.heading}`}
            title="Postpone it, wait for something, or think it through"
            className={`shrink-0 px-1 leading-none hover:text-sky-800 ${open === e.key ? 'text-sky-800' : 'text-gray-400'}`}>⋯</button>
        )}
       </div>
       {open === e.key && e.file === INBOX && e.chainId && (
         lists
           ? <div className="mb-1.5 ml-5 mt-1">
               <ProcessCard compact item={{ id: e.chainId, title: e.heading, created: null, until: e.date, attachments: [], hasDetail: false }}
                 places={lists.places} knownContexts={lists.contexts} onRenamed={load}
                 onDone={(s) => { setSaid(`${e.heading}: ${s}`); setOpen(null); void load() }} />
             </div>
           : <p className="ml-5 py-1 text-xs text-gray-400">Reading your lists…</p>
       )}
       {open === e.key && e.file !== INBOX && <Process e={e} busy={busy === e.key} canWait={Boolean(LISTS[e.file] && e.chainId && e.todo)}
         onPostpone={(w) => void postpone(e, w)} onWait={(who) => void waitFor(e, who)} onThink={() => void think(e)} />}
      </li>
    )
  }

  return (
    <>
      <section className="rounded-xl border border-gray-200 bg-white">
        <header className="flex items-center gap-2 px-3 py-2">
          <button onClick={toggleCal} aria-expanded={calOpen} className="flex flex-1 items-center gap-1.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-900">
            <span aria-hidden className="w-3 text-gray-400">{foldMark(calOpen)}</span>Calendar
          </button>
          <Link href="/next?tab=calendar" className="text-[11px] text-sky-800 hover:underline">open →</Link>
        </header>
        {calOpen && (
          <div className="border-t border-gray-100 px-3 pb-3 pt-2">
            <MiniMonth bare cursor={date} today={today} from={date} to={date} dailies={dailies} entries={data?.entries ?? []} onPick={onPick} />
          </div>
        )}
      </section>

      <section className="rounded-xl border border-gray-200 bg-white">
        <header className="flex items-center gap-2 px-3 py-2">
          <button onClick={toggleUp} aria-expanded={upOpen} className="flex flex-1 items-center gap-1.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-900">
            <span aria-hidden className="w-3 text-gray-400">{foldMark(upOpen)}</span>Coming up
            {data && <span className="font-normal normal-case tracking-normal text-gray-400">{overdue.length + ahead.length}</span>}
          </button>
          {upOpen && (
            <label className="flex items-center gap-1 text-[11px] text-gray-500">
              <input type="checkbox" checked={withEvents} onChange={(e) => setWithEvents(e.target.checked)} className="h-3 w-3" /> events
            </label>
          )}
        </header>
        {upOpen && (
          <div className="border-t border-gray-100 px-3 pb-2 pt-1.5">
            {error && <p className="mb-1 text-xs text-red-700">{error}</p>}
            {said && <p className="mb-1 text-xs text-green-800" role="status">{said}</p>}
            {!data && !error && <p className="py-1 text-xs text-gray-400">Reading…</p>}
            {overdue.length > 0 && (
              <>
                <h4 className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-700">Overdue</h4>
                <ul className="mb-1.5">{overdue.map(row)}</ul>
              </>
            )}
            <ul className="max-h-72 overflow-y-auto">{ahead.map(row)}</ul>
            {data && overdue.length + ahead.length === 0 && (
              <p className="py-1 text-xs text-gray-400">Nothing scheduled in the next {AHEAD} days.</p>
            )}
          </div>
        )}
      </section>
    </>
  )
}

/** A Coming up task processed where it is: a new day, waiting for something, or into THINKi. */
function Process({ e, busy, canWait, onPostpone, onWait, onThink }: {
  e: Entry; busy: boolean; canWait: boolean
  onPostpone: (when: string) => void; onWait: (who: string) => void; onThink: () => void
}) {
  const [who, setWho] = useState('')
  const small = 'rounded-lg border border-gray-200 bg-white px-2 py-0.5 text-xs text-gray-700 hover:border-sky-500 disabled:opacity-50'
  return (
    <div className="mb-1.5 ml-5 mt-1 space-y-1.5 rounded-lg border border-gray-100 bg-gray-50 p-2">
      <div>
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-500">Postpone {e.kind === 'deadline' ? 'the deadline ' : ''}to</p>
        <SnoozeMenu busy={busy} onSnooze={onPostpone} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {canWait && (
          <form className="flex gap-1" onSubmit={(ev) => { ev.preventDefault(); if (who.trim()) onWait(who.trim()) }}>
            <input className="w-40 rounded-lg border border-gray-200 px-2 py-0.5 text-xs" placeholder="Waiting for… (a letter from the bank)"
              value={who} onChange={(ev) => setWho(ev.target.value)} />
            <button className={small} disabled={busy || !who.trim()}>⏳ Wait</button>
          </form>
        )}
        <button className={small} disabled={busy} onClick={onThink} title="Into THINKi's hopper to think it through. The task keeps its date.">🪜 Think it through</button>
      </div>
    </div>
  )
}
