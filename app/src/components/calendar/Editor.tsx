'use client'

/** The editor for a new or existing entry, and the card a click on an entry opens. */
import { useEffect, useRef, useState } from 'react'
import { useOpenNote } from '@/components/org/NotePanels'
import { lookOf, titleOf, type Entry } from './entry'
import { PlaceLink } from '@/components/PlaceLink'
import { checkRemind, parseRemind, remindLabel } from '@/lib/remind'
import { REPEATS, addDays, hmOf, minutesOf, repeatLabel, shortDate } from './dates'

export type Draft = {
  title: string
  date: string
  endDate: string | null
  time: string | null
  endTime: string | null
  repeat: string | null
  location: string | null
  /** :REMIND: — "1h 15m", "08:30"; left out keeps what the entry has. */
  remind?: string | null
  notes: string | null
  tags: string[]
}

export const draftOf = (e: Entry): Draft => ({
  title: e.heading, date: e.date, endDate: e.endDate, time: e.time, endTime: e.endTime, repeat: e.repeat,
  location: e.location, remind: e.remind, notes: e.notesEditable ? e.notes : null, tags: e.tags.filter((t) => t !== 'ATTACH'),
})

const field = 'w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm focus:border-sky-500 focus:outline-none'
const label = 'mb-1 block text-xs font-medium text-gray-600'

