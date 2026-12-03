'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { projectHref } from '@/components/chains/gtd'
import { api, chainOp, message } from '@/components/chains/NextList'
import { addDays, type ClosePlan, type NeedsMove } from '@/lib/dough/rhythm'

const btn = 'rounded-md px-3 py-1.5 text-sm font-medium'

/** A dialog over the page. Escape or the backdrop closes it. */
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 px-4 py-10" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-xl rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <button className="text-gray-400 hover:text-gray-700" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>
  )
}

/**
 * The badge's fronts one at a time: the step, then Done (a move), Skip to
 * tomorrow (tees it up for tomorrow) or Park the project.
 */
export function Round({ needs, today, onClose, onChanged }: {
  needs: NeedsMove[]
  today: string
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  // Frozen when the round starts: reloads must not reshuffle the walk.
  const [list] = useState(needs)
  const [at, setAt] = useState(0)
  const [log, setLog] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const item = list[at]

  const act = async (what: string, body: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await chainOp('money', body)
      setLog((l) => [...l, what])
      setAt((i) => i + 1)
      await onChanged()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="Today's round" onClose={onClose}>
      {item ? (
        <>
          <p className="text-xs text-gray-500">{at + 1} of {list.length}</p>
          <p className="mt-1 text-base">
            <Link href={projectHref(item.frontId)} className="font-semibold text-gray-900 hover:text-sky-800 hover:underline">{item.title}</Link>
            <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">{item.reason}</span>
          </p>
          <p className="mt-3 rounded-lg bg-gray-50 px-3 py-3 text-sm text-gray-900 break-words">
            {item.step ? item.step.title : 'No open step. Open the project and write the next one, or park it.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {item.step && (
              <>
                <button disabled={busy} className={`${btn} bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-50`}
                  onClick={() => act(`Done: ${item.step!.title}`, { op: 'set', id: item.step!.id, field: 'todo', value: 'DONE' })}>
                  Done
                </button>
                <button disabled={busy} className={`${btn} border border-gray-300 text-gray-800 hover:bg-gray-50 disabled:opacity-50`}
                  onClick={() => act(`Tomorrow: ${item.step!.title}`, { op: 'set', id: item.step!.id, field: 'snooze', value: addDays(today, 1) })}>
                  Skip to tomorrow
                </button>
              </>
            )}
            {!item.step && (
              <Link href={projectHref(item.frontId)} className={`${btn} border border-gray-300 text-gray-800 hover:bg-gray-50`}>Open the project</Link>
            )}
            <button disabled={busy} className={`${btn} text-gray-600 hover:text-gray-900 disabled:opacity-50`}
              onClick={() => act(`Parked: ${item.title}`, { op: 'set', id: item.frontId, field: 'parked', value: 't' })}>
              Park the project
            </button>
            <button disabled={busy} className="ml-auto text-xs text-gray-500 hover:text-gray-800" onClick={() => setAt((i) => i + 1)}>
              Leave it for now
            </button>
          </div>
        </>
      ) : (
        <p className="text-sm text-gray-800">{list.length ? 'That is the round.' : 'Nothing needs a move today.'}</p>
      )}
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      {log.length > 0 && (
        <ul className="mt-4 space-y-0.5 border-t border-gray-100 pt-3 text-xs text-gray-600">
          {log.map((l, i) => <li key={i} className="break-words">✓ {l}</li>)}
        </ul>
      )}
      {!item && <button className={`${btn} mt-4 bg-sky-700 text-white hover:bg-sky-800`} onClick={onClose}>Close</button>}
    </Dialog>
  )
}

/**
 * Close today: what got done, then tomorrow's step for each active front,
 * ticked by default. Untick a front or swap its step, then confirm.
 */
export function CloseToday({ onClose, onClosed }: { onClose: () => void; onClosed: (text: string) => Promise<void> }) {
  const [plan, setPlan] = useState<ClosePlan | null>(null)
  const [picks, setPicks] = useState<Record<string, string | null>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<ClosePlan>('/api/dough/close').then((p) => {
      setPlan(p)
      setPicks(Object.fromEntries(p.fronts.map((f) => [f.id, f.proposal])))
    }).catch((err) => setError(message(err)))
  }, [])

  const chosen = plan ? plan.fronts.filter((f) => picks[f.id]) : []
  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await api<{ teed: unknown[]; tomorrow: string }>('/api/dough/close', 'POST', {
        picks: chosen.map((f) => ({ frontId: f.id, stepId: picks[f.id] })),
      })
      await onClosed(`Day closed. ${res.teed.length} step${res.teed.length === 1 ? '' : 's'} teed up for tomorrow.`)
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title="Close today" onClose={onClose}>
      {!plan && !error && <p className="text-sm text-gray-500">Loading…</p>}
      {plan && (
        <>
          <h3 className="text-sm font-medium text-gray-700">Done today</h3>
          {plan.done.length === 0 ? (
            <p className="mt-1 text-sm text-gray-500">Nothing ticked off in Dough today.</p>
          ) : (
            <ul className="mt-1 space-y-0.5 text-sm text-gray-800">
              {plan.done.map((d, i) => <li key={i} className="break-words">✓ {d.title} <span className="text-xs text-gray-500">· {d.front}</span></li>)}
            </ul>
          )}

          <h3 className="mt-5 text-sm font-medium text-gray-700">Tee up for tomorrow ({plan.tomorrow})</h3>
          <ul className="mt-2 space-y-2">
            {plan.fronts.map((f) => {
              const on = Boolean(picks[f.id])
              return (
                <li key={f.id} className="rounded-lg border border-gray-200 px-3 py-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={on} disabled={!f.proposal}
                      onChange={(e) => setPicks((p) => ({ ...p, [f.id]: e.target.checked ? (f.proposal ?? null) : null }))} />
                    <span className="font-medium text-gray-900 break-words">{f.title}</span>
                    {f.reason && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">{f.reason}</span>}
                  </label>
                  {f.options.length === 0 ? (
                    <p className="ml-6 mt-1 text-xs text-gray-500">No open step to tee up. Write one on the project page.</p>
                  ) : (
                    <select aria-label={`Step for ${f.title}`} disabled={!on}
                      className="ml-6 mt-1 w-[calc(100%-1.5rem)] rounded-md border border-gray-200 bg-white px-2 py-1 text-sm disabled:opacity-50"
                      value={picks[f.id] ?? f.proposal ?? ''} onChange={(e) => setPicks((p) => ({ ...p, [f.id]: e.target.value }))}>
                      {f.options.map((o) => (
                        <option key={o.id} value={o.id}>{[...o.path, o.title].join(' › ')}</option>
                      ))}
                    </select>
                  )}
                  {!on && f.reason && <p className="ml-6 mt-1 text-xs text-amber-800">Not teed up, so it stays on the badge.</p>}
                  {f.later && <p className="ml-6 mt-1 text-xs text-gray-500">Already dated: {f.later.title} ({f.later.day})</p>}
                </li>
              )
            })}
          </ul>
          <div className="mt-4 flex items-center gap-3">
            <button disabled={busy} className={`${btn} bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-50`} onClick={confirm}>
              Tee up {chosen.length} for tomorrow
            </button>
            <button className="text-sm text-gray-500 hover:text-gray-800" onClick={onClose}>Cancel</button>
          </div>
        </>
      )}
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
    </Dialog>
  )
}
