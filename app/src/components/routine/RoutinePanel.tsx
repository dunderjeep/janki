'use client'

/**
 * The day's routine: tick a habit, count a pomodoro, see the last two weeks
 * beside each one, and change the routine itself (Edit). Links in a habit's
 * name open beside the page, like any org link in janki.
 *
 * Ticks are written into the day's daily, under its Rutine heading, so the
 * daily stays the record. The habits are in routine.org.
 */
import { foldMark, useFolded } from '@/components/useFolded'
import { useCallback, useEffect, useRef, useState } from 'react'
import { OrgInline } from '@/components/org/NotePanels'
import type { HabitDay, ListKey, RoutineDay } from '@/lib/routine'
import type { HabitEdit } from '@/lib/routine/text'

/** Fired after something outside the panel changed the routine (a finished pomodoro). */
export const ROUTINE_EVENT = 'janki:routine'

const MARK: Record<string, string> = {
  done: 'bg-emerald-500 border-emerald-500',
  part: 'bg-emerald-200 border-emerald-300',
  missed: 'bg-white border-gray-300',
  off: 'bg-transparent border-dashed border-gray-200',
}
const MARK_SAY: Record<string, string> = { done: 'done', part: 'partly done', missed: 'not done', off: 'not on' }

/** Weekday names in the reader's language, Sunday first like Date.getDay(). */
const dayNames = () => Array.from({ length: 7 }, (_, i) => new Date(2026, 10, 15 + i).toLocaleDateString(undefined, { weekday: 'short' }))

async function call(url: string, body?: unknown): Promise<RoutineDay> {
  const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong')
  return json
}

