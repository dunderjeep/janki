'use client'

/**
 * Plan: from the shortest horizon to the longest. The day's goals (kept in the
 * daily), what is scheduled today, the experiments running, and the horizon
 * notes: this week, this month, this year, goals.
 *
 * A day's goals are written fresh or picked from what the horizons still have
 * open, so the long lists feed the day rather than sit beside it.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { OrgInline } from '@/components/org/NotePanels'
import type { PlanDay } from '@/lib/plan'
import type { Experiment, Verdict } from '@/lib/plan/text'
import OrgNoteCard from './OrgNoteCard'
import { PrincipleList, PrincipleToday } from '@/components/principles/PrinciplePanel'

const today = () => new Date().toLocaleDateString('sv-SE')
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86_400_000)
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

async function post(url: string, body: unknown): Promise<PlanDay> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong')
  return json
}

const card = 'rounded-xl border border-gray-200 bg-white px-4 py-3'
const h2 = 'text-sm font-semibold text-gray-900'

export default function PlanTab() {
  const [date] = useState(today)
  const [plan, setPlan] = useState<PlanDay | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const res = await fetch(`/api/plan?date=${date}`)
    const body = await res.json()
    if (!res.ok) setError(body.error ?? 'Could not read the plan')
    else { setPlan(body); setError('') }
  }, [date])
  useEffect(() => { void load() }, [load])

  const run = async (url: string, body: object) => {
    try { setPlan(await post(url, { date, ...body })); setError('') } catch (e) { setError((e as Error).message) }
  }

  if (!plan) return <p className="text-sm text-gray-400">{error || 'Reading the plan…'}</p>

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-4">
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        {/* Planning with today's principle in view. */}
        <PrincipleToday date={date} />
        <Goals plan={plan} onOp={(b) => run('/api/plan/goals', b)} />
        <Scheduled plan={plan} />
        <Experiments plan={plan} date={date} onOp={(b) => run('/api/plan/experiments', b)} />
        <PrincipleList date={date} />
      </div>
      <div className="space-y-3">
        {plan.horizons.map((h, i) => (
          <OrgNoteCard key={h.path} path={h.path} title={h.title} startOpen={i === 0}
            badge={h.exists ? (h.open ? `${h.open} open` : 'nothing open') : 'not made yet'} onSaved={() => void load()} />
        ))}
      </div>
    </div>
  )
}

// ── Dagens mål ───────────────────────────────────────────────────────────────

