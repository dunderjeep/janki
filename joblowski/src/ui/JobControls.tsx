'use client'

import { useState } from 'react'

const inDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE')
}

/** What a job waits on, the day it ends, and the time on that day if it is an appointment. */
export type Wait = { on: string; until: string; time: string | null }

/**
 * Park, snooze (park until a day), wait on something, or dismiss a tracked job
 * without opening it. Waiting keeps its status, such as Interview; parking does not.
 */
export default function JobControls({ onPark, onWait, onDismiss }: {
  onPark: (until: string | null) => void
  onWait?: (wait: Wait) => void
  onDismiss?: () => void
}) {
  const [open, setOpen] = useState<null | 'snooze' | 'wait'>(null)
  const [on, setOn] = useState('the interview')
  const [until, setUntil] = useState(inDays(1))
  const [time, setTime] = useState('')
  const toggle = (which: 'snooze' | 'wait') => setOpen((o) => (o === which ? null : which))
  return (
    <>
      {onWait && <button className="text-gray-500 hover:text-gray-900" title="Keep its status, with no to-do until a day: the interview, their answer" onClick={() => toggle('wait')}>Waiting on…</button>}
      <button className="text-gray-500 hover:text-gray-900" title="Keep it, with no to-do, until you unpark it" onClick={() => onPark(null)}>Park</button>
      <button className="text-gray-500 hover:text-gray-900" title="Park it until a day, when it comes back by itself" onClick={() => toggle('snooze')}>Snooze</button>
      {open === 'snooze' && (
        <span className="flex flex-wrap items-center gap-2">
          <button className="text-sky-800 hover:underline" onClick={() => onPark(inDays(1))}>Tomorrow</button>
          <button className="text-sky-800 hover:underline" onClick={() => onPark(inDays(7))}>1 week</button>
          <button className="text-sky-800 hover:underline" onClick={() => onPark(inDays(14))}>2 weeks</button>
          <button className="text-sky-800 hover:underline" onClick={() => onPark(inDays(30))}>1 month</button>
          <input type="date" className="rounded border border-gray-200 px-1 py-0.5 text-xs text-gray-700" min={inDays(1)} aria-label="Snooze until" onChange={(e) => e.target.value && onPark(e.target.value)} />
        </span>
      )}
      {open === 'wait' && onWait && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (on.trim() && until) onWait({ on: on.trim(), until, time: time || null }) }}>
          <input className="w-36 rounded border border-gray-200 px-1 py-0.5 text-xs text-gray-700" value={on} onChange={(e) => setOn(e.target.value)} aria-label="Waiting on" />
          <input type="date" className="rounded border border-gray-200 px-1 py-0.5 text-xs text-gray-700" min={inDays(0)} value={until} onChange={(e) => setUntil(e.target.value)} aria-label="Until" />
          <input type="time" className="rounded border border-gray-200 px-1 py-0.5 text-xs text-gray-700" value={time} onChange={(e) => setTime(e.target.value)} aria-label="At (puts it in the calendar)" title="With a time, it goes in your calendar" />
          <button className="text-sky-800 hover:underline" disabled={!on.trim() || !until}>Wait</button>
        </form>
      )}
      {onDismiss && <button className="text-gray-500 hover:text-red-700" title="Marked withdrawn in the tracker" onClick={onDismiss}>Dismiss</button>}
    </>
  )
}
