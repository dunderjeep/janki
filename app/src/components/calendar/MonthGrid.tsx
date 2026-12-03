'use client'

/**
 * The month view: six weeks, Monday first, with week numbers. Drag a chip to
 * another day to move it (its time stays); double-click a day for a new event;
 * drop a next action on a day to schedule it.
 */
import { useMemo } from 'react'
import { TASK_DRAG, type DraggedTask } from '@/components/chains/gtd'
import { allDay, Chip, ENTRY_DRAG, onDay, type Entry } from './entry'
import { monthGrid, weekNumber } from './dates'
import { DailyLink } from './TimeGrid'

const MOST = 4

export default function MonthGrid({ cursor, entries, dailies, today, onOpen, onCreate, onMove, onDropTask, onDay: openDay, onWeek, entryByKey }: {
  cursor: string
  entries: Entry[]
  dailies: Set<string>
  today: string
  onOpen: (e: Entry, at: DOMRect) => void
  onCreate: (s: { date: string; time: string | null; endTime: string | null }) => void
  onMove: (e: Entry, to: { date: string; time: string | null; endTime: string | null }) => void
  onDropTask: (t: DraggedTask, date: string, time: string | null) => void
  onDay: (date: string) => void
  onWeek: (date: string) => void
  entryByKey: (key: string) => Entry | undefined
}) {
  const days = useMemo(() => monthGrid(cursor), [cursor])
  const month = cursor.slice(0, 7)
  const byDay = useMemo(() => new Map(days.map((d) => [d,
    entries.filter((e) => onDay(e, d)).sort((a, b) =>
      Number(!allDay(a)) - Number(!allDay(b)) || (a.time ?? '').localeCompare(b.time ?? '') || a.heading.localeCompare(b.heading)),
  ])), [days, entries])

  const drop = (ev: React.DragEvent, d: string) => {
    const key = ev.dataTransfer.getData(ENTRY_DRAG)
    if (key) {
      ev.preventDefault()
      const e = entryByKey(key)
      // A range keeps its length; dragging its later days moves it as if from the start.
      if (e && e.date !== d) onMove(e, { date: d, time: e.time, endTime: e.endTime })
      return
    }
    try {
      const t = JSON.parse(ev.dataTransfer.getData(TASK_DRAG)) as DraggedTask
      if (t?.id) { ev.preventDefault(); onDropTask(t, d, null) }
    } catch { /* not ours */ }
  }

  return (
    <div className="flex min-w-[640px] flex-col rounded-xl border border-gray-200 bg-white">
      <div className="grid grid-cols-[2rem_repeat(7,minmax(0,1fr))] border-b border-gray-200 text-center text-[11px] uppercase tracking-wide text-gray-500">
        <div />
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-1.5">{d}</div>)}
      </div>
      <div className="grid h-[calc(100vh-19.5rem)] min-h-[540px] grid-cols-[2rem_repeat(7,minmax(0,1fr))] grid-rows-6">
        {days.map((d, i) => {
          const list = byDay.get(d) ?? []
          const inMonth = d.slice(0, 7) === month
          const isToday = d === today
          const weekend = i % 7 >= 5
          return [
            i % 7 === 0 && (
              <button key={`w${d}`} onClick={() => onWeek(d)} title="Open this week"
                className="border-b border-gray-100 pt-1.5 text-[10px] tabular-nums text-gray-400 hover:text-gray-700">
                {weekNumber(d)}
              </button>
            ),
            <div key={d}
              onDragOver={(ev) => { if ([...ev.dataTransfer.types].some((t) => t === ENTRY_DRAG || t === TASK_DRAG)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move' } }}
              onDrop={(ev) => drop(ev, d)}
              onDoubleClick={(ev) => { if (ev.target === ev.currentTarget || (ev.target as HTMLElement).dataset.empty) onCreate({ date: d, time: null, endTime: null }) }}
              className={`group flex min-h-0 flex-col overflow-hidden border-b border-l border-gray-100 p-1 ${weekend ? 'bg-gray-50/70' : ''} ${inMonth ? '' : 'bg-gray-50 opacity-60'}`}>
              <div className="mb-0.5 flex items-center gap-1">
                <button onClick={() => openDay(d)} title="Open this day"
                  className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs tabular-nums ${isToday ? 'bg-sky-600 font-semibold text-white' : 'text-gray-700 hover:bg-gray-100'}`}>
                  {Number(d.slice(8))}{d.slice(8) === '01' && <span className="ml-1 font-normal">{new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { month: 'short' })}</span>}
                </button>
                <span className="ml-auto opacity-0 transition-opacity group-hover:opacity-100"><DailyLink date={d} has={dailies.has(d)} /></span>
                {dailies.has(d) && <span aria-hidden className="h-1 w-1 rounded-full bg-sky-600 group-hover:hidden" title="Has a daily" />}
              </div>
              <div className="min-h-0 flex-1 space-y-px" data-empty="1">
                {list.slice(0, MOST).map((e) => <Chip key={e.key} e={e} day={d} onOpen={onOpen} compact />)}
                {list.length > MOST && (
                  <button onClick={() => openDay(d)} className="px-1.5 text-[11px] text-gray-500 hover:text-gray-900">+{list.length - MOST} more</button>
                )}
              </div>
            </div>,
          ]
        })}
      </div>
    </div>
  )
}
