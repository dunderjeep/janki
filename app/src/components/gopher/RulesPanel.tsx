'use client'
/**
 * Gopher's rules: pre-approved decisions. Each starts in shadow, says what it
 * would decide, and is scored against what you decide. Auto mode is earned.
 */
import { useCallback, useEffect, useState } from 'react'
import type { Decision, GopherCase } from '@/lib/gopher/store'
import type { Rule, RuleMatch } from '@/lib/gopher/rules'

type State = { rules: Rule[]; paused: boolean; earnAt: number; capPerDay: number; reasons: string[]; cases: GopherCase[] }
export type RuleDraft = { name: string; action: Decision; note: string; quietDays: number; match: RuleMatch }

const ACTION: Record<Decision, string> = { fix: 'Fix it (task in Next)', accept: 'Accept risk', false_positive: 'False positive' }
const sectionTitle = 'mb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500'
const input = 'rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900'

const EMPTY: RuleDraft = { name: '', action: 'false_positive', note: '', quietDays: 30, match: { maxSeverity: 'low' } }

async function call<T>(body: object): Promise<T> {
  const res = await fetch('/api/gopher', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `The server answered ${res.status}`)
  return data as T
}

function describe(m: RuleMatch): string {
  const parts = [
    m.source ? `from ${m.source}` : 'from any source',
    m.refPrefix ? `ref starts “${m.refPrefix}”` : '',
    m.reasons?.length ? `because ${m.reasons.join(' or ')}` : '',
    `up to ${m.maxSeverity}`,
    m.aiVerdict ? `Claude says ${m.aiVerdict}${m.aiMinConfidence ? ` (${m.aiMinConfidence}+ confidence)` : ''}` : '',
  ]
  return parts.filter(Boolean).join(' · ')
}