function Goals({ plan, onOp }: { plan: PlanDay; onOp: (b: object) => Promise<void> }) {
  const [text, setText] = useState('')
  const [picking, setPicking] = useState(false)
  const [q, setQ] = useState('')
  const add = (raw: string) => { if (raw.trim()) void onOp({ op: 'add', raw }) }
  const chosen = new Set(plan.goals.map((g) => g.raw))
  const groups = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const m = new Map<string, PlanDay['candidates']>()
    for (const c of plan.candidates) {
      if (chosen.has(c.raw)) continue
      const hay = `${c.raw} ${c.under ?? ''}`.toLowerCase()
      if (words.some((w) => !hay.includes(w))) continue
      m.set(c.from, [...(m.get(c.from) ?? []), c])
    }
    return [...m]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.candidates, plan.goals, q])
  const done = plan.goals.filter((g) => g.done).length

  return (
    <section className={card}>
      <div className="flex items-baseline gap-2">
        <h2 className={h2}>Dagens mål</h2>
        {plan.goals.length > 0 && <span className="text-xs tabular-nums text-gray-500">{done}/{plan.goals.length}</span>}
        <span className="ml-auto text-[11px] text-gray-400">kept in today&apos;s daily</span>
      </div>
      <ul className="mt-1.5 space-y-1">
        {plan.goals.map((g) => (
          <li key={`${g.line}${g.raw}`} className="group flex items-start gap-2">
            <input type="checkbox" checked={g.done} className="mt-1 h-4 w-4 shrink-0 accent-sky-700" aria-label={g.raw}
              onChange={() => void onOp({ op: 'tick', raw: g.raw, line: g.line, want: g.done ? 'open' : 'done' })} />
            <span className={`min-w-0 flex-1 text-sm break-words ${g.done ? 'text-gray-400 line-through' : 'text-gray-900'}`}><OrgInline text={g.raw} /></span>
            <button className="text-xs text-gray-300 opacity-0 hover:text-red-700 group-hover:opacity-100 focus:opacity-100" aria-label="Remove"
              onClick={() => void onOp({ op: 'delete', raw: g.raw, line: g.line })}>✕</button>
          </li>
        ))}
      </ul>
      {plan.goals.length === 0 && <p className="mt-1 text-sm text-gray-500">What would make today a good day? Write it, or pick from your lists.</p>}
      <div className="mt-2 flex gap-1.5">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="A goal for today"
          onKeyDown={(e) => { if (e.key === 'Enter') { add(text); setText('') } }}
          className="min-w-0 flex-1 rounded border border-gray-200 px-2 py-1 text-sm focus:border-sky-500 focus:outline-none" />
        <button onClick={() => { add(text); setText('') }} className="rounded bg-sky-700 px-3 py-1 text-sm text-white hover:bg-sky-800">Add</button>
        <button onClick={() => setPicking((p) => !p)} aria-expanded={picking}
          className={`rounded border px-2 py-1 text-sm ${picking ? 'border-sky-600 bg-sky-50 text-sky-900' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>Pick…</button>
      </div>
      {picking && (
        <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 p-2">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter"
            className="mb-1.5 w-full rounded border border-gray-200 px-2 py-1 text-sm focus:border-sky-500 focus:outline-none" />
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {groups.map(([from, items]) => (
              <div key={from}>
                <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{from}</p>
                <ul>
                  {items.map((c, i) => (
                    <li key={`${i}${c.raw}`}>
                      <button onClick={() => add(c.raw)} className="w-full rounded px-1.5 py-0.5 text-left text-sm text-gray-800 hover:bg-white">
                        <span className="mr-1 text-sky-700">+</span>{c.raw.replace(/\[\[(?:[^\]]*)\]\[([^\]]*)\]\]|\[\[([^\]]*)\]\]/g, (_, a, b) => a || b)}
                        {c.under && <span className="ml-1.5 text-[11px] text-gray-400">{c.under.replace(/\[\[(?:[^\]]*)\]\[([^\]]*)\]\]/g, '$1')}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {groups.length === 0 && <p className="text-xs text-gray-500">Nothing open{q ? ' matches' : ''}.</p>}
          </div>
        </div>
      )}
    </section>
  )
}

// ── Planlagt ─────────────────────────────────────────────────────────────────

function Scheduled({ plan }: { plan: PlanDay }) {
  return (
    <section className={card}>
      <h2 className={h2}>Planlagt</h2>
      {plan.scheduled.length === 0
        ? <p className="mt-1 text-sm text-gray-500">Nothing scheduled for today.</p>
        : (
          <ul className="mt-1.5 space-y-1">
            {plan.scheduled.map((e, i) => (
              <li key={`${e.file}${e.pos}${i}`} className="flex gap-2 text-sm">
                <span className="w-12 shrink-0 tabular-nums text-gray-500">{e.time ?? ''}</span>
                <span className={`min-w-0 flex-1 break-words ${e.type.includes('deadline') ? 'text-amber-900' : 'text-gray-900'}`}>
                  {e.todo && <span className="mr-1 text-[11px] font-semibold text-red-700">{e.todo}</span>}
                  <OrgInline text={e.heading} from={e.file} />
                  {e.type.includes('deadline') && <span className="ml-1.5 text-[11px] text-amber-700">deadline</span>}
                </span>
                <span className="shrink-0 text-[11px] text-gray-400">{e.file.replace(/\.org$/, '')}</span>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}

// ── Experiments ──────────────────────────────────────────────────────────────

function Experiments({ plan, date, onOp }: { plan: PlanDay; date: string; onOp: (b: object) => Promise<void> }) {
  const [starting, setStarting] = useState(false)
  const [showEnded, setShowEnded] = useState(false)
  /** An experiment just kept: offered to the routine. */
  const [kept, setKept] = useState<string | null>(null)
  const toRoutine = async (title: string) => {
    await fetch('/api/routine/habits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date, edit: { op: 'add', raw: title } }) })
    window.dispatchEvent(new Event('janki:routine'))
    setKept(null)
  }
  const running = plan.experiments.filter((e) => e.running)
  const ended = plan.experiments.filter((e) => !e.running)
  return (
    <section className={card}>
      <div className="flex items-baseline gap-2">
        <h2 className={h2}>{plan.experimentsTitle}</h2>
        <span className="text-xs text-gray-500">{running.length} running</span>
        <button onClick={() => setStarting((s) => !s)} className="ml-auto rounded px-2 py-0.5 text-xs text-sky-800 hover:bg-sky-50">
          {starting ? 'Cancel' : '+ New experiment'}
        </button>
      </div>
      {starting && <NewExperiment onStart={async (b) => { await onOp({ op: 'start', ...b }); setStarting(false) }} />}
      {running.length === 0 && !starting && (
        <p className="mt-1 text-sm text-gray-500">An experiment is a goal held lightly: try something for a while, then decide whether to keep it, adjust it or drop it.</p>
      )}
      <div className="mt-2 space-y-2">
        {running.map((e) => <ExperimentCard key={e.id} e={e} date={date} onOp={onOp} onKept={() => setKept(e.title)} />)}
      </div>
      {kept && (
        <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          Kept “{kept}”. Make it part of the routine?{' '}
          <button className="underline" onClick={() => void toRoutine(kept)}>Add to Rutine</button>{' '}
          <button className="text-gray-500 hover:underline" onClick={() => setKept(null)}>no</button>
        </p>
      )}
      {ended.length > 0 && (
        <div className="mt-2">
          <button className="text-xs text-gray-500 hover:text-gray-900" onClick={() => setShowEnded((s) => !s)}>{showEnded ? '▾' : '▸'} Ended ({ended.length})</button>
          {showEnded && (
            <ul className="mt-1 space-y-1">
              {ended.map((e) => (
                <li key={e.id} className="flex items-baseline gap-2 text-sm">
                  <VerdictBadge v={e.verdict} />
                  <span className="min-w-0 flex-1 text-gray-800">{e.title}</span>
                  {e.until && <span className="text-[11px] text-gray-400">{short(e.until)}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

function VerdictBadge({ v }: { v: Verdict | null }) {
  const look = { keep: 'bg-emerald-100 text-emerald-900', adjust: 'bg-amber-100 text-amber-900', drop: 'bg-gray-100 text-gray-600' }
  return v ? <span className={`rounded px-1.5 text-[11px] ${look[v]}`}>{v}</span> : null
}

function NewExperiment({ onStart }: { onStart: (b: { title: string; hypothesis: string; nextAction: string; days: number }) => Promise<void> }) {
  const [title, setTitle] = useState('')
  const [hypothesis, setHypothesis] = useState('')
  const [nextAction, setNextAction] = useState('')
  const [days, setDays] = useState(14)
  const field = 'w-full rounded border border-gray-200 px-2 py-1 text-sm focus:border-sky-500 focus:outline-none'
  return (
    <form className="mt-2 space-y-1.5 rounded-lg border border-sky-200 bg-sky-50/40 p-2.5"
      onSubmit={(e) => { e.preventDefault(); if (title.trim()) void onStart({ title, hypothesis, nextAction, days }) }}>
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What to try (e.g. Cold shower every morning)" className={field} />
      <textarea value={hypothesis} onChange={(e) => setHypothesis(e.target.value)} rows={2} className={field}
        placeholder={`Hypothesis: if I do this for ${days} days, then …`} />
      <input value={nextAction} onChange={(e) => setNextAction(e.target.value)} className={field}
        placeholder="The next physical action (goes on your Do list)" />
      <div className="flex items-center gap-2 text-xs text-gray-600">
        <label className="flex items-center gap-1">for
          <input type="number" min={1} max={365} value={days} onChange={(e) => setDays(parseInt(e.target.value, 10) || 14)} className="w-14 rounded border border-gray-200 px-1 py-0.5" />
          days
        </label>
        <button type="submit" className="ml-auto rounded bg-sky-700 px-3 py-1 text-sm text-white hover:bg-sky-800 disabled:opacity-50" disabled={!title.trim()}>Start</button>
      </div>
    </form>
  )
}

function ExperimentCard({ e, date, onOp, onKept }: { e: Experiment; date: string; onOp: (b: object) => Promise<void>; onKept: () => void }) {
  const total = e.start && e.until ? Math.max(1, daysBetween(e.start, e.until)) : null
  const day = e.start ? daysBetween(e.start, date) + 1 : null
  const left = e.until ? daysBetween(date, e.until) : null
  const over = left !== null && left < 0
  const [note, setNote] = useState('')
  const [judging, setJudging] = useState(false)
  const [verdictNote, setVerdictNote] = useState('')
  const [again, setAgain] = useState(14)

  const judge = async (verdict: Verdict) => {
    await onOp({ op: 'judge', id: e.id, verdict, note: verdictNote, days: again })
    if (verdict === 'keep') onKept()
    setJudging(false)
    setVerdictNote('')
  }

  return (
    <div className={`rounded-lg border p-2.5 ${over ? 'border-amber-300 bg-amber-50/50' : 'border-gray-200'}`}>
      <div className="flex items-baseline gap-2">
        <p className="min-w-0 flex-1 text-sm font-medium text-gray-900 break-words">{e.title}</p>
        {e.verdict === 'adjust' && <VerdictBadge v="adjust" />}
        {total && day !== null && (
          <span className="shrink-0 text-[11px] tabular-nums text-gray-500">
            {over ? `ended ${short(e.until!)}` : `day ${Math.min(day, total)} of ${total}`}
          </span>
        )}
      </div>
      {total && day !== null && (
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-gray-100" aria-hidden>
          <div className={`h-full ${over ? 'bg-amber-400' : 'bg-sky-500'}`} style={{ width: `${Math.min(100, Math.max(0, (100 * day) / total))}%` }} />
        </div>
      )}
      {e.hypothesis && <p className="mt-1 text-xs text-gray-600">{e.hypothesis}</p>}
      {e.log.length > 0 && (
        <ul className="mt-1 space-y-0.5">
          {e.log.slice(-3).map((l, i) => <li key={i} className="text-[11px] text-gray-500 break-words">{l}</li>)}
        </ul>
      )}
      {(over || judging) ? (
        <div className="mt-2 space-y-1.5">
          <p className="text-xs font-medium text-amber-900">{over ? "Time's up. What did you find?" : 'End it now?'}</p>
          <input value={verdictNote} onChange={(ev) => setVerdictNote(ev.target.value)} placeholder="What you found (optional)"
            className="w-full rounded border border-gray-200 px-2 py-1 text-sm focus:border-sky-500 focus:outline-none" />
          <div className="flex flex-wrap items-center gap-1.5">
            <button onClick={() => void judge('keep')} className="rounded bg-emerald-600 px-2.5 py-1 text-xs text-white hover:bg-emerald-700">Keep</button>
            <button onClick={() => void judge('adjust')} className="rounded bg-amber-500 px-2.5 py-1 text-xs text-white hover:bg-amber-600">Adjust</button>
            <label className="flex items-center gap-1 text-[11px] text-gray-600">and run
              <input type="number" min={1} max={365} value={again} onChange={(ev) => setAgain(parseInt(ev.target.value, 10) || 14)} className="w-12 rounded border border-gray-200 px-1" />
              more days</label>
            <button onClick={() => void judge('drop')} className="rounded bg-gray-500 px-2.5 py-1 text-xs text-white hover:bg-gray-600">Drop</button>
            {judging && <button onClick={() => setJudging(false)} className="ml-auto text-[11px] text-gray-500 hover:underline">cancel</button>}
          </div>
        </div>
      ) : (
        <div className="mt-2 flex gap-1.5">
          <input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="How did it go today?"
            onKeyDown={(ev) => { if (ev.key === 'Enter' && note.trim()) { void onOp({ op: 'note', id: e.id, note }); setNote('') } }}
            className="min-w-0 flex-1 rounded border border-gray-200 px-2 py-1 text-xs focus:border-sky-500 focus:outline-none" />
          <button disabled={!note.trim()} onClick={() => { void onOp({ op: 'note', id: e.id, note }); setNote('') }}
            className="rounded border border-gray-200 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-40">Log</button>
          <button onClick={() => setJudging(true)} className="text-[11px] text-gray-400 hover:text-gray-700">end early</button>
        </div>
      )}
    </div>
  )
}
