'use client'
/**
 * Gopher: the analyst's desk. Cases on the left, the one you picked on the
 * right: what the check saw, Claude's triage, your decision and the log.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import type { CaseStatus, Decision, GopherCase, LogEntry, Severity } from '@/lib/gopher/store'
import RulesPanel, { type RuleDraft } from './RulesPanel'

type Agreement = { decided: number; withAi: number; agreed: number }
type Tab = 'open' | 'fixing' | 'accepted' | 'done' | 'rules'

const TABS: { id: Tab; label: string; has: CaseStatus[] }[] = [
  { id: 'open', label: 'Open', has: ['open'] },
  { id: 'fixing', label: 'Fixing', has: ['fixing'] },
  { id: 'accepted', label: 'Accepted', has: ['accepted'] },
  { id: 'done', label: 'Closed', has: ['closed', 'resolved'] },
  { id: 'rules', label: 'Rules', has: [] },
]

const SEV: Record<Severity, string> = {
  critical: 'bg-rose-700 text-white',
  high: 'bg-rose-100 text-rose-800 ring-1 ring-rose-300',
  medium: 'bg-amber-100 text-amber-900 ring-1 ring-amber-300',
  low: 'bg-gray-100 text-gray-700 ring-1 ring-gray-300',
}
const VERDICT: Record<string, string> = { real: 'text-rose-700', noise: 'text-emerald-700', unsure: 'text-amber-700' }
const DECISION_LABEL: Record<Decision, string> = { fix: 'Fix it', accept: 'Accept risk', false_positive: 'False positive' }
const STATUS_LABEL: Record<CaseStatus, string> = { open: 'Open', fixing: 'Fixing', accepted: 'Risk accepted', closed: 'False positive', resolved: 'Resolved' }
const sectionTitle = 'mb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500'

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE') }

async function call<T>(body: object): Promise<T> {
  const res = await fetch('/api/gopher', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `The server answered ${res.status}`)
  return data as T
}

function Sev({ s }: { s: Severity }) {
  return <span className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${SEV[s]}`}>{s}</span>
}

export default function GopherApp() {
  const [cases, setCases] = useState<GopherCase[] | null>(null)
  const [agree, setAgree] = useState<Agreement | null>(null)
  const [tab, setTab] = useState<Tab>('open')
  const [pick, setPick] = useState<number | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const [draft, setDraft] = useState<RuleDraft | null>(null)
  const takeCases = useCallback((cs: GopherCase[]) => setCases(cs), [])
  const draftUsed = useCallback(() => setDraft(null), [])

  const load = useCallback(async () => {
    const res = await fetch('/api/gopher', { cache: 'no-store' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) { setError(data.error ?? `The server answered ${res.status}`); return }
    setCases(data.cases); setAgree(data.agreement)
  }, [])
  useEffect(() => { load() }, [load])

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what); setError(null); setSaid(null)
    try { await fn() } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  const replace = (k: GopherCase) => setCases((cs) => cs?.map((c) => (c.id === k.id ? k : c)) ?? null)

  const counts = useMemo(() => Object.fromEntries(TABS.map((t) => [t.id, (cases ?? []).filter((c) => t.has.includes(c.status)).length])) as Record<Tab, number>, [cases])
  const shown = useMemo(() => (cases ?? []).filter((c) => TABS.find((t) => t.id === tab)!.has.includes(c.status)), [cases, tab])
  const current = cases?.find((c) => c.id === pick) ?? null
  const untriaged = (cases ?? []).filter((c) => c.status === 'open' && !c.ai).length

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-gray-900">Gopher</h1>
          <p className="text-sm text-gray-600">
            The analyst&apos;s desk. Problems from <Link href="/cyber" className="underline decoration-dotted">Cyber&apos;s checks</Link> become cases; Claude triages, you decide, and every step is logged.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!!busy} onClick={() => run('sync', async () => {
            const d = await call<{ synced: { opened: number; resolved: number; changed: number }; cases: GopherCase[]; agreement: Agreement }>({ op: 'sync' })
            setCases(d.cases); setAgree(d.agreement)
            setSaid(`${d.synced.opened} opened, ${d.synced.changed} changed, ${d.synced.resolved} resolved.`)
          })} className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-800 hover:border-gray-500 disabled:opacity-50">
            {busy === 'sync' ? 'Pulling in…' : 'Pull in checks'}
          </button>
          <button type="button" disabled={!!busy || !untriaged} onClick={() => run('all', async () => {
            const d = await call<{ triaged: number; left: number; cases: GopherCase[] }>({ op: 'triageAll' })
            setCases(d.cases)
            setSaid(`Claude triaged ${d.triaged}.${d.left ? ` ${d.left} still waiting: press again.` : ''}`)
          })} className="rounded-lg bg-sky-700 px-3 py-1.5 text-sm text-white hover:bg-sky-800 disabled:opacity-50">
            {busy === 'all' ? `Triaging ${Math.min(untriaged, 8)}…` : `Triage open (${untriaged})`}
          </button>
        </div>
      </header>

      {agree && agree.withAi > 0 && (
        <p className="mt-2 text-xs text-gray-500">
          You agreed with Claude on {agree.agreed} of {agree.withAi} decisions. Rules earn auto mode from your agreement: see the Rules tab.
        </p>
      )}
      {said && <p className="mt-2 text-sm text-emerald-700">{said}</p>}
      {error && <p className="mt-2 rounded bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

      <nav className="mt-4 flex gap-1 border-b border-gray-200">
        {TABS.map((t) => (
          <button key={t.id} type="button" onClick={() => { setTab(t.id); setPick(null) }}
            className={`-mb-px border-b-2 px-3 py-1.5 text-sm ${tab === t.id ? 'border-sky-700 font-medium text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
            {t.label}{t.id !== 'rules' && <> <span className="font-mono text-xs text-gray-400">{counts[t.id] ?? 0}</span></>}
          </button>
        ))}
      </nav>

      {tab === 'rules' ? (
        <div className="mt-4"><RulesPanel draft={draft} onDraftUsed={draftUsed} onCases={takeCases} /></div>
      ) : !cases ? (
        <p className="mt-6 text-sm text-gray-500">{error ? '' : 'Pulling in the checks…'}</p>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <ul className={`space-y-1.5 ${current ? 'hidden md:block' : ''}`}>
            {shown.length === 0 && <li className="text-sm text-gray-500">{tab === 'open' ? 'Nothing waiting for a decision.' : 'None here.'}</li>}
            {shown.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => setPick(c.id)}
                  className={`w-full rounded-lg border px-3 py-2 text-left ${pick === c.id ? 'border-sky-600 bg-sky-50' : 'border-gray-200 bg-white hover:border-gray-400'}`}>
                  <div className="flex items-start gap-2">
                    <Sev s={c.severity} />
                    <span className="min-w-0 flex-1 text-sm font-medium text-gray-900">{c.title}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-gray-500">
                    <span>{c.reason}</span>
                    {c.ai && <span className={VERDICT[c.ai.verdict]}>Claude: {c.ai.verdict}</span>}
                    {c.status !== 'open' && <span>{STATUS_LABEL[c.status]}{c.quietUntil ? ` until ${c.quietUntil}` : ''}</span>}
                    <span className="ml-auto font-mono">#{c.id}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>

          <div className={current ? '' : 'hidden md:block'}>
            {current ? (
              <CaseView key={current.id} k={current} busy={busy} run={run} onChange={(k, a) => { replace(k); if (a) setAgree(a) }} onBack={() => setPick(null)}
                onMakeRule={() => run(`m${current.id}`, async () => {
                  setDraft((await call<{ draft: RuleDraft }>({ op: 'ruleDraft', id: current.id })).draft)
                  setTab('rules'); setPick(null)
                })} />
            ) : (
              <p className="rounded-lg border border-dashed border-gray-300 p-6 text-sm text-gray-500">Pick a case to see what was found, ask Claude, and decide.</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function CaseView({ k, busy, run, onChange, onBack, onMakeRule }: {
  k: GopherCase; busy: string | null
  run: (what: string, fn: () => Promise<void>) => Promise<void>
  onChange: (k: GopherCase, a?: Agreement) => void
  onBack: () => void
  onMakeRule: () => void
}) {
  const [log, setLog] = useState<LogEntry[] | null>(null)
  const [choice, setChoice] = useState<Decision | null>(null)
  const [note, setNote] = useState('')
  const [until, setUntil] = useState('')
  const [jot, setJot] = useState('')
  const live = k.status === 'open' || k.status === 'fixing'
  const e = k.evidence

  const loadLog = useCallback(async () => {
    const res = await fetch(`/api/gopher?log=${k.id}`, { cache: 'no-store' })
    if (res.ok) setLog((await res.json()).log)
  }, [k.id])
  useEffect(() => { loadLog() }, [loadLog, k.status, k.ai?.at])

  const choose = (d: Decision) => {
    setChoice(d)
    setUntil(d === 'accept' ? addDays(90) : d === 'false_positive' ? addDays(30) : '')
    if (!note && k.ai && k.ai.decision === d && d !== 'fix') setNote(k.ai.why)
  }

  return (
    <article className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
      <button type="button" onClick={onBack} className="mb-2 text-sm text-sky-700 md:hidden">‹ All cases</button>
      <div className="flex items-start gap-2">
        <Sev s={k.severity} />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-gray-900">{k.title}</h2>
          <p className="text-xs text-gray-500">
            #{k.id} · {STATUS_LABEL[k.status]} · {k.reason} · opened {when(k.openedAt)}{k.seenCount > 1 ? ` · seen ${k.seenCount} times` : ''}
          </p>
        </div>
      </div>

      <section className="mt-4">
        <div className={sectionTitle}>What the check saw</div>
        <p className="text-sm text-gray-900">{e.summary}</p>
        {e.items.length > 0 && (
          <ul className="mt-2 space-y-0.5 font-mono text-xs">
            {e.items.map((i, n) => (
              <li key={n} className="flex gap-2">
                <span className={i.ok === false ? 'text-rose-700' : i.ok ? 'text-emerald-700' : 'text-gray-400'}>{i.ok === false ? '✗' : i.ok ? '✓' : '·'}</span>
                <span className="text-gray-600">{i.label}</span>
                <span className="min-w-0 break-all text-gray-900">{i.value}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-gray-500">
          {e.ranWhere ? `Ran on ${e.ranWhere}` : 'Never ran'}{e.checkedAt ? `, ${when(e.checkedAt)}` : ''} · {e.source}
        </p>
      </section>

      <section className="mt-4">
        <div className={sectionTitle}>The check</div>
        <p className="text-sm text-gray-700">{e.check.why}</p>
        {e.check.steps && <p className="mt-1 text-sm text-gray-700"><span className="font-medium">How: </span>{e.check.steps}</p>}
      </section>

      <section className="mt-4 rounded-lg bg-sky-50 p-3">
        <div className="flex items-center gap-2">
          <div className={`${sectionTitle} mb-0 flex-1 text-sky-900`}>Claude&apos;s triage</div>
          <button type="button" disabled={!!busy} onClick={() => run(`t${k.id}`, async () => onChange((await call<{ case: GopherCase }>({ op: 'triage', id: k.id })).case))}
            className="rounded border border-sky-300 bg-white px-2 py-0.5 text-xs text-sky-800 hover:border-sky-600 disabled:opacity-50">
            {busy === `t${k.id}` ? 'Asking…' : k.ai ? 'Ask again' : 'Triage'}
          </button>
        </div>
        {k.ai ? (
          <div className="mt-2 space-y-1.5 text-sm">
            <p>
              <span className={`font-semibold ${VERDICT[k.ai.verdict]}`}>{k.ai.verdict === 'real' ? 'Real' : k.ai.verdict === 'noise' ? 'Noise' : 'Unsure'}</span>
              <span className="text-gray-600"> · {k.ai.confidence} confidence · would pick </span>
              <span className="font-medium text-gray-900">{DECISION_LABEL[k.ai.decision]}</span>
            </p>
            <p className="text-gray-800">{k.ai.why}</p>
            <p className="text-gray-800"><span className="font-medium">Next step: </span>{k.ai.action}</p>
            <p className="text-[11px] text-gray-500">{when(k.ai.at)} · {k.ai.model}. An opinion only; nothing has been decided.</p>
          </div>
        ) : (
          <p className="mt-1 text-sm text-gray-600">Not triaged yet. Claude reads the evidence and where it ran, and says whether it is real.</p>
        )}
      </section>

      <section className="mt-4">
        <div className={sectionTitle}>Your decision</div>
        {live ? (
          <>
            {k.hint && (
              <p className="mb-2 rounded bg-emerald-50 px-2 py-1.5 text-sm text-emerald-900">
                Rule “{k.hint.name}” would decide <b>{DECISION_LABEL[k.hint.decision]}</b>. Your decision is scored against it.
              </p>
            )}
            {k.status === 'fixing' && <p className="mb-2 text-sm text-gray-700">A task is in Next&apos;s inbox. The case resolves itself when the check passes.{k.decisionNote ? ` Note: ${k.decisionNote}` : ''}</p>}
            <div className="flex flex-wrap gap-2">
              {(['fix', 'accept', 'false_positive'] as Decision[]).filter((d) => !(d === 'fix' && k.status === 'fixing')).map((d) => (
                <button key={d} type="button" onClick={() => choose(d)}
                  className={`rounded-lg border px-3 py-1.5 text-sm ${choice === d ? 'border-sky-700 bg-sky-700 text-white' : 'border-gray-300 bg-white text-gray-800 hover:border-gray-500'}`}>
                  {DECISION_LABEL[d]}{k.ai?.decision === d ? ' · Claude’s pick' : ''}{k.hint?.decision === d ? ' · rule’s pick' : ''}
                </button>
              ))}
            </div>
            {choice && (
              <div className="mt-3 space-y-2">
                <p className="text-xs text-gray-500">
                  {choice === 'fix' ? 'Puts a task in Next’s inbox with the evidence and how to fix it.'
                    : choice === 'accept' ? 'You own the risk. The case stays quiet until the day below, then comes back if the check still fails.'
                    : 'Not a real problem. Quiet until the day below; if the check still says so then, it comes back.'}
                </p>
                <textarea value={note} onChange={(ev) => setNote(ev.target.value)} rows={3}
                  placeholder={choice === 'fix' ? 'Anything to add (optional)' : choice === 'accept' ? 'Why the risk is acceptable' : 'Why it is not a real problem'}
                  className="w-full rounded-lg border border-gray-300 bg-white p-2 text-sm text-gray-900" />
                {choice !== 'fix' && (
                  <label className="flex items-center gap-2 text-sm text-gray-700">
                    Quiet until <input type="date" value={until} onChange={(ev) => setUntil(ev.target.value)} className="rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900" />
                  </label>
                )}
                <button type="button" disabled={!!busy} onClick={() => run(`d${k.id}`, async () => {
                  const d = await call<{ case: GopherCase; agreement: Agreement }>({ op: 'decide', id: k.id, decision: choice, note, until })
                  onChange(d.case, d.agreement); setChoice(null); setNote('')
                })} className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm text-white hover:bg-gray-700 disabled:opacity-50">
                  {busy === `d${k.id}` ? 'Saving…' : `Decide: ${DECISION_LABEL[choice]}`}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="text-sm text-gray-700">
            <p>
              {k.status === 'resolved' ? 'Resolved on its own: the check passes.' : `${STATUS_LABEL[k.status]}${k.quietUntil ? ` until ${k.quietUntil}` : ''}.`}
              {k.decisionNote ? ` ${k.decisionNote}` : ''}
              {k.aiAgreed != null ? (k.aiAgreed ? ' Same as Claude’s pick.' : ' Not Claude’s pick.') : ''}
              {k.decidedBy?.startsWith('rule:') ? ` Decided by rule #${k.decidedBy.slice(5)}; reopening it puts that rule back in shadow.` : ''}
            </p>
            <button type="button" disabled={!!busy} onClick={() => run(`r${k.id}`, async () => onChange((await call<{ case: GopherCase }>({ op: 'reopen', id: k.id, note: 'Reopened' })).case))}
              className="mt-2 rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800 hover:border-gray-500 disabled:opacity-50">Reopen</button>
            {k.decidedBy === 'you' && (
              <button type="button" disabled={!!busy} onClick={onMakeRule}
                className="ml-2 mt-2 rounded border border-emerald-600 bg-white px-2 py-1 text-xs text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">Make a rule from this</button>
            )}
          </div>
        )}
      </section>

      <section className="mt-5 border-t border-gray-100 pt-3">
        <div className={sectionTitle}>Log</div>
        <ol className="space-y-1 text-xs">
          {(log ?? []).map((l) => (
            <li key={l.id} className="flex gap-2">
              <span className="shrink-0 font-mono text-gray-400">{when(l.at)}</span>
              <span className={`shrink-0 font-medium ${l.actor === 'claude' ? 'text-sky-700' : l.actor === 'rule' ? 'text-emerald-700' : l.actor === 'you' ? 'text-gray-900' : 'text-gray-500'}`}>{l.actor}</span>
              <span className="text-gray-700"><span className="font-medium">{l.what}</span>{l.detail ? `: ${l.detail}` : ''}</span>
            </li>
          ))}
        </ol>
        <form className="mt-2 flex gap-2" onSubmit={(ev) => {
          ev.preventDefault()
          if (!jot.trim()) return
          run(`n${k.id}`, async () => { await call({ op: 'note', id: k.id, note: jot }); setJot(''); await loadLog() })
        }}>
          <input value={jot} onChange={(ev) => setJot(ev.target.value)} placeholder="Add a note to the log"
            className="min-w-0 flex-1 rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900" />
          <button type="submit" disabled={!!busy || !jot.trim()} className="rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800 disabled:opacity-50">Add</button>
        </form>
      </section>
    </article>
  )
}
