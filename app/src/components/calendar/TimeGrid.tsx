'use client'

/**
 * The day and week views: an all-day strip, then the hours.
 *
 * Drag on empty hours to make an event for that span (a click makes an hour).
 * Drag an entry to move it, across days too; drag its bottom edge to change
 * when it ends. Drop a next action from the side (or from Do) on an hour to
 * schedule it then: time-blocking, written as the task's SCHEDULED.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TASK_DRAG, type DraggedTask } from '@/components/chains/gtd'
import { allDay, Chip, ENTRY_DRAG, lookOf, movable, onDay, spanOf, titleOf, type Entry } from './entry'
import { hmOf, minutesOf, weekdayShort } from './dates'

const HOUR = 48
const SNAP = 15
const snap = (m: number) => Math.round(m / SNAP) * SNAP
const clampDay = (m: number) => Math.max(0, Math.min(24 * 60, m))

type Placed = { e: Entry; start: number; end: number; col: number; cols: number }

/** Side by side where they overlap, as calendars do. */
function layout(list: Entry[]): Placed[] {
  const items = list.map((e) => { const [start, end] = spanOf(e); return { e, start, end, col: 0, cols: 1 } })
    .sort((a, b) => a.start - b.start || b.end - a.end)
  const out: Placed[] = []
  let cluster: Placed[] = []
  let ends: number[] = []
  let clusterEnd = -1
  const close = () => { cluster.forEach((p) => { p.cols = ends.length }); out.push(...cluster); cluster = []; ends = [] }
  for (const it of items) {
    if (it.start >= clusterEnd) { close(); clusterEnd = -1 }
    let col = ends.findIndex((end) => end <= it.start)
    if (col < 0) { col = ends.length; ends.push(it.end) } else ends[col] = it.end
    it.col = col
    cluster.push(it)
    clusterEnd = Math.max(clusterEnd, it.end)
  }
  close()
  return out
}

type Drag =
  | { kind: 'create'; day: number; from: number; to: number }
  | { kind: 'move'; e: Entry; day: number; start: number; dur: number; grab: number; x: number; y: number; moved: boolean; rect: DOMRect }
  | { kind: 'resize'; e: Entry; day: number; start: number; end: number }