export default function RulesPanel({ draft, onDraftUsed, onCases }: {
  draft: RuleDraft | null
  onDraftUsed: () => void
  onCases: (cases: GopherCase[]) => void
}) {
  const [state, setState] = useState<State | null>(null)
  const [form, setForm] = useState<{ id: number | null; rule: RuleDraft } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const take = useCallback((s: State) => { setState(s); onCases(s.cases) }, [onCases])
  const run = async (body: object) => {
    setBusy(true); setError(null)
    try { take(await call<State>(body)); return true } catch (e) { setError((e as Error).message); return false } finally { setBusy(false) }
  }

  useEffect(() => { call<State>({ op: 'rules' }).then(take).catch((e) => setError(e.message)) }, [take])
  useEffect(() => {
    if (draft) { setForm({ id: null, rule: draft }); onDraftUsed() }
  }, [draft, onDraftUsed])

  if (!state) return <p className="text-sm text-gray-500">{error ?? 'Loading rules…'}</p>

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-700">
        <p className="min-w-0 flex-1">
          A rule is a decision made in advance. It starts in <b>shadow</b>: it only says what it would decide, and your decisions are scored
          against it. After {state.earnAt} agreements and no disagreement it may go <b>auto</b>. Auto rules never touch critical cases, decide at
          most {state.capPerDay} a day each, and drop back to shadow when you reopen a case one decided. Editing a rule resets its score.
        </p>
        <button type="button" disabled={busy} onClick={() => run({ op: 'pause', paused: !state.paused })}
          className={`shrink-0 rounded-lg px-3 py-1.5 text-sm ${state.paused ? 'bg-amber-600 text-white hover:bg-amber-700' : 'border border-gray-300 bg-white text-gray-800 hover:border-gray-500'}`}>
          {state.paused ? 'Rules paused · resume' : 'Pause all rules'}
        </button>
      </div>
      {error && <p className="rounded bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

      <ul className="space-y-2">
        {state.rules.length === 0 && <li className="text-sm text-gray-500">No rules yet. Decide a case, then “Make a rule from this”, or write one below.</li>}
        {state.rules.map((r) => (
          <li key={r.id} className={`rounded-lg border bg-white p-3 ${r.enabled ? 'border-gray-200' : 'border-dashed border-gray-300 opacity-70'}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${r.mode === 'auto' ? 'bg-emerald-700 text-white' : 'bg-gray-100 text-gray-700 ring-1 ring-gray-300'}`}>
                {r.mode}{r.mode === 'auto' && state.paused ? ' · paused' : ''}
              </span>
              <span className="min-w-0 flex-1 font-medium text-gray-900">{r.name}</span>
              <span className="text-xs text-gray-500">#{r.id}</span>
            </div>
            <p className="mt-1 text-sm text-gray-700">{describe(r.match)} → <b>{ACTION[r.action]}</b>{r.action !== 'fix' ? `, quiet ${r.quietDays} days` : ''}</p>
            {r.note && <p className="text-xs text-gray-500">“{r.note}”</p>}
            <p className="mt-1 text-xs text-gray-600">
              Agreed {r.shadowAgreed} · disagreed {r.shadowDisagreed}
              {r.mode === 'shadow' && !r.earned ? ` · auto needs ${state.earnAt} agreed and 0 disagreed` : ''}
              {r.fired ? ` · decided ${r.fired} case${r.fired === 1 ? '' : 's'} (${r.firedToday} today)` : ''}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {r.mode === 'shadow' ? (
                <button type="button" disabled={busy || !r.earned} onClick={() => run({ op: 'ruleMode', id: r.id, mode: 'auto' })}
                  title={r.earned ? 'Let it decide on its own' : 'Not earned yet'}
                  className="rounded border border-emerald-600 bg-white px-2 py-0.5 text-xs text-emerald-800 hover:bg-emerald-50 disabled:border-gray-300 disabled:text-gray-400">Go auto</button>
              ) : (
                <button type="button" disabled={busy} onClick={() => run({ op: 'ruleMode', id: r.id, mode: 'shadow' })}
                  className="rounded border border-gray-300 bg-white px-2 py-0.5 text-xs text-gray-800 hover:border-gray-500">Back to shadow</button>
              )}
              <button type="button" disabled={busy} onClick={() => run({ op: 'ruleEnabled', id: r.id, enabled: !r.enabled })}
                className="rounded border border-gray-300 bg-white px-2 py-0.5 text-xs text-gray-800 hover:border-gray-500">{r.enabled ? 'Turn off' : 'Turn on'}</button>
              <button type="button" disabled={busy} onClick={() => setForm({ id: r.id, rule: { name: r.name, action: r.action, note: r.note, quietDays: r.quietDays, match: r.match } })}
                className="rounded border border-gray-300 bg-white px-2 py-0.5 text-xs text-gray-800 hover:border-gray-500">Edit</button>
              <button type="button" disabled={busy} onClick={() => { if (confirm(`Delete the rule “${r.name}”? Cases it decided stay as they are.`)) run({ op: 'ruleDelete', id: r.id }) }}
                className="rounded border border-gray-300 bg-white px-2 py-0.5 text-xs text-rose-700 hover:border-rose-400">Delete</button>
            </div>
          </li>
        ))}
      </ul>

      {form ? (
        <RuleForm key={form.id ?? 'new'} initial={form.rule} editing={form.id != null} reasons={state.reasons} busy={busy}
          onCancel={() => setForm(null)}
          onSave={async (rule) => {
            const ok = await run(form.id != null ? { op: 'ruleUpdate', id: form.id, rule } : { op: 'ruleCreate', rule })
            if (ok) setForm(null)
          }} />
      ) : (
        <button type="button" onClick={() => setForm({ id: null, rule: EMPTY })}
          className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-800 hover:border-gray-500">New rule</button>
      )}
    </div>
  )
}

