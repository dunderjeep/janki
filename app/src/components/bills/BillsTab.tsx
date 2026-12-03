'use client'

/**
 * Next's Bills tab: the TODOs under "* Bills" in tasks.org, in the order they
 * need paying. Each shows on the calendar on its due day (DEADLINE) and, once
 * you pick one, on the day you mean to pay (SCHEDULED). "Paid" marks it done
 * the org way and, for the business's bills, opens a Bokki voucher filled in.
 */
import { useCallback, useEffect, useState } from 'react'
import type { Bill, BillInput } from '@/lib/bills'

type Data = { today: string; open: Bill[]; paid: Bill[]; bokkiAccounts: { code: string; name: string }[] }

async function call<T = Record<string, unknown>>(body: object): Promise<T> {
  const r = await fetch('/api/bills', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? 'That did not work')
  return j as T
}

const DAY = 86_400_000
const daysTo = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)
const niceDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
function relDays(n: number) {
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n === -1) return 'yesterday'
  return n > 0 ? `in ${n} days` : `${-n} days ago`
}
function money(amount: string | null, currency: string | null) {
  if (!amount) return '—'
  const cur = currency || 'NOK'
  const n = Number(amount)
  const text = new Intl.NumberFormat(cur === 'NOK' ? 'nb-NO' : 'en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
  return `${cur} ${text}`
}
const REPEAT_LABEL: Record<string, string> = { '+1w': 'weekly', '+2w': 'every 2 weeks', '+1m': 'monthly', '+3m': 'quarterly', '+6m': 'every 6 months', '+1y': 'yearly' }
const repeatLabel = (r: string | null) => (r ? REPEAT_LABEL[r.replace(/^[.+]+/, '+')] ?? r : null)

/** The sums of a list of bills, one per currency. */
function sums(bills: Bill[]) {
  const by = new Map<string, number>()
  for (const b of bills) if (b.amount) by.set(b.currency || 'NOK', (by.get(b.currency || 'NOK') ?? 0) + Number(b.amount))
  return [...by].map(([c, n]) => money(n.toFixed(2), c)).join(' + ') || null
}

function Copy({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" title={`Copy the ${label}`}
      onClick={() => { void navigator.clipboard?.writeText(value.replace(/[.\s]/g, '')).then(() => { setDone(true); setTimeout(() => setDone(false), 1200) }) }}
      className="group inline-flex items-baseline gap-1 rounded px-1 font-mono text-xs text-gray-700 hover:bg-sky-50">
      <span className="font-sans text-[11px] uppercase tracking-wide text-gray-400">{label}</span>
      {value}
      <span className="font-sans text-[11px] text-sky-700 opacity-0 group-hover:opacity-100">{done ? 'copied' : 'copy'}</span>
    </button>
  )
}

const input = 'w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900'

function BillForm({ bill, today, accounts, onSave, onCancel }: {
  bill: Bill | null
  today: string
  accounts: Data['bokkiAccounts']
  onSave: (b: BillInput) => Promise<void>
  onCancel: () => void
}) {
  const [f, setF] = useState<BillInput>(() => ({
    payee: bill?.payee ?? '', what: bill?.what ?? '', amount: bill?.amount?.replace('.', ',') ?? '', currency: bill?.currency ?? 'NOK',
    due: bill?.due ?? today, repeat: bill?.repeat ?? '', payOn: bill?.payOn ?? '', kid: bill?.kid ?? '', account: bill?.account ?? '',
    invoice: bill?.invoice ?? '', books: bill?.books ?? 'personal', notes: bill?.notes ?? '',
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof BillInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  const booksKind = f.books?.startsWith('bokki') ? 'bokki' : f.books || 'personal'

  return (
    <form className="mb-5 rounded-lg border border-sky-200 bg-sky-50/40 p-4"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true); setError(null)
        try { await onSave(f) } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
      }}>
      <h3 className="mb-3 font-medium text-gray-900">{bill ? `Change ${bill.payee}` : 'A new bill or invoice'}</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-gray-600">From (payee) *<input autoFocus required className={input} value={f.payee} onChange={set('payee')} placeholder="Brønnøysundregistrene" /></label>
        <label className="text-xs text-gray-600">What for<input className={input} value={f.what ?? ''} onChange={set('what')} placeholder="ENK registration fee" /></label>
        <div className="grid grid-cols-[1fr_5rem] gap-2">
          <label className="text-xs text-gray-600">Amount<input className={input} inputMode="decimal" value={f.amount ?? ''} onChange={set('amount')} placeholder="2 181,00" /></label>
          <label className="text-xs text-gray-600">Currency<input className={input} value={f.currency ?? ''} onChange={set('currency')} maxLength={3} /></label>
        </div>
        <label className="text-xs text-gray-600">Invoice no.<input className={input} value={f.invoice ?? ''} onChange={set('invoice')} /></label>

        <label className="text-xs text-gray-600">Due date (on the calendar) *<input type="date" required className={input} value={f.due} onChange={set('due')} /></label>
        <label className="text-xs text-gray-600">Pay on (on the calendar too)<input type="date" className={input} value={f.payOn ?? ''} onChange={set('payOn')} /></label>
        <label className="text-xs text-gray-600">Repeats
          <select className={input} value={f.repeat ?? ''} onChange={set('repeat')}>
            <option value="">no — a one-off invoice</option>
            {Object.entries(REPEAT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">Books
          <div className="flex gap-2">
            <select className={input} value={booksKind}
              onChange={(e) => setF({ ...f, books: e.target.value === 'bokki' ? 'bokki 7790' : e.target.value })}>
              <option value="personal">Personal</option>
              <option value="bokki">Bokki (the business)</option>
              <option value="banki">Banki (Canadian accounts)</option>
            </select>
            {booksKind === 'bokki' && (
              <select className={input} value={f.books?.slice(6) ?? '7790'} onChange={(e) => setF({ ...f, books: `bokki ${e.target.value}` })}>
                {accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}
              </select>
            )}
          </div>
        </label>

        <label className="text-xs text-gray-600">Account no. (Kontonr)<input className={input} value={f.account ?? ''} onChange={set('account')} placeholder="6345.05.30699" /></label>
        <label className="text-xs text-gray-600">KID<input className={input} inputMode="numeric" value={f.kid ?? ''} onChange={set('kid')} /></label>
        <label className="text-xs text-gray-600 sm:col-span-2">Notes (bank details, links, anything)
          <textarea rows={2} className={input} value={f.notes ?? ''} onChange={set('notes')} />
        </label>
      </div>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button disabled={busy} className="rounded bg-sky-700 px-3 py-1 text-sm text-white hover:bg-sky-800 disabled:opacity-50">{busy ? 'Saving…' : bill ? 'Save' : 'Add bill'}</button>
        <button type="button" onClick={onCancel} className="rounded px-3 py-1 text-sm text-gray-600 hover:bg-gray-100">Cancel</button>
      </div>
    </form>
  )
}

function BillRow({ b, today, onChanged, onEdit, onPaid }: {
  b: Bill
  today: string
  onChanged: () => Promise<void>
  onEdit: () => void
  onPaid: (b: Bill, bokkiUrl: string | null) => void
}) {
  const [paying, setPaying] = useState(false)
  const [paidOn, setPaidOn] = useState(today)
  const [error, setError] = useState<string | null>(null)
  const ref = { pos: b.pos, title: b.title }
  const due = b.due ? daysTo(today, b.due) : null
  const late = due !== null && due < 0
  const soon = due !== null && !late && due <= (b.warnDays ?? 7)
  const act = async (body: object) => {
    setError(null)
    try { return await call(body) } catch (err) { setError((err as Error).message); return null }
  }

  return (
    <li className={`rounded-lg border px-4 py-3 ${late ? 'border-red-300 bg-red-50/60' : soon ? 'border-amber-300 bg-amber-50/50' : 'border-gray-200 bg-white'}`}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <div className="w-36 shrink-0">
          <div className={`text-sm font-medium ${late ? 'text-red-800' : soon ? 'text-amber-900' : 'text-gray-900'}`}>{b.due ? niceDate(b.due) : 'no due date'}</div>
          <div className={`text-xs ${late ? 'text-red-700' : 'text-gray-500'}`}>{due !== null ? (late ? `overdue, due ${relDays(due)}` : `due ${relDays(due)}`) : ''}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-medium text-gray-900">{b.payee}{b.what && <span className="font-normal text-gray-600"> — {b.what}</span>}</div>
          <div className="text-xs text-gray-500">
            {[repeatLabel(b.repeat), b.invoice && `invoice ${b.invoice}`, b.books, b.paidOn && `last paid ${niceDate(b.paidOn)}`].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="text-right font-mono text-sm tabular-nums text-gray-900">{money(b.amount, b.currency)}</div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {b.account && <Copy label="account" value={b.account} />}
        {b.kid && <Copy label="KID" value={b.kid} />}
        <label className="ml-auto flex items-center gap-1 text-xs text-gray-600" title="The day you mean to pay it: it shows on the calendar that day">
          Pay on
          <input type="date" value={b.payOn ?? ''} className="rounded border border-gray-300 bg-white px-1 py-0.5 text-xs"
            onChange={async (e) => { if (await act({ op: 'payOn', ref, date: e.target.value || null })) await onChanged() }} />
        </label>
        <button onClick={onEdit} className="rounded px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-100">Edit</button>
        {!paying && <button onClick={() => setPaying(true)} className="rounded bg-emerald-700 px-2.5 py-0.5 text-xs text-white hover:bg-emerald-800">Paid…</button>}
      </div>

      {paying && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-950">
          Paid on <input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className="rounded border border-gray-300 bg-white px-1 py-0.5 text-sm" />
          <button className="rounded bg-emerald-700 px-2.5 py-0.5 text-white hover:bg-emerald-800"
            onClick={async () => {
              const r = await act({ op: 'pay', ref, paidOn }) as { bokkiUrl: string | null } | null
              if (r) { setPaying(false); onPaid(b, r.bokkiUrl); await onChanged() }
            }}>
            Mark paid
          </button>
          <button onClick={() => setPaying(false)} className="px-2 text-gray-600 hover:underline">Cancel</button>
          <span className="text-xs text-emerald-900/80">{b.repeat ? 'It moves on to its next due date.' : 'It leaves the list and the calendar.'}</span>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </li>
  )
}

export default function BillsTab() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Bill | 'new' | null>(null)
  const [flash, setFlash] = useState<{ text: string; href?: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/bills')
      const j = await r.json()
      if (!r.ok) throw new Error(j.error ?? 'Bills could not be read')
      setData(j); setError(null)
    } catch (err) { setError((err as Error).message) }
  }, [])
  useEffect(() => { void load() }, [load])

  if (error) return <p className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-800">{error}</p>
  if (!data) return <p className="text-sm text-gray-500">Reading your bills…</p>

  const { today, open, paid } = data
  const late = open.filter((b) => b.due && b.due < today)
  const next14 = open.filter((b) => b.due && b.due >= today && daysTo(today, b.due) <= 14)
  const later = open.filter((b) => !b.due || daysTo(today, b.due) > 14)
  const chip = (label: string, list: Bill[], tone: string) => (
    <div className={`rounded-lg px-4 py-2 ${tone}`}>
      <div className="text-xs uppercase tracking-wide opacity-70">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{list.length}</div>
      <div className="text-xs tabular-nums">{sums(list) ?? '—'}</div>
    </div>
  )

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        {chip('Overdue', late, late.length ? 'bg-red-50 text-red-900' : 'bg-gray-50 text-gray-700')}
        {chip('Due in the next 14 days', next14, next14.length ? 'bg-amber-50 text-amber-950' : 'bg-gray-50 text-gray-700')}
        {chip('Later', later, 'bg-gray-50 text-gray-700')}
        <button onClick={() => { setEditing('new'); setFlash(null) }}
          className="ml-auto rounded bg-sky-700 px-3 py-1.5 text-sm text-white hover:bg-sky-800">+ Add a bill or invoice</button>
      </div>
      <p className="mb-4 text-xs text-gray-500">
        Kept under <span className="font-mono">* Bills</span> in tasks.org. Each bill is on the calendar on its due day, and on its “pay on” day once you pick one.
      </p>

      {flash && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-950">
          {flash.text}
          {flash.href && <a href={flash.href} className="rounded bg-emerald-700 px-2.5 py-0.5 text-white hover:bg-emerald-800">Post it in Bokki →</a>}
          <button onClick={() => setFlash(null)} className="ml-auto text-emerald-900/70 hover:underline">close</button>
        </div>
      )}

      {editing && (
        <BillForm key={editing === 'new' ? 'new' : editing.pos} bill={editing === 'new' ? null : editing} today={today} accounts={data.bokkiAccounts}
          onCancel={() => setEditing(null)}
          onSave={async (b) => {
            if (editing === 'new') await call({ op: 'add', bill: b })
            else await call({ op: 'update', ref: { pos: editing.pos, title: editing.title }, bill: b })
            setEditing(null)
            setFlash({ text: editing === 'new' ? `Added ${b.payee}: it's on the calendar for ${niceDate(b.due)}.` : `Saved ${b.payee}.` })
            await load()
          }} />
      )}

      {open.length === 0
        ? <p className="rounded-lg border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-500">Nothing to pay.</p>
        : (
          <ul className="space-y-2">
            {open.map((b) => (
              <BillRow key={`${b.pos}:${b.title}`} b={b} today={today} onChanged={load}
                onEdit={() => { setEditing(b); setFlash(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                onPaid={(x, href) => setFlash({ text: `${x.payee} marked paid.`, href: href ?? undefined })} />
            ))}
          </ul>
        )}

      {paid.length > 0 && (
        <section className="mt-8">
          <h3 className="mb-2 text-sm font-medium text-gray-700">Paid in the last 90 days</h3>
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white text-sm">
            {paid.map((b) => (
              <li key={`p${b.pos}`} className="flex flex-wrap items-baseline gap-x-4 px-4 py-1.5 text-gray-700">
                <span className="w-36 shrink-0 text-gray-500">{niceDate(b.paidOn!)}</span>
                <span className="flex-1">{b.payee}{b.what && <span className="text-gray-500"> — {b.what}</span>}{b.repeat && <span className="text-xs text-gray-400"> · {repeatLabel(b.repeat)}</span>}</span>
                <span className="font-mono tabular-nums">{money(b.amount, b.currency)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