export default function RoutinePanel({ date, refreshKey, onChanged, compact = false, list = 'routine' }: {
  date: string
  /** Which daily checklist: the routine, or the areas to consider. */
  list?: ListKey
  /** Changes when the day's daily was saved elsewhere on the page: read again. */
  refreshKey?: string | null
  /** After a tick: the daily changed. */
  onChanged?: () => void
  /** Folded to its header until opened. */
  compact?: boolean
}) {
  const [day, setDay] = useState<RoutineDay | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [open, toggleOpen] = useFolded(`routine:${list}${compact ? ':compact' : ''}`, !compact)
  const [showOff, setShowOff] = useState(false)
  const busy = useRef(0)

  const load = useCallback(async () => {
    try { setDay(await call(`/api/routine?date=${date}&list=${list}`)); setError('') } catch (e) { setError((e as Error).message) }
  }, [date, list])

  useEffect(() => { void load() }, [load, refreshKey])
  useEffect(() => {
    const again = () => { if (!busy.current) void load() }
    window.addEventListener(ROUTINE_EVENT, again)
    window.addEventListener('focus', again)
    return () => { window.removeEventListener(ROUTINE_EVENT, again); window.removeEventListener('focus', again) }
  }, [load])

  const send = async (url: string, body: unknown, optimistic?: (d: RoutineDay) => RoutineDay) => {
    if (day && optimistic) setDay(optimistic(day))
    busy.current++
    try {
      setDay(await call(url, { date, list, ...body as object }))
      setError('')
      onChanged?.()
    } catch (e) {
      setError((e as Error).message)
      void load()
    } finally {
      busy.current--
    }
  }

  const tick = (h: HabitDay, done: number) => send('/api/routine/tick', { key: h.key, done }, (d) => ({
    ...d, habits: d.habits.map((x) => (x.key === h.key ? { ...x, done } : x)),
  }))
  const edit = (e: HabitEdit) => send('/api/routine/habits', { edit: e })

  const on = day?.habits.filter((h) => h.on) ?? []
  const off = day?.habits.filter((h) => !h.on) ?? []
  const pct = day && day.total ? Math.round((100 * day.done) / day.total) : 0

  return (
    <section className="rounded-xl border border-gray-200 bg-white">
      <header className="flex items-center gap-3 px-4 py-2.5">
        <button onClick={toggleOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open}>
          <span aria-hidden className="w-3 text-xs text-gray-400">{foldMark(open)}</span>
          <span className="text-sm font-semibold text-gray-900">{day?.title ?? (list === 'routine' ? 'Rutine' : 'Vurder daglig')}</span>
          {day && <span className="text-xs tabular-nums text-gray-500">{day.done}/{day.total}</span>}
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100" aria-hidden>
            <span className="block h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
          </span>
        </button>
        {open && (
          <button onClick={() => setEditing((e) => !e)}
            className={`rounded px-2 py-0.5 text-xs ${editing ? 'bg-sky-700 text-white' : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'}`}>
            {editing ? 'Done' : 'Edit'}
          </button>
        )}
      </header>

      {open && (
        <div className="border-t border-gray-100 px-4 py-2">
          {error && <p className="mb-2 text-xs text-red-700">{error}</p>}
          {!day && !error && <p className="py-2 text-xs text-gray-400">Reading…</p>}
          {day && !editing && (
            <>
              <ul className="divide-y divide-gray-50">
                {on.map((h) => <HabitRow key={h.key} h={h} onTick={(n) => tick(h, n)} />)}
              </ul>
              {on.length === 0 && <p className="py-2 text-sm text-gray-500">Nothing here today. Edit to add one.</p>}
              {off.length > 0 && (
                <div className="mt-1">
                  <button className="text-xs text-gray-400 hover:text-gray-700" onClick={() => setShowOff((s) => !s)}>
                    {showOff ? '▾' : '▸'} Not today ({off.length})
                  </button>
                  {showOff && (
                    <ul className="opacity-60">
                      {off.map((h) => <HabitRow key={h.key} h={h} onTick={(n) => tick(h, n)} />)}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
          {day && editing && <HabitEditor habits={day.habits} onEdit={edit} pomodoros={list === 'routine'} />}
        </div>
      )}
    </section>
  )
}

function HabitRow({ h, onTick }: { h: HabitDay; onTick: (done: number) => void }) {
  const full = h.done >= h.count
  return (
    <li className="flex items-center gap-2.5 py-1.5">
      {h.count === 1 ? (
        <input type="checkbox" checked={full} onChange={() => onTick(full ? 0 : 1)}
          className="h-4 w-4 shrink-0 accent-emerald-600" aria-label={`${full ? 'Not done' : 'Done'}: ${h.raw}`} />
      ) : (
        <span className="flex shrink-0 items-center gap-0.5" role="group" aria-label={`${h.done} of ${h.count}`}>
          {Array.from({ length: h.count }, (_, i) => (
            <button key={i} onClick={() => onTick(h.done === i + 1 ? i : i + 1)} title={`${i + 1} of ${h.count}`}
              className={`h-3.5 w-3.5 rounded-full border ${i < h.done ? 'border-emerald-600 bg-emerald-500' : 'border-gray-300 bg-white hover:border-emerald-500'}`} />
          ))}
        </span>
      )}
      <span className={`min-w-0 flex-1 text-sm break-words ${full ? 'text-gray-400 line-through decoration-gray-300' : 'text-gray-900'}`}>
        <OrgInline text={h.raw} />
        {h.pomodoro && <span className="ml-1.5 text-xs no-underline" title="Finished pomodoros count here">🍅</span>}
        {h.remind && <span className="ml-1.5 text-[11px] text-gray-400 no-underline" title={`A notification at ${h.remind} if not done`}>🔔 {h.remind}</span>}
      </span>
      {h.streak >= 2 && <span className="shrink-0 text-[11px] tabular-nums text-emerald-700" title={`${h.streak} days in a row`}>{h.streak}d</span>}
      <span className="hidden shrink-0 gap-px sm:flex" aria-hidden>
        {h.recent.map((r) => (
          <span key={r.date} title={`${r.date}: ${MARK_SAY[r.mark]}`} className={`h-2.5 w-2 rounded-[2px] border ${MARK[r.mark]}`} />
        ))}
      </span>
    </li>
  )
}

function HabitEditor({ habits, onEdit, pomodoros }: { habits: HabitDay[]; onEdit: (e: HabitEdit) => void; pomodoros: boolean }) {
  const names = dayNames()
  const [adding, setAdding] = useState('')
  const add = () => { if (adding.trim()) { onEdit({ op: 'add', raw: adding }); setAdding('') } }
  return (
    <div className="space-y-2 py-1">
      <p className="text-[11px] text-gray-500">
        Org links work in a name: <code className="text-[10px]">[[id:…][stå opp]] kl. 5</code>. Changes are saved as you make them.
      </p>
      {habits.map((h, i) => (
        <div key={h.key} className="rounded-lg border border-gray-200 p-2">
          <div className="flex items-center gap-1.5">
            <input defaultValue={h.raw} aria-label="Name"
              className="min-w-0 flex-1 rounded border border-gray-200 px-2 py-1 text-sm focus:border-sky-500 focus:outline-none"
              onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== h.raw) onEdit({ op: 'update', key: h.key, raw: e.target.value }) }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
            <button disabled={i === 0} onClick={() => onEdit({ op: 'move', key: h.key, by: -1 })} className="px-1 text-gray-400 hover:text-gray-900 disabled:opacity-30" aria-label="Move up">↑</button>
            <button disabled={i === habits.length - 1} onClick={() => onEdit({ op: 'move', key: h.key, by: 1 })} className="px-1 text-gray-400 hover:text-gray-900 disabled:opacity-30" aria-label="Move down">↓</button>
            <button onClick={() => window.confirm(`Take "${h.raw}" out of this list? Its history stays in the dailies.`) && onEdit({ op: 'delete', key: h.key })}
              className="px-1 text-gray-400 hover:text-red-700" aria-label="Remove">✕</button>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
            <label className="flex items-center gap-1">
              times a day
              <input type="number" min={1} max={20} defaultValue={h.count} className="w-12 rounded border border-gray-200 px-1 py-0.5"
                onBlur={(e) => { const n = parseInt(e.target.value, 10); if (n && n !== h.count) onEdit({ op: 'update', key: h.key, count: n }) }} />
            </label>
            <span className="flex items-center gap-0.5" role="group" aria-label="Days">
              {names.map((n, d) => {
                const isOn = !h.days || h.days.includes(d)
                return (
                  <button key={d} title={n}
                    onClick={() => {
                      const cur = h.days ?? [0, 1, 2, 3, 4, 5, 6]
                      const next = isOn ? cur.filter((x) => x !== d) : [...cur, d]
                      if (next.length) onEdit({ op: 'update', key: h.key, days: next })
                    }}
                    className={`w-7 rounded py-0.5 text-[11px] ${isOn ? 'bg-sky-100 text-sky-900' : 'text-gray-400 hover:bg-gray-100'}`}>
                    {n.slice(0, 2)}
                  </button>
                )
              })}
            </span>
            <label className="flex items-center gap-1" title="A push notification at this time if it is not ticked (Settings → Notifications)">
              🔔 remind at
              <input type="time" defaultValue={h.remind ?? ''} className="rounded border border-gray-200 px-1 py-0.5"
                onBlur={(e) => { const v = e.target.value || null; if (v !== h.remind) onEdit({ op: 'update', key: h.key, remind: v }) }} />
            </label>
            {pomodoros && <label className="flex items-center gap-1" title="A finished pomodoro focus session counts towards this habit">
              <input type="checkbox" checked={h.pomodoro} onChange={(e) => onEdit({ op: 'update', key: h.key, pomodoro: e.target.checked })} />
              🍅 counts pomodoros
            </label>}
          </div>
        </div>
      ))}
      <div className="flex gap-1.5">
        <input value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="Add one" className="min-w-0 flex-1 rounded border border-gray-200 px-2 py-1 text-sm focus:border-sky-500 focus:outline-none" />
        <button onClick={add} className="rounded bg-sky-700 px-3 py-1 text-sm text-white hover:bg-sky-800">Add</button>
      </div>
    </div>
  )
}
