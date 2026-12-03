'use client'

/** What the calendar shows, and how each kind of thing looks. */
import type { CalEntry } from 'notes/server'
import { minutesOf } from './dates'

export type Entry = CalEntry & { place: string | null }
export type Kind = Entry['kind']

export const ENTRY_DRAG = 'application/x-janki-cal-entry'

export const KIND_LABEL: Record<Kind, string> = {
  event: 'Events', scheduled: 'Tasks', deadline: 'Deadlines', anniversary: 'Anniversaries',
}

type Look = { block: string; dot: string; chip: string }

/** Written out in full so Tailwind builds them; themes recolour them through the palette. */
const TAGGED: Look[] = [
  { block: 'border-sky-500 bg-sky-50 text-sky-950', dot: 'bg-sky-500', chip: 'bg-sky-100 text-sky-900' },
  { block: 'border-violet-500 bg-violet-50 text-violet-950', dot: 'bg-violet-500', chip: 'bg-violet-100 text-violet-900' },
  { block: 'border-teal-500 bg-teal-50 text-teal-950', dot: 'bg-teal-500', chip: 'bg-teal-100 text-teal-900' },
  { block: 'border-rose-500 bg-rose-50 text-rose-950', dot: 'bg-rose-500', chip: 'bg-rose-100 text-rose-900' },
  { block: 'border-indigo-500 bg-indigo-50 text-indigo-950', dot: 'bg-indigo-500', chip: 'bg-indigo-100 text-indigo-900' },
  { block: 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-950', dot: 'bg-fuchsia-500', chip: 'bg-fuchsia-100 text-fuchsia-900' },
  { block: 'border-cyan-500 bg-cyan-50 text-cyan-950', dot: 'bg-cyan-500', chip: 'bg-cyan-100 text-cyan-900' },
]
const TASK: Look = { block: 'border-emerald-500 bg-emerald-50 text-emerald-950', dot: 'bg-emerald-500', chip: 'bg-emerald-100 text-emerald-900' }
const DEADLINE: Look = { block: 'border-red-500 bg-red-50 text-red-950', dot: 'bg-red-500', chip: 'bg-red-100 text-red-900' }
const ANNIVERSARY: Look = { block: 'border-amber-500 bg-amber-50 text-amber-950', dot: 'bg-amber-500', chip: 'bg-amber-100 text-amber-900' }

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

export function lookOf(e: Entry): Look {
  if (e.kind === 'scheduled') return TASK
  if (e.kind === 'deadline') return DEADLINE
  if (e.kind === 'anniversary') return ANNIVERSARY
  const tag = e.tags.find((t) => !['ATTACH', 'parked'].includes(t))
  return tag ? TAGGED[hash(tag) % TAGGED.length] : TAGGED[0]
}

/** Can it be dragged to another time? Anniversaries are diary lines. */
export const movable = (e: Entry) => e.kind !== 'anniversary'

/** Minutes it covers in a day's time grid. */
export function spanOf(e: Entry): [number, number] {
  const start = minutesOf(e.time!)
  const end = e.endTime ? minutesOf(e.endTime) : start + (e.kind === 'event' ? 60 : 30)
  return [start, Math.max(end, start + 15)]
}

/** On this day: its own day, or any day inside a range. */
export const onDay = (e: Entry, d: string) => (e.endDate ? e.date <= d && d <= e.endDate : e.date === d)
/** Goes in the all-day strip rather than the hours. */
export const allDay = (e: Entry) => !e.time || !!e.endDate || e.kind === 'anniversary'

export const titleOf = (e: Entry) => `${e.todo ? `${e.todo} ` : ''}${e.heading}`

/** A chip, for month cells and the all-day strip. */
export function Chip({ e, day, onOpen, compact }: { e: Entry; day: string; onOpen: (e: Entry, at: DOMRect) => void; compact?: boolean }) {
  const look = lookOf(e)
  const cont = e.endDate && day > e.date
  return (
    <button
      type="button"
      draggable={movable(e)}
      onDragStart={(ev) => { ev.dataTransfer.setData(ENTRY_DRAG, e.key); ev.dataTransfer.setData('text/plain', e.heading); ev.dataTransfer.effectAllowed = 'move' }}
      onClick={(ev) => { ev.stopPropagation(); onOpen(e, ev.currentTarget.getBoundingClientRect()) }}
      title={`${e.time ?? ''} ${titleOf(e)}`.trim()}
      className={`flex w-full min-w-0 items-center gap-1 rounded px-1.5 text-left leading-5 ${compact ? 'text-[11px]' : 'text-xs'} ${
        allDay(e) ? look.chip : 'hover:bg-gray-100 text-gray-800'
      } ${e.kind === 'deadline' ? 'font-medium' : ''}`}
    >
      {!allDay(e) && <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${look.dot}`} />}
      {e.time && !e.endDate && <span className="shrink-0 tabular-nums text-gray-500">{e.time}</span>}
      {cont && <span aria-hidden>→</span>}
      {e.kind === 'deadline' && <span aria-hidden>⚑</span>}
      {e.kind === 'anniversary' && <span aria-hidden>✦</span>}
      <span className={`truncate ${e.todo && e.kind !== 'event' ? '' : ''}`}>{e.heading}</span>
      {e.repeat && e.kind !== 'anniversary' && <span aria-hidden className="shrink-0 opacity-60">↻</span>}
    </button>
  )
}
