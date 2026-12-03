'use client'
/** What Cyber's screens share: the API, statuses and how they look, times. */
import { CHECK_BY } from '../data/checks'
import type { ResultView } from '../store'

export async function api<T = { ok: true }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/api/cyber/${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`)
  return data as T
}
export const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

/** A check's state now: its last result, or that it has never been looked at, or that the last look is too old. */
export type Shown = 'ok' | 'warn' | 'fail' | 'na' | 'unchecked' | 'stale'

export function shownOf(id: string, r: ResultView | undefined): Shown {
  if (!r) return 'unchecked'
  const def = CHECK_BY[id]
  const age = (Date.now() - new Date(r.checkedAt).getTime()) / 86_400_000
  if (def && age > def.every && r.status !== 'fail') return 'stale'
  return r.status
}

const RANK: Record<Shown, number> = { fail: 5, warn: 4, stale: 3, unchecked: 2, ok: 1, na: 0 }
export const worstOf = (xs: Shown[]): Shown | null => (xs.length ? xs.reduce((a, b) => (RANK[b] > RANK[a] ? b : a)) : null)

export const PILL: Record<Shown, string> = {
  ok: 'bg-emerald-50 text-emerald-800 ring-emerald-600/30',
  warn: 'bg-amber-50 text-amber-900 ring-amber-600/40',
  fail: 'bg-rose-50 text-rose-800 ring-rose-600/40',
  na: 'bg-gray-50 text-gray-600 ring-gray-400/30',
  unchecked: 'bg-white text-gray-500 ring-gray-300',
  stale: 'bg-white text-amber-800 ring-amber-500/50',
}
export const WORD: Record<Shown, string> = { ok: 'OK', warn: 'Warn', fail: 'Fail', na: 'N/A', unchecked: 'Not checked', stale: 'Stale' }

export function Pill({ s, className = '' }: { s: Shown; className?: string }) {
  return <span className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ring-1 ring-inset ${PILL[s]} ${className}`}>{WORD[s]}</span>
}

export function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  const d = Math.floor(s / 86400)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

export const btn = 'rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-sky-600 hover:text-sky-800 disabled:opacity-50'
export const btnOn = 'rounded-md border border-sky-600 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800'
export const primary = 'rounded-md bg-sky-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50'
export const label = 'font-mono text-[10px] font-semibold uppercase tracking-wider text-gray-500'
export const card = 'rounded-xl border border-gray-200 bg-white'

export function Seg<T extends string | number>({ value, options, onChange, ariaLabel }: { value: T; options: [T, string][]; onChange: (v: T) => void; ariaLabel: string }) {
  return (
    <div role="group" aria-label={ariaLabel} className="inline-flex flex-wrap overflow-hidden rounded-md border border-gray-200 bg-white">
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" aria-pressed={v === value} onClick={() => onChange(v)}
          className={`border-r border-gray-200 px-2.5 py-1 text-xs last:border-r-0 ${v === value ? 'bg-sky-50 font-semibold text-sky-800' : 'text-gray-600 hover:text-gray-900'}`}>
          {l}
        </button>
      ))}
    </div>
  )
}