function RuleForm({ initial, editing, reasons, busy, onSave, onCancel }: {
  initial: RuleDraft; editing: boolean; reasons: string[]; busy: boolean
  onSave: (r: RuleDraft) => void; onCancel: () => void
}) {
  const [r, setR] = useState<RuleDraft>(initial)
  const m = r.match
  const setM = (patch: Partial<RuleMatch>) => setR({ ...r, match: { ...m, ...patch } })

  return (
    <form className="space-y-3 rounded-lg border border-sky-300 bg-white p-4" onSubmit={(e) => { e.preventDefault(); onSave(r) }}>
      <div className={sectionTitle}>{editing ? 'Edit rule (back to shadow, score reset)' : 'New rule (starts in shadow)'}</div>
      <label className="block text-sm text-gray-700">Name
        <input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} className={`${input} mt-1 w-full`} placeholder="Laptop checks Claude calls noise" />
      </label>

      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className={sectionTitle}>Which cases</legend>
        <label className="text-sm text-gray-700">Source
          <select value={m.source ?? ''} onChange={(e) => setM({ source: e.target.value || undefined })} className={`${input} mt-1 w-full`}>
            <option value="">any</option><option value="cyber">cyber (the checks)</option><option value="tofu">tofu (Railway drift)</option>
          </select>
        </label>
        <label className="text-sm text-gray-700">Ref starts with
          <input value={m.refPrefix ?? ''} onChange={(e) => setM({ refPrefix: e.target.value || undefined })} className={`${input} mt-1 w-full font-mono`} placeholder="laptop. or acct.google" />
        </label>
        <label className="text-sm text-gray-700">At most this severe
          <select value={m.maxSeverity} onChange={(e) => setM({ maxSeverity: e.target.value as RuleMatch['maxSeverity'] })} className={`${input} mt-1 w-full`}>
            <option value="low">low</option><option value="medium">medium</option><option value="high">high</option>
          </select>
        </label>
        <div className="text-sm text-gray-700">Because it is
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {reasons.map((x) => (
              <label key={x} className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={m.reasons?.includes(x) ?? false}
                  onChange={(e) => setM({ reasons: e.target.checked ? [...(m.reasons ?? []), x] : (m.reasons ?? []).filter((y) => y !== x) })} />{x}
              </label>
            ))}
          </div>
        </div>
        <label className="text-sm text-gray-700">Claude&apos;s verdict
          <select value={m.aiVerdict ?? ''} onChange={(e) => setM({ aiVerdict: (e.target.value || undefined) as RuleMatch['aiVerdict'] })} className={`${input} mt-1 w-full`}>
            <option value="">doesn&apos;t matter</option><option value="noise">noise</option><option value="real">real</option><option value="unsure">unsure</option>
          </select>
        </label>
        <label className="text-sm text-gray-700">…at least this sure
          <select value={m.aiMinConfidence ?? ''} disabled={!m.aiVerdict} onChange={(e) => setM({ aiMinConfidence: (e.target.value || undefined) as RuleMatch['aiMinConfidence'] })} className={`${input} mt-1 w-full`}>
            <option value="">any</option><option value="medium">medium</option><option value="high">high</option>
          </select>
        </label>
      </fieldset>

      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className={sectionTitle}>Decide</legend>
        <label className="text-sm text-gray-700">Action
          <select value={r.action} onChange={(e) => setR({ ...r, action: e.target.value as Decision })} className={`${input} mt-1 w-full`}>
            {(Object.keys(ACTION) as Decision[]).map((a) => <option key={a} value={a}>{ACTION[a]}</option>)}
          </select>
        </label>
        {r.action !== 'fix' && (
          <label className="text-sm text-gray-700">Quiet for (days)
            <input type="number" min={1} max={365} value={r.quietDays} onChange={(e) => setR({ ...r, quietDays: Number(e.target.value) })} className={`${input} mt-1 w-full`} />
          </label>
        )}
        <label className="text-sm text-gray-700 sm:col-span-2">Why (goes on every case it decides)
          <textarea value={r.note} onChange={(e) => setR({ ...r, note: e.target.value })} rows={2} className={`${input} mt-1 w-full`} />
        </label>
      </fieldset>

      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm text-white hover:bg-gray-700 disabled:opacity-50">{busy ? 'Saving…' : 'Save rule'}</button>
        <button type="button" onClick={onCancel} className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-800">Cancel</button>
      </div>
    </form>
  )
}
