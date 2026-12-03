'use client'

import { useEffect, useState } from 'react'
import { addMonths, longDate, monthGrid, monthTitle } from './dates'

/** A small month to jump about: the days on screen shaded, dots for busy days and dailies. */
export default function MiniMonth({ cursor, today, from, to, dailies, entries, onPick, bare = false }: {
  cursor: string; today: string; from: string; to: string; dailies: Set<string>; entries: { date: string }[]; onPick: (d: string) => void
  /** Without its own card, inside another one. */
  bare?: boolean
}) {
  const [shown, setShown] = useState(cursor)
  useEffect(() => setShown(cursor), [cursor])
  const days = monthGrid(shown)
  const busy = new Set(entries.map((e) => e.date))
  return (
    <section className={bare ? '' : 'rounded-xl border border-gray-200 bg-white p-3'}>
      <div className="mb-1 flex items-center justify-between">
        <button onClick={() => setShown(addMonths(shown, -1))} className="px-1.5 text-gray-500 hover:text-gray-900" aria-label="Previous month">‹</button>
        <span className="text-sm font-medium text-gray-800">{monthTitle(shown)}</span>
        <button onClick={() => setShown(addMonths(shown, 1))} className="px-1.5 text-gray-500 hover:text-gray-900" aria-label="Next month">›</button>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] text-gray-400">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}
      </div>
      <div className="grid grid-cols-7 text-center text-xs">
        {days.map((d) => {
          const inMonth = d.slice(0, 7) === shown.slice(0, 7)
          const onScreen = d >= from && d <= to
          return (
            <button key={d} onClick={() => onPick(d)} title={`${longDate(d)}${dailies.has(d) ? ' · has a daily' : ''}`}
              className={`relative mx-auto my-px flex h-7 w-7 items-center justify-center rounded-full tabular-nums ${
                d === today ? 'bg-sky-600 font-semibold text-white' : onScreen ? 'bg-sky-50 text-sky-900 ring-1 ring-sky-300' : inMonth ? 'text-gray-700 hover:bg-gray-100' : 'text-gray-300 hover:bg-gray-50'}`}>
              {Number(d.slice(8))}
              {busy.has(d) && d !== today && <span aria-hidden className="absolute bottom-0.5 h-1 w-1 rounded-full bg-gray-400" />}
              {dailies.has(d) && d !== today && <span aria-hidden className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-violet-400" />}
            </button>
          )
        })}
      </div>
    </section>
  )
}