export default function TimeGrid({ days, entries, dailies, today, onOpen, onCreate, onMove, onDropTask, onDay: openDay, entryByKey }: {
  days: string[]
  entries: Entry[]
  dailies: Set<string>
  today: string
  onOpen: (e: Entry, at: DOMRect) => void
  onCreate: (s: { date: string; time: string | null; endTime: string | null }) => void
  onMove: (e: Entry, to: { date: string; time: string | null; endTime: string | null }) => void
  onDropTask: (t: DraggedTask, date: string, time: string | null) => void
  onDay: (date: string) => void
  entryByKey: (key: string) => Entry | undefined
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const cols = useRef<HTMLDivElement>(null)
  const [drag, setDragState] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const setDrag = (d: Drag | null) => { dragRef.current = d; setDragState(d) }
  const [now, setNow] = useState<number | null>(null)

  useEffect(() => {
    const tick = () => { const d = new Date(); setNow(d.getHours() * 60 + d.getMinutes()) }
    tick()
    const t = setInterval(tick, 60_000)
    return () => clearInterval(t)
  }, [])
  // Open at the working day, or at the first thing on it if that is earlier.
  const firstTimed = useMemo(() => Math.min(7 * 60, ...entries.filter((e) => !allDay(e) && days.includes(e.date)).map((e) => minutesOf(e.time!))), [entries, days])
  const scrolled = useRef('')
  useEffect(() => {
    const k = days.join()
    if (scroller.current && scrolled.current !== k) {
      scroller.current.scrollTop = Math.max(0, (firstTimed / 60) * HOUR - 12)
      scrolled.current = k
    }
  }, [days, firstTimed])

  /** The day column and minute under a point. */
  const at = useCallback((x: number, y: number) => {
    const r = cols.current!.getBoundingClientRect()
    const day = Math.max(0, Math.min(days.length - 1, Math.floor(((x - r.left) / r.width) * days.length)))
    return { day, min: clampDay(((y - r.top) / HOUR) * 60) }
  }, [days.length])

  useEffect(() => {
    if (!drag) return
    const move = (ev: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      const p = at(ev.clientX, ev.clientY)
      if (d.kind === 'create') setDrag({ ...d, to: Math.max(d.from + SNAP, snap(p.min)) })
      else if (d.kind === 'resize') setDrag({ ...d, end: Math.max(d.start + SNAP, snap(p.min)) })
      else {
        const moved = d.moved || Math.abs(ev.clientX - d.x) + Math.abs(ev.clientY - d.y) > 5
        setDrag({ ...d, moved, day: p.day, start: Math.max(0, Math.min(24 * 60 - d.dur, snap(p.min - d.grab))) })
      }
    }
    const up = () => {
      const d = dragRef.current
      setDrag(null)
      if (!d) return
      if (d.kind === 'create') {
        const to = d.to - d.from <= SNAP ? d.from + 60 : d.to
        onCreate({ date: days[d.day], time: hmOf(d.from), endTime: hmOf(Math.min(to, 24 * 60 - 1)) })
      } else if (d.kind === 'resize') {
        onMove(d.e, { date: d.e.date, time: d.e.time, endTime: hmOf(Math.min(d.end, 24 * 60 - 1)) })
      } else if (!d.moved) {
        onOpen(d.e, d.rect)
      } else {
        const had = !!d.e.endTime
        onMove(d.e, { date: days[d.day], time: hmOf(d.start), endTime: had ? hmOf(Math.min(d.start + d.dur, 24 * 60 - 1)) : null })
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [drag !== null, at, days, onCreate, onMove, onOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  const byDay = useMemo(() => days.map((d) => ({
    d,
    strip: entries.filter((e) => onDay(e, d) && allDay(e)),
    timed: layout(entries.filter((e) => e.date === d && !allDay(e))),
  })), [days, entries])

  const dropOn = (ev: React.DragEvent, date: string, time: string | null) => {
    const key = ev.dataTransfer.getData(ENTRY_DRAG)
    if (key) {
      ev.preventDefault()
      const e = entryByKey(key)
      if (e) onMove(e, { date, time: time ?? e.time, endTime: time ? (e.endTime && e.time ? hmOf(minutesOf(time) + minutesOf(e.endTime) - minutesOf(e.time)) : null) : e.endTime })
      return
    }
    try {
      const t = JSON.parse(ev.dataTransfer.getData(TASK_DRAG)) as DraggedTask
      if (t?.id) { ev.preventDefault(); onDropTask(t, date, time) }
    } catch { /* not ours */ }
  }
  const accepts = (ev: React.DragEvent) => {
    if ([...ev.dataTransfer.types].some((t) => t === ENTRY_DRAG || t === TASK_DRAG)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move' }
  }

  const template = { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` }
  const wide = days.length > 1

  return (
    <div className={`flex flex-col rounded-xl border border-gray-200 bg-white ${wide ? 'min-w-[720px]' : ''}`}>
      {/* Day headings */}
      <div className="grid border-b border-gray-200" style={template}>
        <div />
        {days.map((d) => {
          const isToday = d === today
          return (
            <div key={d} className={`flex items-center justify-center gap-1.5 border-l border-gray-100 py-2 ${isWeekend(d) ? 'bg-gray-50' : ''}`}>
              <button onClick={() => openDay(d)} className="flex items-baseline gap-1.5 rounded px-1 hover:bg-gray-100" title="Open this day">
                <span className={`text-xs uppercase tracking-wide ${isToday ? 'text-sky-700' : 'text-gray-500'}`}>{weekdayShort(d)}</span>
                <span className={`flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-sm tabular-nums ${isToday ? 'bg-sky-600 font-semibold text-white' : 'text-gray-900'}`}>{Number(d.slice(8))}</span>
              </button>
              <DailyLink date={d} has={dailies.has(d)} />
            </div>
          )
        })}
      </div>

      {/* All day */}
      <div className="grid border-b border-gray-200" style={template}>
        <div className="py-1 pr-2 text-right text-[10px] uppercase tracking-wide text-gray-400">all day</div>
        {byDay.map(({ d, strip }) => (
          <div key={d} onDragOver={accepts} onDrop={(ev) => dropOn(ev, d, null)}
            onDoubleClick={() => onCreate({ date: d, time: null, endTime: null })}
            title="Double-click for an all-day event"
            className={`max-h-28 min-h-[2rem] space-y-0.5 overflow-y-auto border-l border-gray-100 p-1 ${isWeekend(d) ? 'bg-gray-50' : ''}`}>
            {strip.map((e) => <Chip key={e.key} e={e} day={d} onOpen={onOpen} compact={wide} />)}
          </div>
        ))}
      </div>

      {/* Hours */}
      <div ref={scroller} className="relative h-[calc(100vh-17rem)] min-h-[420px] overflow-y-auto">
        <div className="grid" style={template}>
          <div className="relative" style={{ height: 24 * HOUR }}>
            {Array.from({ length: 23 }, (_, h) => (
              <span key={h} className="absolute right-2 -translate-y-1/2 text-[10px] tabular-nums text-gray-400" style={{ top: (h + 1) * HOUR }}>
                {String(h + 1).padStart(2, '0')}:00
              </span>
            ))}
          </div>
          <div ref={cols} className="relative grid" style={{ gridColumn: `2 / span ${days.length}`, gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`, height: 24 * HOUR }}>
            {/* Hour lines */}
            <div aria-hidden className="pointer-events-none absolute inset-0"
              style={{ backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${HOUR - 1}px, rgb(var(--c-gray-100, 243 244 246)) ${HOUR - 1}px ${HOUR}px)` }} />
            {byDay.map(({ d, timed }, i) => (
              <div key={d}
                className={`relative border-l border-gray-100 ${isWeekend(d) ? 'bg-gray-50/60' : ''} cursor-cell touch-none`}
                onDragOver={accepts}
                onDrop={(ev) => dropOn(ev, d, hmOf(snap(at(ev.clientX, ev.clientY).min)))}
                onPointerDown={(ev) => {
                  if (ev.button !== 0 || ev.target !== ev.currentTarget) return
                  ev.preventDefault()
                  const m = snap(at(ev.clientX, ev.clientY).min - SNAP / 2)
                  setDrag({ kind: 'create', day: i, from: m, to: m + SNAP })
                }}>
                {timed.map((p) => {
                  const hidden = drag?.kind === 'move' && drag.moved && drag.e.key === p.e.key
                  const end = drag?.kind === 'resize' && drag.e.key === p.e.key ? drag.end : p.end
                  return <Block key={p.e.key} p={{ ...p, end }} faded={hidden}
                    onGrab={(ev, rect) => {
                      if (!movable(p.e)) { onOpen(p.e, rect); return }
                      const pt = at(ev.clientX, ev.clientY)
                      setDrag({ kind: 'move', e: p.e, day: i, start: p.start, dur: p.end - p.start, grab: pt.min - p.start, x: ev.clientX, y: ev.clientY, moved: false, rect })
                    }}
                    onResize={() => setDrag({ kind: 'resize', e: p.e, day: i, start: p.start, end: p.end })} />
                })}
                {drag?.kind === 'move' && drag.moved && drag.day === i && (
                  <Block p={{ e: drag.e, start: drag.start, end: drag.start + drag.dur, col: 0, cols: 1 }} ghost />
                )}
                {drag?.kind === 'create' && drag.day === i && (
                  <div className="pointer-events-none absolute inset-x-1 rounded-md border-2 border-dashed border-sky-500 bg-sky-100/60 px-1.5 text-[11px] text-sky-900"
                    style={{ top: (drag.from / 60) * HOUR, height: ((drag.to - drag.from) / 60) * HOUR }}>
                    {hmOf(drag.from)}–{hmOf(drag.to)}
                  </div>
                )}
                {d === today && now !== null && (
                  <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10" style={{ top: (now / 60) * HOUR }}>
                    <div className="h-0.5 bg-red-500" />
                    <div className="-ml-1 -mt-1.5 h-2.5 w-2.5 rounded-full bg-red-500" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

const isWeekend = (d: string) => { const w = new Date(`${d}T12:00:00`).getDay(); return w === 0 || w === 6 }

function Block({ p, faded, ghost, onGrab, onResize }: {
  p: Placed
  faded?: boolean
  ghost?: boolean
  onGrab?: (ev: React.PointerEvent, rect: DOMRect) => void
  onResize?: () => void
}) {
  const { e } = p
  const look = lookOf(e)
  const height = Math.max(((p.end - p.start) / 60) * HOUR - 2, 18)
  const short = height < 34
  return (
    <div
      role="button"
      tabIndex={ghost ? -1 : 0}
      onPointerDown={(ev) => { if (ev.button !== 0 || !onGrab) return; ev.stopPropagation(); ev.preventDefault(); onGrab(ev, ev.currentTarget.getBoundingClientRect()) }}
      onKeyDown={(ev) => { if (ev.key === 'Enter' && onGrab) onGrab(ev as unknown as React.PointerEvent, ev.currentTarget.getBoundingClientRect()) }}
      title={`${e.time}${e.endTime ? `–${e.endTime}` : ''} ${titleOf(e)}`}
      className={`absolute overflow-hidden rounded-md border-l-4 px-1.5 py-0.5 text-[11px] leading-tight shadow-sm ${look.block} ${
        ghost ? 'pointer-events-none z-20 opacity-80 ring-2 ring-sky-500' : 'cursor-grab active:cursor-grabbing'
      } ${faded ? 'opacity-30' : ''} ${e.kind === 'deadline' ? 'border-dashed' : ''}`}
      style={{
        top: (p.start / 60) * HOUR + 1,
        height,
        left: `calc(${(p.col / p.cols) * 100}% + 2px)`,
        width: `calc(${100 / p.cols}% - 4px)`,
      }}
    >
      <div className={`${short ? 'flex gap-1' : ''} min-w-0`}>
        <span className="shrink-0 tabular-nums opacity-70">{hmOf(p.start)}{!short && e.endTime ? `–${hmOf(p.end)}` : ''}</span>
        <span className={`block truncate font-medium ${short ? '' : 'mt-0.5'}`}>
          {e.kind === 'deadline' && '⚑ '}{e.todo && e.kind !== 'event' ? <span className="opacity-60">{e.todo} </span> : null}{e.heading}
          {e.repeat && <span className="opacity-60"> ↻</span>}
        </span>
        {!short && e.location && <span className="block truncate opacity-70">@ {e.location}</span>}
      </div>
      {onResize && e.kind !== 'deadline' && (
        <div aria-hidden onPointerDown={(ev) => { if (ev.button !== 0) return; ev.stopPropagation(); ev.preventDefault(); onResize() }}
          className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize" />
      )}
    </div>
  )
}

/** The day's daily: a filled page when there is one, a faint one to make it. */
export function DailyLink({ date, has }: { date: string; has: boolean }) {
  return (
    <a href={`/daily?date=${date}`} title={has ? 'Open the daily' : 'No daily yet: open it to make one'}
      onClick={(ev) => ev.stopPropagation()}
      className={`inline-flex h-5 w-5 items-center justify-center rounded hover:bg-gray-100 ${has ? 'text-sky-700' : 'text-gray-300'}`}>
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill={has ? 'currentColor' : 'none'} fillOpacity={has ? 0.15 : 0} stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round">
        <path d="M6 3h9l3 3v15H6z" /><path d="M9 10h6M9 14h6M9 18h4" fill="none" />
      </svg>
    </a>
  )
}