export function EventEditor({ initial, entry, eventsNote, onSave, onRemove, onClose }: {
  initial: Draft
  /** Set when editing an entry that exists. */
  entry?: Entry
  eventsNote: string
  onSave: (d: Draft) => Promise<void>
  onRemove?: () => Promise<void>
  onClose: () => void
}) {
  const [d, setD] = useState<Draft>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  const task = entry && entry.kind !== 'event'
  const allDayOn = !d.time
  const multi = !!d.endDate && d.endDate > d.date
  const notesOk = !entry || (entry.kind === 'event' && entry.notesEditable && entry.file === eventsNote)

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const titleRef = useRef<HTMLInputElement>(null)
  const save = async () => {
    // Save stays clickable: a greyed-out button reads as broken in some themes, so say what is missing instead.
    if (!d.title.trim()) { setError('Give it a name in "What" first.'); titleRef.current?.focus(); return }
    setBusy(true); setError('')
    try { await onSave(d) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div role="dialog" aria-label={entry ? 'Edit' : 'New event'} className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 pt-[8vh]" onClick={onClose}>
      <form className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); void save() }}>
        <p className="mb-1 text-xs uppercase tracking-wide text-gray-500">
          {entry ? (task ? `${entry.kind === 'scheduled' ? 'Scheduled' : 'Deadline'} · ${entry.file}` : `Event · ${entry.file}`) : `New event · ${eventsNote}`}
        </p>
        <input ref={titleRef} autoFocus value={d.title} onChange={(e) => set('title', e.target.value)} placeholder="What"
          className="mb-3 w-full border-0 border-b border-gray-200 px-0 pb-1 text-lg font-semibold text-gray-900 focus:border-sky-500 focus:outline-none focus:ring-0" />

        <div className="space-y-3">
          {!task && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={allDayOn} onChange={(e) => {
                if (e.target.checked) setD((x) => ({ ...x, time: null, endTime: null }))
                else setD((x) => ({ ...x, endDate: null, time: '09:00', endTime: '10:00' }))
              }} />
              All day
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className={label}>{multi ? 'From' : 'Day'}</span>
              <input type="date" required value={d.date} className={field} onChange={(e) => {
                const v = e.target.value
                if (!v) return
                // Moving the start of a range keeps its length.
                setD((x) => ({ ...x, date: v, endDate: x.endDate ? addDays(v, Math.round((Date.parse(x.endDate) - Date.parse(x.date)) / 86_400_000)) : null }))
              }} />
            </div>
            {allDayOn && !task ? (
              <div>
                <span className={label}>Until (for several days)</span>
                <input type="date" value={d.endDate ?? ''} min={d.date} className={field}
                  onChange={(e) => setD((x) => ({ ...x, endDate: e.target.value && e.target.value > x.date ? e.target.value : null, repeat: null }))} />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className={label}>From</span>
                  <input type="time" value={d.time ?? ''} className={field} onChange={(e) => {
                    const v = e.target.value || null
                    setD((x) => {
                      // Keep the length when the start moves.
                      const len = x.time && x.endTime ? minutesOf(x.endTime) - minutesOf(x.time) : 60
                      return { ...x, time: v, endTime: v && !task ? hmOf(minutesOf(v) + len) : x.endTime }
                    })
                  }} />
                </div>
                <div>
                  <span className={label}>To</span>
                  <input type="time" value={d.endTime ?? ''} className={field} disabled={!d.time} onChange={(e) => set('endTime', e.target.value || null)} />
                </div>
              </div>
            )}
          </div>
          {!multi && (
            <div>
              <span className={label}>Repeats</span>
              <select value={d.repeat ?? ''} onChange={(e) => set('repeat', e.target.value || null)} className={field}>
                {REPEATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                {d.repeat && !REPEATS.some(([v]) => v === d.repeat) && <option value={d.repeat}>{repeatLabel(d.repeat)}</option>}
              </select>
            </div>
          )}
          <div>
            <span className={label}>Where</span>
            <input value={d.location ?? ''} onChange={(e) => set('location', e.target.value || null)} placeholder="A place, an address, a link" className={field} />
            {d.location && <p className="mt-1 text-xs"><PlaceLink place={d.location} /></p>}
          </div>
          <RemindField value={d.remind ?? ''} timed={!!d.time} canLeave={!!d.time && !!d.location && !/^https?:\/\//i.test(d.location)} onChange={(v) => set('remind', v || null)} />
          <div>
            <span className={label}>Tags (their colour follows the first)</span>
            <input value={d.tags.join(' ')} onChange={(e) => set('tags', e.target.value.split(/[\s,]+/).map((t) => t.replace(/^#/, '')).filter(Boolean))}
              placeholder="work family health" className={field} />
          </div>
          {notesOk ? (
            <div>
              <span className={label}>Notes</span>
              <textarea rows={3} value={d.notes ?? ''} onChange={(e) => set('notes', e.target.value || null)} className={field} placeholder="Agenda, address, anything" />
            </div>
          ) : entry?.notes ? (
            <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500">Its text is kept in {entry.file}; open the note to change it.</p>
          ) : null}
        </div>

        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div className="mt-5 flex items-center gap-2">
          {onRemove && (
            <button type="button" disabled={busy} className="text-sm text-gray-500 hover:text-red-700 disabled:opacity-50"
              onClick={async () => { setBusy(true); try { await onRemove() } catch (e) { setError((e as Error).message) } finally { setBusy(false) } }}>
              {task ? 'Take off the calendar' : 'Delete'}
            </button>
          )}
          <button type="button" onClick={onClose} className="ml-auto rounded-lg px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">Cancel</button>
          <button disabled={busy} className="rounded-lg bg-sky-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50">
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  )
}

/** When an entry is, in words. */
export function whenOf(e: Entry): string {
  if (e.endDate) return `${shortDate(e.date)} – ${shortDate(e.endDate)}`
  const t = e.time ? `${e.time}${e.endTime ? `–${e.endTime}` : ''}` : 'All day'
  return `${shortDate(e.date)} · ${t}`
}

/** The card a click on an entry opens, beside it. */
export function EntryCard({ e, at, onClose, onEdit, onDone, onRemove, onLocate }: {
  e: Entry
  at: DOMRect
  onClose: () => void
  onEdit: () => void
  onDone: () => void
  onRemove: () => void
  onLocate?: () => void
}) {
  const openNote = useOpenNote()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: at.right + 8, top: at.top })
  useEffect(() => {
    const w = 320, h = ref.current?.offsetHeight ?? 220
    const left = at.right + 8 + w > window.innerWidth ? Math.max(8, at.left - w - 8) : at.right + 8
    setPos({ left, top: Math.max(8, Math.min(at.top, window.innerHeight - h - 8)) })
  }, [at])
  useEffect(() => {
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose() }
    const out = (ev: MouseEvent) => { if (ref.current && !ref.current.contains(ev.target as Node)) onClose() }
    window.addEventListener('keydown', k)
    setTimeout(() => window.addEventListener('mousedown', out), 0)
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('mousedown', out) }
  }, [onClose])
  const look = lookOf(e)
  const a = 'rounded-md px-2 py-1 text-xs text-gray-600 hover:bg-gray-100 hover:text-gray-900'
  return (
    <div ref={ref} role="dialog" aria-label={e.heading} style={{ left: pos.left, top: pos.top, width: 320 }}
      className="fixed z-50 rounded-xl border border-gray-200 bg-white p-3 shadow-xl">
      <div className="flex items-start gap-2">
        <span aria-hidden className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-sm ${look.dot}`} />
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold text-gray-900">{titleOf(e)}</p>
          <p className="text-xs text-gray-600">{whenOf(e)}{e.repeat && e.kind !== 'anniversary' ? ` · ${repeatLabel(e.repeat)}` : ''}</p>
          {e.kind === 'deadline' && <p className="text-xs font-medium text-red-700">Deadline</p>}
          {e.location && <p className="mt-1 break-words text-xs text-gray-700">📍 <PlaceLink place={e.location} /></p>}
          {e.location && e.time && <TransitLine place={e.location} date={e.date} time={e.time} />}
          {e.remind && parseRemind(e.remind).length > 0 && <p className="mt-0.5 text-xs text-gray-600">🔔 {parseRemind(e.remind).map(remindLabel).join(', ')}</p>}
        </div>
        <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-700">✕</button>
      </div>
      {e.notes && <p className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-gray-50 px-2 py-1.5 text-xs text-gray-700">{e.notes}</p>}
      <p className="mt-2 truncate text-[11px] text-gray-400" title={[e.file, ...e.olp].join(' › ')}>
        {[e.file.replace(/\.org$/, ''), ...e.olp.slice(1)].join(' › ')}
        {e.tags.length > 0 && <> · {e.tags.map((t) => `#${t}`).join(' ')}</>}
      </p>
      <div className="mt-2 flex flex-wrap gap-1 border-t border-gray-100 pt-2">
        {e.kind !== 'anniversary' && <button className={a} onClick={onEdit}>Edit</button>}
        {e.todo && e.kind !== 'anniversary' && !e.done && <button className={a} onClick={onDone}>✓ Done</button>}
        {e.node && <button className={a} onClick={() => { openNote(`id:${e.node}`); onClose() }}>Open note</button>}
        {onLocate && <button className={a} onClick={onLocate}>Show in Next</button>}
        {e.kind !== 'anniversary' && (
          <button className={`${a} hover:text-red-700`} onClick={onRemove}>{e.kind === 'event' ? 'Delete' : 'Unschedule'}</button>
        )}
      </div>
    </div>
  )
}

/** Quick picks for a reminder; anything else can be typed. */
const REMIND_PICKS = ['15m', '30m', '1h', '2h', '1d']

/**
 * When to get a notification on your phone: amounts before it starts, or a
 * time on its day ("08:30" to start getting ready). Kept as :REMIND: in org.
 */
function RemindField({ value, timed, canLeave, onChange }: { value: string; timed: boolean; canLeave: boolean; onChange: (v: string) => void }) {
  const tokens = value.split(/[\s,]+/).filter(Boolean)
  const toggle = (t: string) => onChange((tokens.includes(t) ? tokens.filter((x) => x !== t) : [...tokens, t]).join(' '))
  const { bad } = checkRemind(value)
  return (
    <div>
      <span className={label}>Remind me</span>
      <div className="mb-1 flex flex-wrap gap-1">
        {REMIND_PICKS.map((t) => (
          <button key={t} type="button" onClick={() => toggle(t)}
            className={`rounded-full border px-2 py-0.5 text-xs ${tokens.includes(t) ? 'border-sky-600 bg-sky-50 text-sky-800' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
            {t} before
          </button>
        ))}
        {canLeave && (
          <button type="button" onClick={() => toggle('leave')} title="By transit from home (Settings → Travel), 10 min before you need to go"
            className={`rounded-full border px-2 py-0.5 text-xs ${tokens.includes('leave') ? 'border-sky-600 bg-sky-50 text-sky-800' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
            🚆 when to leave
          </button>
        )}
      </div>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="1h 15m, 08:30 to start getting ready, leave" className={field} />
      {bad
        ? <p className="mt-1 text-xs text-red-700">Can&apos;t read &ldquo;{bad}&rdquo;: use 15m, 1h, 1d, 1w, a time like 08:30, or leave.</p>
        : tokens.length > 0 && <p className="mt-1 text-xs text-gray-500">A notification on your phone {parseRemind(value).map(remindLabel).join(', ')}{timed ? '' : ' (an all-day entry counts from 09:00)'}.</p>}
    </div>
  )
}

type TripAnswer = {
  home: { label: string } | null
  to: { label: string } | null
  trip: { leave: string; minutes: number; summary: string } | null
}

/** How to get there by transit from home, from Entur, for an entry with a time and a place still to come. */
function TransitLine({ place, date, time }: { place: string; date: string; time: string }) {
  const [answer, setAnswer] = useState<TripAnswer | 'error' | null>(null)
  const link = /^https?:\/\//i.test(place)
  const past = Date.parse(`${date}T${time}`) < Date.now()
  useEffect(() => {
    if (link || past) return
    let live = true
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    fetch(`/api/transit?${new URLSearchParams({ place, date, time, tz })}`)
      .then((r) => (r.ok ? r.json() : 'error'))
      .then((j) => { if (live) setAnswer(j) }, () => { if (live) setAnswer('error') })
    return () => { live = false }
  }, [place, date, time, link, past])
  if (link || past) return null
  const line = 'mt-0.5 text-xs text-gray-600'
  if (answer === null) return <p className={`${line} text-gray-400`}>🚆 Looking up the trip…</p>
  if (answer === 'error') return <p className={line}>🚆 Entur did not answer.</p>
  if (!answer.home) return <p className={line}>🚆 <a href="/settings/travel" className="text-sky-700 underline">Set your home</a> for transit times.</p>
  if (!answer.to) return <p className={line}>🚆 Entur can&apos;t find this place.</p>
  if (!answer.trip) return <p className={line}>🚆 No trip gets there in time.</p>
  const leave = new Date(answer.trip.leave).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  return (
    <p className={line} title={`From ${answer.home.label} to ${answer.to.label}, there 5 min early`}>
      🚆 Leave <span className="font-medium text-gray-800">{leave}</span> · {answer.trip.minutes} min · {answer.trip.summary}
    </p>
  )
}
