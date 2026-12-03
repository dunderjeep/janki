'use client'

/**
 * Mail: your mailboxes, read here and kept in step with the server. Archive
 * and delete here are archive and delete there; opening an email marks it
 * read there too. An email's own HTML is shown in a sandbox with no scripts,
 * and its remote images (which tell the sender you opened it) stay off until
 * you ask for them.
 *
 * To process: each email is dealt with once, GTD-style. Make it a task (it
 * goes to the host's lists, and the email is archived), send it to the
 * host's inbox, archive, delete or keep it. "Always" makes a rule that does
 * the same to the sender's later mail as it arrives.
 *
 * Replies, replies to all and forwards wait UNDO_MS before they go, with Undo.
 *
 * Keys, as in Gmail: j / k next and previous, a reply, A reply all, f forward,
 * Ctrl+Enter send, t task, l read later, e archive, # delete,
 * u unread, / search.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AccountView, MessageSummary, MessageView, RuleView } from '../lib/store'
import type { FolderInfo } from '../lib/imap'
import type { ReferencePlace } from '../host'
import { addrOf, splitAddrs } from '../lib/addrs'

type Provider = { key: string; label: string; host: string; port: number; note: string }

export type MailAppProps = {
  accounts: AccountView[]
  messages: MessageSummary[]
  rules: RuleView[]
  /** How many are still to process. */
  waiting: number
  providers: readonly Provider[]
  /** Where the host can take an email ("task": Task in Next, "inbox": Next inbox). */
  targets: { key: string; label: string }[]
  /** The host keeps a reading list: "Read later" puts an email there and deletes it from the mailbox. */
  reading?: boolean
  /** How long a reply waits before it goes, to be undone. */
  undoMs: number
}

type Mode = 'reply' | 'all' | 'forward'
/** A reply being written: kept whole, so Undo can bring it back. */
type Draft = { mode: Mode; to: string; cc: string; subject: string; body: string; archive: boolean }
type Outbox = { id: string; state: 'waiting' | 'sending' | 'sent' | 'failed' | 'undone'; sendAt: string; error: string | null }

type Decision =
  | { kind: 'send'; target: string; title?: string; when?: string; archive?: boolean }
  | { kind: 'reference'; place: string; someday?: string; status?: string }
  | { kind: 'archive' } | { kind: 'trash' } | { kind: 'keep' } | { kind: 'read' }

const taskTitle = (subject: string) => subject.replace(/^\s*((re|fwd?|sv|vs|aw|tr)\s*:\s*)+/i, '').trim() || '(no subject)'
const isoDay = (d: Date) => d.toLocaleDateString('sv-SE')
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d) }
const nextDow = (dow: number) => { const d = new Date(); d.setDate(d.getDate() + (((dow - d.getDay() + 7) % 7) || 7)); return isoDay(d) }
const HOLDS: [string, () => string][] = [
  ['Now', () => ''],
  ['Tomorrow', () => `${inDays(1)} 08:00`],
  ['Weekend', () => `${nextDow(6)} 08:00`],
  ['Next week', () => `${nextDow(1)} 08:00`],
]

async function api<T = { ok: true }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/api/mail/${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? `The request failed (${res.status})`)
  return json as T
}

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const btn = 'rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-sky-500 disabled:opacity-50'
/** A square icon-only button; the title gives the name on hover and to screen readers. */
const iconBtn = 'inline-flex h-7 w-7 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:border-sky-500 hover:text-gray-900 disabled:opacity-50'

const ICONS = {
  read: <path d="M6 3h12v18l-6-4-6 4z" />,
  archive: <><rect x="3" y="4" width="18" height="5" rx="1" /><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4" /></>,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
  seen: <><path d="M3 10l9-6 9 6v10H3z" /><path d="M3 10l9 6 9-6" /></>,
  keep: <path d="M5 12l5 5 9-10" />,
} as const

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </svg>
  )
}

const primary = 'rounded-lg bg-sky-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50'
const field = 'w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500'

/** "14:05" today, "Mon 3" this month, "3 Oct" this year, else "3 Oct 2025". */
function shortDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toTimeString().slice(0, 5)
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}

const ago = (iso: string | null) => {
  if (!iso) return 'never'
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString()
}

// ── Adding an account ─────────────────────────────────────────────────────────

function AddAccount({ providers, onAdded, onCancel }: { providers: readonly Provider[]; onAdded: () => void; onCancel?: () => void }) {
  const [pick, setPick] = useState(providers[0]?.key ?? 'other')
  const p = providers.find((x) => x.key === pick)
  const [host, setHost] = useState(p?.host ?? '')
  const [port, setPort] = useState(String(p?.port ?? 993))
  const [address, setAddress] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [folders, setFolders] = useState<FolderInfo[] | null>(null)
  const [chosen, setChosen] = useState<string[]>(['INBOX'])
  const [days, setDays] = useState('60')
  const [busy, setBusy] = useState<'' | 'test' | 'save'>('')
  const [error, setError] = useState('')

  const choose = (key: string) => {
    setPick(key)
    const q = providers.find((x) => x.key === key)
    setHost(q?.host ?? '')
    setPort(String(q?.port ?? 993))
    setFolders(null)
  }
  const login = () => ({ host, port: Number(port), address, username: username || address, password })

  const test = async () => {
    setBusy('test')
    setError('')
    try {
      const r = await api<{ folders: FolderInfo[] }>('accounts/test', 'POST', login())
      setFolders(r.folders)
    } catch (e) {
      setError(msg(e))
    } finally {
      setBusy('')
    }
  }
  const save = async () => {
    setBusy('save')
    setError('')
    try {
      await api('accounts', 'POST', { ...login(), folders: chosen, syncDays: Number(days) })
      onAdded()
    } catch (e) {
      setError(msg(e))
      setBusy('')
    }
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="text-base font-semibold text-gray-900">Add a mailbox</h2>
      <p className="mt-0.5 text-xs text-gray-500">Any mailbox that speaks IMAP. What you do here (read, archive, delete) happens in the mailbox itself.</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {[...providers.map((x) => [x.key, x.label] as const), ['other', 'Other'] as const].map(([k, label]) => (
          <button key={k} onClick={() => choose(k)} className={`${btn} ${pick === k ? 'border-sky-600 bg-sky-50 text-sky-900' : ''}`}>{label}</button>
        ))}
      </div>
      {p && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-950">{p.note}</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-gray-600">Address
          <input className={field} type="email" autoComplete="email" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="you@example.com" />
        </label>
        <label className="text-xs text-gray-600">{pick === 'gmail' ? 'App password' : 'Password'}
          <input className={field} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={pick === 'gmail' ? 'the 16 letters Google gave you' : ''} />
        </label>
        {pick === 'other' || pick === 'proton' ? (
          <>
            <label className="text-xs text-gray-600">IMAP server
              <input className={field} value={host} onChange={(e) => setHost(e.target.value)} placeholder="imap.example.com" />
            </label>
            <label className="text-xs text-gray-600">Port
              <input className={field} inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} />
            </label>
            <label className="text-xs text-gray-600 sm:col-span-2">User name, if not the address
              <input className={field} value={username} onChange={(e) => setUsername(e.target.value)} />
            </label>
          </>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button className={btn} disabled={!address || !password || !host || busy !== ''} onClick={test}>{busy === 'test' ? 'Logging in…' : 'Log in and list folders'}</button>
        {onCancel && <button className="text-xs text-gray-500 hover:text-gray-800" onClick={onCancel}>Cancel</button>}
      </div>
      {folders && (
        <div className="mt-3 rounded-lg border border-gray-100 bg-gray-50 p-3">
          <p className="text-xs font-medium text-gray-700">Logged in. Which folders should janki keep?</p>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
            {folders.map((f) => (
              <label key={f.path} className="flex items-center gap-1.5 text-xs text-gray-700">
                <input type="checkbox" className="accent-sky-700" checked={chosen.includes(f.path)}
                  onChange={(e) => setChosen((c) => (e.target.checked ? [...c, f.path] : c.filter((x) => x !== f.path)))} />
                {f.path}{f.specialUse ? <span className="text-gray-400">{f.specialUse.replace('\\', ' ')}</span> : null}
              </label>
            ))}
          </div>
          <label className="mt-2 flex items-center gap-2 text-xs text-gray-600">
            Going back
            <input className="w-16 rounded border border-gray-200 px-1.5 py-0.5" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /> days
          </label>
          <button className={`${primary} mt-3`} disabled={!chosen.length || busy !== ''} onClick={save}>{busy === 'save' ? 'Saving and fetching mail…' : 'Save and fetch mail'}</button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <p className="mt-3 text-[11px] text-gray-400">The password is stored encrypted, and is only used to log in to this mailbox.</p>
    </section>
  )
}

// ── An account's settings ─────────────────────────────────────────────────────

/** Where replies go out from: worked out from the IMAP server, or set here. Same login as for reading. */
function SmtpLine({ a, busy, run }: { a: AccountView; busy: boolean; run: (work: () => Promise<unknown>) => Promise<void> }) {
  const [editing, setEditing] = useState(false)
  const [host, setHost] = useState(a.smtpHost)
  const [port, setPort] = useState(String(a.smtpPort))
  if (!editing) {
    return (
      <p className="text-xs text-gray-500">
        Sends through {a.smtpHost}:{a.smtpPort}{a.smtpSet ? '' : ' (worked out)'} ·{' '}
        <button className="text-sky-800 hover:underline" onClick={() => { setHost(a.smtpHost); setPort(String(a.smtpPort)); setEditing(true) }}>change</button>
      </p>
    )
  }
  return (
    <form className="mt-1 flex flex-wrap items-center gap-1.5 text-xs" onSubmit={(e) => { e.preventDefault(); void run(() => api(`accounts/${a.id}`, 'PATCH', { smtpHost: host, smtpPort: Number(port) })).then(() => setEditing(false)) }}>
      <span className="text-gray-500">SMTP</span>
      <input aria-label="SMTP server" className="w-44 rounded border border-gray-200 px-1.5 py-0.5" value={host} onChange={(e) => setHost(e.target.value)} placeholder="smtp.example.com" />
      <input aria-label="SMTP port" className="w-16 rounded border border-gray-200 px-1.5 py-0.5" value={port} onChange={(e) => setPort(e.target.value)} inputMode="numeric" />
      <button className={btn} disabled={busy}>Save</button>
      {a.smtpSet && <button type="button" className="text-gray-500 hover:underline" onClick={() => void run(() => api(`accounts/${a.id}`, 'PATCH', { smtpHost: '' })).then(() => setEditing(false))}>Work it out again</button>}
      <button type="button" className="text-gray-500 hover:underline" onClick={() => setEditing(false)}>Cancel</button>
      <span className="basis-full text-gray-400">465 is TLS from the start; 587 upgrades with STARTTLS. The login is the same as for reading.</span>
    </form>
  )
}

function AccountCard({ a, onChanged, onRemoved }: { a: AccountView; onChanged: () => Promise<void>; onRemoved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [folders, setFolders] = useState<FolderInfo[] | null>(null)
  const [password, setPassword] = useState('')
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await work()
      await onChanged()
    } catch (e) {
      setError(msg(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="rounded-lg border border-gray-200 bg-white p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium text-gray-900">{a.label}</span>
        <span className="text-xs text-gray-500">synced {ago(a.lastSyncAt)}</span>
      </div>
      <p className="text-xs text-gray-500">{a.address} · {a.folders.join(', ')} · last {a.syncDays} days</p>
      <SmtpLine a={a} busy={busy} run={run} />
      {a.lastError && <p className="mt-1 rounded bg-red-50 px-2 py-1 text-xs text-red-800">{a.lastError}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button className={btn} disabled={busy} onClick={() => run(() => api(`accounts/${a.id}/sync`, 'POST'))}>{busy ? 'Working…' : 'Sync now'}</button>
        <button className={btn} disabled={busy} onClick={() => run(async () => setFolders((await api<{ folders: FolderInfo[] }>(`accounts/${a.id}/folders`)).folders))}>Folders…</button>
        <button className="text-xs text-red-700 hover:underline" disabled={busy} onClick={() => {
          if (window.confirm(`Forget ${a.address} here? Nothing in the mailbox itself changes.`)) void (async () => { await api(`accounts/${a.id}`, 'DELETE'); await onRemoved() })()
        }}>Remove</button>
      </div>
      {folders && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {folders.map((f) => (
            <label key={f.path} className="flex items-center gap-1.5 text-xs text-gray-700">
              <input type="checkbox" className="accent-sky-700" checked={a.folders.includes(f.path)} disabled={busy}
                onChange={(e) => run(() => api(`accounts/${a.id}`, 'PATCH', { folders: e.target.checked ? [...a.folders, f.path] : a.folders.filter((x) => x !== f.path) }))} />
              {f.path}
            </label>
          ))}
        </div>
      )}
      <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (password) void run(async () => { await api(`accounts/${a.id}`, 'PATCH', { password }); setPassword('') }) }}>
        <input className="w-48 rounded-lg border border-gray-200 px-2 py-1 text-xs" type="password" autoComplete="new-password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className={btn} disabled={busy || !password}>Change</button>
      </form>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </li>
  )
}

// ── Reading one ───────────────────────────────────────────────────────────────

/** The email's HTML in a sandbox: no scripts, no forms, and remote images only when asked. */
function HtmlBody({ html, images }: { html: string; images: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: cid:${images ? ' https: http:' : ''}`
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>body{font-family:system-ui,sans-serif;font-size:14px;color:#111;margin:12px;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>${html}</body></html>`
  const fit = () => {
    const f = ref.current
    if (f?.contentDocument?.body) f.style.height = `${Math.max(200, f.contentDocument.documentElement.scrollHeight + 16)}px`
  }
  // allow-same-origin only so the height can be measured; with no allow-scripts the email can run nothing.
  return <iframe ref={ref} title="Email" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} onLoad={fit} className="w-full rounded-lg border border-gray-100 bg-white" />
}

/** An email's HTML as text: paragraphs, headings and list items on lines of their own. Parsed inert, never run. */
function htmlText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, style, head, title').forEach((n) => n.remove())
  doc.querySelectorAll('br').forEach((n) => n.replaceWith('\n'))
  doc.querySelectorAll('li').forEach((n) => n.prepend('• '))
  doc.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote').forEach((n) => n.append('\n'))
  return (doc.body.textContent ?? '')
    .split('\n').map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim()
}

const LINK = /(https?:\/\/[^\s<>"')\]]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g

/**
 * The email as text in the page itself, not in the sandbox: the browser's own
 * Translate page can reach it there, and it never runs or loads anything.
 */
function TextBody({ text }: { text: string }) {
  const parts = text.split(LINK)
  return (
    <div className="whitespace-pre-wrap break-words rounded-lg border border-gray-100 bg-white px-3 py-2.5 text-[15px] leading-relaxed text-gray-800">
      {parts.map((part, i) => i % 2 === 1
        ? <a key={i} href={part.includes('@') && !part.startsWith('http') ? `mailto:${part}` : part} target="_blank" rel="noopener noreferrer" className="text-sky-800 underline">{part}</a>
        : part)}
    </div>
  )
}

const VIEW_KEY = 'janki.mail.view'
// Senders whose remote images load without asking, kept in this browser.
const IMAGE_SENDERS_KEY = 'janki.mail.imageSenders'
const imageSenders = (): string[] => {
  try { return JSON.parse(localStorage.getItem(IMAGE_SENDERS_KEY) ?? '[]') } catch { return [] }
}
const setImageSender = (addr: string, on: boolean) => {
  const a = addr.toLowerCase()
  const next = imageSenders().filter((s) => s !== a).concat(on ? [a] : [])
  try { localStorage.setItem(IMAGE_SENDERS_KEY, JSON.stringify(next)) } catch { /* no storage */ }
}

/** Dealing with one email: a task, the host's inbox, archive, delete, keep; "always" makes it a rule. */
/** Lower-case, no accents, letters and digits only: for matching names loosely. */
const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/[^a-z0-9]+/g, ' ').trim()

/** The place this email most likely belongs to: a match word in the sender's domain first, then in the name or subject. */
export function guessPlace(places: ReferencePlace[], m: MessageView): ReferencePlace | undefined {
  const domain = fold((m.fromAddr ?? '').split('@')[1] ?? '')
  const rest = ` ${fold(`${m.fromName ?? ''} ${m.subject}`)} `
  const words = (p: ReferencePlace) => (p.match ?? []).map(fold).filter((w) => w.length >= 3)
  return places.find((p) => words(p).some((w) => domain.includes(w.replace(/ /g, '')) || (w.split(' ')[0].length >= 4 && domain.includes(w.split(' ')[0]))))
    ?? places.find((p) => words(p).some((w) => rest.includes(` ${w} `)))
}

/**
 * A row of places too many to scroll (jobs), searched by typing. It starts on
 * a guess from the sender; Enter picks the highlighted match, and File keeps
 * the email there and archives it.
 */
/** Keys Mail already uses, so a section row takes another letter of its name. */
const TAKEN_KEYS = new Set(['j', 'k', 'a', 'e', 'f', 'x', 'l', 'r', 't', 'u'])
const hotkeyFor = (name: string) => [...name.toLowerCase()].find((c) => /[a-z]/.test(c) && !TAKEN_KEYS.has(c)) ?? ''

export function SectionPicker({ name, hotkey, places, m, disabled, busy, onFile }: {
  name: string
  hotkey: string
  places: ReferencePlace[]
  m: MessageView
  disabled: boolean
  busy: boolean
  /** With a status only when it was changed from the place's own. */
  onFile: (place: string, status?: string) => void
}) {
  const [q, setQ] = useState('')
  /** A status chosen for one place; any other place shows its own. */
  const [chosen, setChosen] = useState({ for: '', to: '' })
  const [sel, setSel] = useState('')
  const [guessed, setGuessed] = useState(false)
  const [hi, setHi] = useState(0)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const g = guessPlace(places, m)
    setSel(g?.key ?? ''); setGuessed(!!g); setQ(''); setOpen(false)
  }, [m.id, places]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // A letter of the row's name that Mail does not use already focuses its search (o for Job).
    const key = hotkey
    const t = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (key && e.key === key && !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); box.current?.focus() }
    }
    window.addEventListener('keydown', t)
    return () => window.removeEventListener('keydown', t)
  }, [hotkey])
  const words = fold(q).split(' ').filter(Boolean)
  const found = places.filter((p) => { const l = fold(p.label); return words.every((w) => l.includes(w)) }).slice(0, 8)
  const picked = places.find((p) => p.key === sel)
  const status = chosen.for === sel && sel ? chosen.to : picked?.status ?? ''
  const file = () => { if (sel && !disabled) onFile(sel, status && status !== picked?.status ? status : undefined) }
  const moving = !!picked?.statuses && !!status && status !== picked.status
  const pick = (p: ReferencePlace) => { setSel(p.key); setGuessed(false); setQ(''); setOpen(false) }
  return (
    <form className="relative mt-2 flex flex-wrap items-center gap-1.5 border-t border-sky-100 pt-2" aria-label={`File with a ${name.toLowerCase()}`}
      onSubmit={(e) => { e.preventDefault(); file() }}>
      <span className="text-xs font-medium text-gray-700" title={`Keep the email with a ${name.toLowerCase()}, and archive it`}>{name}</span>
      {picked && (
        <span className="flex max-w-[22rem] items-center gap-1 rounded-full border border-sky-300 bg-white px-2 py-0.5 text-xs text-sky-900">
          <span className="truncate">{picked.label}</span>
          {guessed && <span className="shrink-0 text-gray-400">(from the sender)</span>}
          <button type="button" className="text-gray-400 hover:text-red-700" aria-label="Clear" onClick={() => { setSel(''); box.current?.focus() }}>×</button>
        </span>
      )}
      {picked?.statuses && (
        <select aria-label="Status" value={status} onChange={(e) => setChosen({ for: sel, to: e.target.value })}
          title={`Move the ${name.toLowerCase()} to another status as it is filed`}
          className={`rounded-lg border px-2 py-1 text-xs ${moving ? 'border-sky-600 bg-white font-medium text-sky-900' : 'border-gray-200 bg-white text-gray-600'}`}>
          {picked.statuses.map((s) => <option key={s.key} value={s.key}>{s.key === picked.status ? `${s.label} (now)` : `→ ${s.label}`}</option>)}
        </select>
      )}
      <input ref={box} aria-label={`Search ${name.toLowerCase()}s`} value={q} autoComplete="off"
        placeholder={picked ? 'or search another…' : `Search ${places.length} ${name.toLowerCase()}s… (${hotkey})`}
        onChange={(e) => { setQ(e.target.value); setHi(0); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, found.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)) }
          if (e.key === 'Escape') { setOpen(false); box.current?.blur() }
          // Here, not on the form: Enter does not submit a form whose button is disabled (nothing picked yet).
          if (e.key === 'Enter') { e.preventDefault(); if (open && q && found[hi]) pick(found[hi]); else file() }
        }}
        className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
      <button className={btn} disabled={disabled || !sel} title={`Keep it with the ${name.toLowerCase()}, and archive the email`}>{busy ? '…' : moving ? `File, now ${picked!.statuses!.find((x) => x.key === status)?.label ?? status}` : `File with ${name.toLowerCase()}`}</button>
      {open && (q || !picked) && (
        <ul role="listbox" className="absolute left-10 right-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg">
          {found.length === 0 && <li className="px-3 py-1.5 text-gray-500">No {name.toLowerCase()} matches “{q}”</li>}
          {found.map((p, i) => (
            <li key={p.key} role="option" aria-selected={i === hi}
              className={`cursor-pointer px-3 py-1.5 ${i === hi ? 'bg-sky-50 text-sky-900' : 'text-gray-700'}`}
              onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(p) }}>{p.label}</li>
          ))}
        </ul>
      )}
    </form>
  )
}

function ProcessBar({ m, targets, places, reading, onDecide }: {
  m: MessageView
  reading: boolean
  targets: { key: string; label: string }[]
  /** Where references can be filed; the first is the catch-all. Empty: the host keeps none. */
  places: ReferencePlace[]
  onDecide: (d: Decision, always: boolean) => Promise<void>
}) {
  const task = targets.find((t) => t.key === 'task') ?? targets[0]
  const others = targets.filter((t) => t !== task)
  const [title, setTitle] = useState(taskTitle(m.subject))
  const [hold, setHold] = useState('Now')
  const [day, setDay] = useState('')
  const [archive, setArchive] = useState(true)
  const [always, setAlways] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const titleBox = useRef<HTMLInputElement>(null)
  // Places with a section get a searchable row of their own; the rest are Reference's picker.
  const refPlaces = useMemo(() => places.filter((p) => !p.section), [places])
  const sections = useMemo(() => [...new Set(places.flatMap((p) => (p.section ? [p.section] : [])))], [places])
  const [place, setPlace] = useState(refPlaces[0]?.key ?? '')
  const [someday, setSomeday] = useState('')
  useEffect(() => { if (!place && refPlaces[0]) setPlace(refPlaces[0].key) }, [refPlaces, place])
  useEffect(() => { setTitle(taskTitle(m.subject)); setHold('Now'); setDay(''); setAlways(false); setError(''); setSomeday('') }, [m.id, m.subject])
  useEffect(() => {
    const t = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.key === 't' && !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); titleBox.current?.focus(); titleBox.current?.select() }
      if (e.key === 'r' && !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); fileRef.current?.() }
      if (e.key === 'l' && !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); readRef.current?.() }
    }
    window.addEventListener('keydown', t)
    return () => window.removeEventListener('keydown', t)
  }, [])
  const when = day || (HOLDS.find(([l]) => l === hold)?.[1]() ?? '')
  /** r: file it where the picker points, as the File button does. */
  const fileRef = useRef<(() => void) | null>(null)
  const run = async (key: string, d: Decision) => {
    setBusy(key)
    setError('')
    try {
      await onDecide(d, always)
    } catch (e) {
      setError(msg(e))
      setBusy('')
    }
  }
  fileRef.current = refPlaces.length && place && !busy ? () => void run('reference', { kind: 'reference', place, someday }) : null
  /** l: onto the reading list. */
  const readRef = useRef<(() => void) | null>(null)
  readRef.current = reading && !busy ? () => void run('read', { kind: 'read' }) : null
  return (
    <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50/60 p-3" aria-label="Process this email">
      {task && (
        <form className="flex flex-wrap items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void run('task', { kind: 'send', target: task.key, title, when, archive }) }}>
          <input ref={titleBox} aria-label="Task" className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
            value={title} onChange={(e) => setTitle(e.target.value)} />
          <button className={primary} disabled={busy !== '' || !title.trim()}>{busy === 'task' ? '…' : `${task.label} (t)`}</button>
          <div className="flex basis-full flex-wrap items-center gap-1.5 text-xs text-gray-600">
            <span>On the list</span>
            {HOLDS.map(([label]) => (
              <button type="button" key={label} onClick={() => { setHold(label); setDay('') }}
                className={`rounded-full border px-2 py-0.5 ${hold === label && !day ? 'border-sky-600 bg-white text-sky-900' : 'border-gray-200 text-gray-500 hover:border-gray-400'}`}>{label}</button>
            ))}
            <input type="date" aria-label="From a day" className="rounded border border-gray-200 px-1.5 py-0.5" value={day} min={isoDay(new Date())} onChange={(e) => setDay(e.target.value)} />
            <label className="ml-2 flex items-center gap-1"><input type="checkbox" className="accent-sky-700" checked={archive} onChange={(e) => setArchive(e.target.checked)} /> and archive the email</label>
          </div>
        </form>
      )}
      {sections.map((name) => (
        <SectionPicker key={name} name={name} hotkey={hotkeyFor(name)} m={m} places={places.filter((p) => p.section === name)}
          disabled={busy !== ''} busy={busy === `section:${name}`}
          onFile={(p, status) => void run(`section:${name}`, { kind: 'reference', place: p, status })} />
      ))}
      {refPlaces.length > 0 && (
        <form className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-sky-100 pt-2" aria-label="File as reference"
          onSubmit={(e) => { e.preventDefault(); void run('reference', { kind: 'reference', place, someday }) }}>
          <span className="text-xs font-medium text-gray-700" title="Something to keep and find again, not to do">Reference</span>
          <select aria-label="Where to file it" value={place} onChange={(e) => setPlace(e.target.value)}
            className="max-w-[16rem] rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm">
            {[...new Set(refPlaces.map((p) => p.group ?? ''))].map((g) => (
              <optgroup key={g} label={g || 'Not sure where'}>
                {refPlaces.filter((p) => (p.group ?? '') === g).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </optgroup>
            ))}
          </select>
          <input aria-label="Someday item (optional)" value={someday} onChange={(e) => setSomeday(e.target.value)}
            placeholder="+ someday: e.g. Book a guidance meeting"
            className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
          <button className={btn} disabled={busy !== '' || !place} title="Keep it there, and archive the email (r)">{busy === 'reference' ? '…' : 'File (r)'}</button>
        </form>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {reading && (
          <button className={btn} disabled={busy !== ''} onClick={() => run('read', { kind: 'read' })}
            title="Keep it to read in Reading, and delete it from the mailbox (l)">{busy === 'read' ? '…' : 'Read later (l)'}</button>
        )}
        {others.map((t) => (
          <button key={t.key} className={btn} disabled={busy !== ''} onClick={() => run(t.key, { kind: 'send', target: t.key, archive })}>{busy === t.key ? '…' : t.label}</button>
        ))}
        <button className={btn} disabled={busy !== ''} onClick={() => run('archive', { kind: 'archive' })} title="Archive (e)">{busy === 'archive' ? '…' : 'Archive'}</button>
        <button className={btn} disabled={busy !== ''} onClick={() => run('trash', { kind: 'trash' })} title="Delete (#)">{busy === 'trash' ? '…' : 'Delete'}</button>
        <button className={btn} disabled={busy !== ''} onClick={() => run('keep', { kind: 'keep' })} title="Leave it in the mailbox, dealt with">{busy === 'keep' ? '…' : 'Keep'}</button>
        {m.fromAddr && (
          <label className="ml-1 flex items-center gap-1 text-xs text-gray-600" title="A rule: new mail from this sender gets the same, as it arrives">
            <input type="checkbox" className="accent-sky-700" checked={always} onChange={(e) => setAlways(e.target.checked)} /> always for {m.fromAddr}
          </label>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  )
}

// ── Writing back ──────────────────────────────────────────────────────────────

const MODE_LABEL: Record<Mode, string> = { reply: 'Reply', all: 'Reply all', forward: 'Forward' }

const prefixed = (subject: string, p: 'Re' | 'Fwd') =>
  new RegExp(`^\\s*${p === 'Re' ? 're' : 'fwd?'}\\s*:`, 'i').test(subject) ? subject : `${p}: ${subject}`

const fromLine = (m: MessageView) => (m.fromName ? `${m.fromName} <${m.fromAddr}>` : m.fromAddr)

/** A new reply, reply to all, or forward of `m`, as Gmail would start it. `self`: my own addresses, left out of Cc. */
function startDraft(m: MessageView, mode: Mode, self: string[]): Draft {
  const text = (m.textBody?.trim() ? m.textBody : htmlText(m.htmlBody ?? '')).replace(/\s+$/, '')
  const when = m.sentAt ? new Date(m.sentAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''
  if (mode === 'forward') {
    const head = ['---------- Forwarded message ---------', `From: ${fromLine(m)}`, when && `Date: ${when}`, `Subject: ${m.subject}`, `To: ${m.toAddrs}`, m.ccAddrs && `Cc: ${m.ccAddrs}`].filter(Boolean).join('\n')
    return { mode, to: '', cc: '', subject: prefixed(m.subject, 'Fwd'), body: `\n\n${head}\n\n${text}\n`, archive: true }
  }
  const to = m.replyTo || fromLine(m)
  let cc = ''
  if (mode === 'all') {
    const skip = new Set([...self, ...splitAddrs(to).map(addrOf)].filter((x): x is string => !!x))
    const seen = new Set<string>()
    cc = splitAddrs(`${m.toAddrs}, ${m.ccAddrs}`).filter((p) => {
      const a = addrOf(p)
      if (!a || skip.has(a) || seen.has(a)) return false
      seen.add(a)
      return true
    }).join(', ')
  }
  const quoted = text.split('\n').map((l) => (l.startsWith('>') ? `>${l}` : `> ${l}`)).join('\n')
  return { mode, to, cc, subject: prefixed(m.subject, 'Re'), body: `\n\nOn ${when}, ${fromLine(m)} wrote:\n${quoted}\n`, archive: true }
}

/** Writing the reply. Ctrl+Enter sends; it waits a few seconds first, with Undo. */
function Composer({ m, initial, from, undoMs, onSend, onDiscard }: {
  m: MessageView
  initial: Draft
  from: string
  undoMs: number
  onSend: (d: Draft) => Promise<void>
  onDiscard: () => void
}) {
  const [d, setD] = useState(initial)
  const [showCc, setShowCc] = useState(!!initial.cc)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const body = useRef<HTMLTextAreaElement>(null)
  const toBox = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // A forward starts at who it goes to; a reply at the top of the text, above the quote.
    if (initial.mode === 'forward' && !initial.to) toBox.current?.focus()
    else { body.current?.focus(); body.current?.setSelectionRange(0, 0); body.current?.scrollTo(0, 0) }
  }, [initial])
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const send = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try { await onSend(d) } catch (e) { setError(msg(e)); setBusy(false) }
  }
  const field = 'min-w-0 flex-1 bg-transparent px-1 py-1 text-sm focus:outline-none'
  return (
    <form className="mb-4 rounded-xl border border-sky-300 bg-white shadow-sm" aria-label={MODE_LABEL[d.mode]}
      onSubmit={(e) => { e.preventDefault(); void send() }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send() }
        if (e.key === 'Escape') { e.preventDefault(); if (d === initial || window.confirm('Discard this reply?')) onDiscard() }
      }}>
      <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-1.5 text-xs text-gray-500">
        <span className="font-medium text-gray-800">{MODE_LABEL[d.mode]}</span>
        <span className="truncate">from {from}</span>
        {!showCc && <button type="button" className="ml-auto hover:text-gray-900" onClick={() => setShowCc(true)}>Cc</button>}
      </div>
      <label className="flex items-center gap-2 border-b border-gray-100 px-3"><span className="w-12 text-xs text-gray-500">To</span>
        <input ref={toBox} aria-label="To" className={field} value={d.to} onChange={(e) => set({ to: e.target.value })} placeholder="name@example.com, …" />
      </label>
      {showCc && (
        <label className="flex items-center gap-2 border-b border-gray-100 px-3"><span className="w-12 text-xs text-gray-500">Cc</span>
          <input aria-label="Cc" className={field} value={d.cc} onChange={(e) => set({ cc: e.target.value })} />
        </label>
      )}
      <label className="flex items-center gap-2 border-b border-gray-100 px-3"><span className="w-12 text-xs text-gray-500">Subject</span>
        <input aria-label="Subject" className={field} value={d.subject} onChange={(e) => set({ subject: e.target.value })} />
      </label>
      <textarea ref={body} aria-label="Message" rows={12} value={d.body} onChange={(e) => set({ body: e.target.value })}
        className="block w-full resize-y px-3 py-2 font-sans text-[15px] leading-relaxed text-gray-900 focus:outline-none" />
      <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 px-3 py-2">
        <button className={primary} disabled={busy || !d.to.trim()}>{busy ? '…' : 'Send'}</button>
        <span className="text-xs text-gray-500">Ctrl+Enter · waits {Math.round(undoMs / 1000)} s, so you can undo</span>
        {m.id && (
          <label className="flex items-center gap-1 text-xs text-gray-600">
            <input type="checkbox" className="accent-sky-700" checked={d.archive} onChange={(e) => set({ archive: e.target.checked })} /> then archive the email
          </label>
        )}
        <button type="button" className="ml-auto text-xs text-gray-500 hover:text-red-700" onClick={() => { if (d === initial || window.confirm('Discard this reply?')) onDiscard() }}>Discard</button>
      </div>
      {error && <p className="px-3 pb-2 text-xs text-red-700">{error}</p>}
    </form>
  )
}

function Reader({ id, targets, places, reading, self, undoMs, restore, onSend, onAction, onDecide, onClose }: {
  id: string
  reading: boolean
  /** My own addresses: left out of a reply to all. */
  self: { accountId: string; address: string }[]
  undoMs: number
  /** A reply to bring back (undone, or not sent), for this email. */
  restore: Draft | null
  onSend: (m: MessageView, d: Draft) => Promise<void>
  targets: { key: string; label: string }[]
  places: ReferencePlace[]
  onAction: (action: 'unseen') => Promise<void>
  onDecide: (d: Decision, always: boolean) => Promise<void>
  onClose: () => void
}) {
  const [m, setM] = useState<MessageView | null>(null)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  useEffect(() => setDraft(restore), [id, restore])
  const [images, setImages] = useState(false)
  // As sent (HTML) or as text; text is the one the browser can translate. The choice is remembered.
  const [asText, setAsText] = useState(false)
  useEffect(() => { try { setAsText(localStorage.getItem(VIEW_KEY) === 'text') } catch { /* no storage */ } }, [])
  // Asking for images while in Text shows this one message as sent; the remembered choice stays.
  const [sentHere, setSentHere] = useState(false)
  const [trusted, setTrusted] = useState(false)
  const view = (text: boolean) => { setSentHere(false); setAsText(text); try { localStorage.setItem(VIEW_KEY, text ? 'text' : 'html') } catch { /* no storage */ } }
  useEffect(() => {
    setM(null)
    setImages(false)
    setSentHere(false)
    setTrusted(false)
    setError('')
    api<MessageView>(`messages/${id}`).then((v) => {
      const t = imageSenders().includes(v.fromAddr.toLowerCase())
      setTrusted(t)
      setImages(t)
      setM(v)
    }).catch((e) => setError(msg(e)))
  }, [id])
  const showImages = () => { setImages(true); setSentHere(true) }
  const trust = (on: boolean) => {
    if (!m) return
    setImageSender(m.fromAddr, on)
    setTrusted(on)
    if (on) showImages()
    else setImages(false)
  }
  const text = asText && !sentHere
  const write = useCallback((mode: Mode) => { if (m) setDraft(startDraft(m, mode, self.map((s) => s.address.toLowerCase()))) }, [m, self])
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable || e.metaKey || e.ctrlKey || e.altKey || draft) return
      if (e.key === 'a') { e.preventDefault(); write('reply') }
      else if (e.key === 'A') { e.preventDefault(); write('all') }
      else if (e.key === 'f') { e.preventDefault(); write('forward') }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [write, draft])
  if (error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>
  if (!m) return <p className="text-sm text-gray-400">Opening…</p>
  const hasRemote = Boolean(m.htmlBody && /<img[^>]+src=["']?https?:/i.test(m.htmlBody))
  return (
    <article>
      {draft
        ? <Composer key={`${m.id}-${draft.mode}`} m={m} initial={draft} undoMs={undoMs} onDiscard={() => setDraft(null)}
            from={self.find((s) => s.accountId === m.accountId)?.address ?? ''}
            onSend={async (d) => { await onSend(m, d); setDraft(null) }} />
        : <ProcessBar m={m} targets={targets} places={places} reading={reading} onDecide={onDecide} />}
      <div className="mb-2 flex items-center gap-3">
        {!draft && (
          <span className="flex gap-1.5">
            <button className={btn} onClick={() => write('reply')} title="Reply (a)">Reply</button>
            <button className={btn} onClick={() => write('all')} title="Reply all (A)">Reply all</button>
            <button className={btn} onClick={() => write('forward')} title="Forward (f)">Forward</button>
          </span>
        )}
        <button className="text-xs text-gray-500 hover:text-gray-800" onClick={() => void onAction('unseen').catch((e) => setError(msg(e)))} title="Mark unread (u)">Mark unread</button>
        <button className="ml-auto text-xs text-gray-500 hover:text-gray-800 lg:hidden" onClick={onClose}>← Back</button>
      </div>
      <h2 className="text-lg font-semibold text-gray-900 break-words">{m.subject || '(no subject)'}</h2>
      <p className="mt-1 text-sm text-gray-700 break-words">
        <b>{m.fromName || m.fromAddr}</b>{m.fromName && <span className="text-gray-500"> &lt;{m.fromAddr}&gt;</span>}
      </p>
      <p className="text-xs text-gray-500 break-words">to {m.toAddrs || '—'}{m.ccAddrs ? ` · cc ${m.ccAddrs}` : ''} · {m.sentAt ? new Date(m.sentAt).toLocaleString() : ''}</p>
      {hasRemote && (
        <p className="mt-2 flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-1.5 text-xs text-gray-600">
          {!images ? 'Remote images are off, so the sender does not learn you opened it.'
            : text ? 'Images are on; choose As sent to see them.' : 'Showing images.'}
          {(!images || text) && <button className="text-sky-800 hover:underline" onClick={showImages}>Show images</button>}
          <label className="ml-auto flex items-center gap-1">
            <input type="checkbox" checked={trusted} onChange={(e) => trust(e.target.checked)} />
            always for {m.fromAddr}
          </label>
        </p>
      )}
      {m.htmlBody && (
        <div className="mt-3 flex items-center gap-1 text-xs" role="group" aria-label="Show as">
          <button onClick={() => view(false)} className={`rounded px-2 py-0.5 ${!text ? 'bg-gray-200 text-gray-900' : 'text-gray-500 hover:bg-gray-100'}`}>As sent</button>
          <button onClick={() => view(true)} className={`rounded px-2 py-0.5 ${text ? 'bg-gray-200 text-gray-900' : 'text-gray-500 hover:bg-gray-100'}`}>Text</button>
          <span className="ml-1 text-gray-400">{text ? "the browser's Translate page works on this" : 'choose Text to translate it'}</span>
        </div>
      )}
      <div className="mt-2">
        {m.htmlBody && !text
          ? <HtmlBody key={`${m.id}-${images}`} html={m.htmlBody} images={images} />
          : <TextBody text={m.textBody?.trim() ? m.textBody : htmlText(m.htmlBody ?? '')} />}
      </div>
    </article>
  )
}

const actionName = (a: string, targets: { key: string; label: string }[]) =>
  a.startsWith('send:') ? (targets.find((t) => `send:${t.key}` === a)?.label ?? a)
    : a.startsWith('reference:') ? 'File as reference'
      : a === 'trash' ? 'Delete' : a === 'read' ? 'Read later, and delete' : a[0].toUpperCase() + a.slice(1)

/** The rules that pre-process new mail, and a way to add one by hand. */
function Rules({ rules, targets, reading, onChanged }: { rules: RuleView[]; targets: { key: string; label: string }[]; reading: boolean; onChanged: (r: RuleView[]) => void }) {
  const [from, setFrom] = useState('')
  const [subject, setSubject] = useState('')
  const [action, setAction] = useState(targets[0] ? `send:${targets[0].key}` : 'archive')
  const [error, setError] = useState('')
  const actions = [...targets.map((t) => [`send:${t.key}`, t.label] as const), ...(reading ? [['read', 'Read later'] as const] : []), ['archive', 'Archive'] as const, ['trash', 'Delete'] as const, ['keep', 'Keep'] as const]
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-3">
      <h3 className="text-sm font-medium text-gray-900">Rules for new mail</h3>
      <p className="text-xs text-gray-500">Each sync ends by running these over mail still to process. The first that fits is done.</p>
      {reading && <p className="mt-1 text-xs text-gray-500">Mail sent to your address with <b>+read</b> (you+read@gmail.com) goes straight to Reading, and is deleted from the mailbox.</p>}
      <ul className="mt-2 space-y-1">
        {rules.length === 0 && <li className="text-xs text-gray-400">None yet. Tick “always” when processing an email to make one.</li>}
        {rules.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 text-xs text-gray-700">
            <span>{[r.fromMatch && `from “${r.fromMatch}”`, r.subjectMatch && `subject has “${r.subjectMatch}”`].filter(Boolean).join(' and ')}</span>
            <span className="text-gray-400">→</span>
            <b>{actionName(r.action, targets)}{r.action.startsWith('send:') && r.archive ? ', and archive' : ''}</b>
            <span className="text-gray-400">done {r.applied}×</span>
            <button className="text-red-700 hover:underline" onClick={async () => onChanged((await api<{ rules: RuleView[] }>(`rules/${r.id}`, 'DELETE')).rules)}>remove</button>
          </li>
        ))}
      </ul>
      <form className="mt-2 flex flex-wrap items-center gap-1.5" onSubmit={async (e) => {
        e.preventDefault()
        setError('')
        try {
          onChanged((await api<{ rules: RuleView[] }>('rules', 'POST', { fromMatch: from, subjectMatch: subject, action })).rules)
          setFrom(''); setSubject('')
        } catch (err) { setError(msg(err)) }
      }}>
        <input className="w-40 rounded border border-gray-200 px-2 py-0.5 text-xs" placeholder="from (part of address)" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input className="w-40 rounded border border-gray-200 px-2 py-0.5 text-xs" placeholder="subject has" value={subject} onChange={(e) => setSubject(e.target.value)} />
        <select className="rounded border border-gray-200 px-1.5 py-0.5 text-xs" value={action} onChange={(e) => setAction(e.target.value)}>
          {actions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button className={btn} disabled={!from.trim() && !subject.trim()}>Add rule</button>
        {error && <span className="text-xs text-red-700">{error}</span>}
      </form>
    </section>
  )
}

// ── The page ──────────────────────────────────────────────────────────────────

export function MailApp({ accounts: initialAccounts, messages: initialMessages, rules: initialRules, waiting: initialWaiting, providers, targets, reading = false, undoMs }: MailAppProps) {
  const [accounts, setAccounts] = useState(initialAccounts)
  const [list, setList] = useState(initialMessages)
  const [rules, setRules] = useState(initialRules)
  const [waiting, setWaiting] = useState(initialWaiting)
  // To process (the default) or all mail.
  const [todo, setTodo] = useState(true)
  const [q, setQ] = useState('')
  const [unread, setUnread] = useState(false)
  const [account, setAccount] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [settings, setSettings] = useState(initialAccounts.length === 0)
  const [adding, setAdding] = useState(initialAccounts.length === 0)
  const [syncing, setSyncing] = useState(false)
  const [flash, setFlash] = useState('')
  const [more, setMore] = useState(initialMessages.length >= 50)
  const search = useRef<HTMLInputElement>(null)
  /** Ticked in the list, for doing the same to many at once. */
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const lastPicked = useRef<number | null>(null)
  const [bulkBusy, setBulkBusy] = useState('')
  const [places, setPlaces] = useState<ReferencePlace[]>([])
  /** The reply waiting to go (or just gone), and what to bring back if it is undone or fails. */
  const [pending, setPending] = useState<{ box: Outbox; draft: Draft; messageId: string; to: string } | null>(null)
  const [restore, setRestore] = useState<{ messageId: string; draft: Draft } | null>(null)
  const [tick, setTick] = useState(0)
  const self = useMemo(() => accounts.map((a) => ({ accountId: a.id, address: a.address })), [accounts])
  useEffect(() => { api<{ places: ReferencePlace[] }>('reference/places').then((r) => setPlaces(r.places)).catch(() => setPlaces([])) }, [])

  const query = useCallback((before?: string) => {
    const p = new URLSearchParams()
    if (q.trim()) p.set('q', q.trim())
    if (unread) p.set('unread', '1')
    if (todo) p.set('todo', '1')
    if (account) p.set('account', account)
    if (before) p.set('before', before)
    return `messages?${p}`
  }, [q, unread, todo, account])

  const reload = useCallback(async () => {
    const r = await api<{ messages: MessageSummary[]; waiting: number }>(query())
    setList(r.messages)
    setWaiting(r.waiting)
    setMore(r.messages.length >= 50)
  }, [query])

  useEffect(() => {
    const t = setTimeout(() => void reload().catch(() => undefined), 200)
    return () => clearTimeout(t)
  }, [reload])

  const reloadAccounts = async () => setAccounts((await api<{ accounts: AccountView[] }>('state')).accounts)

  const syncAll = async () => {
    setSyncing(true)
    setFlash('')
    try {
      let added = 0
      let ruled = 0
      for (const a of accounts) {
        const r = await api<{ added: number; ruled: number }>(`accounts/${a.id}/sync`, 'POST')
        added += r.added
        ruled += r.ruled
      }
      setFlash([added ? `${added} new` : 'Nothing new', ruled ? `${ruled} handled by rules` : ''].filter(Boolean).join(', '))
      await Promise.all([reload(), reloadAccounts()])
    } catch (e) {
      setFlash(msg(e))
    } finally {
      setSyncing(false)
    }
  }

  const index = useMemo(() => list.findIndex((m) => m.id === open), [list, open])

  /** Off the list (dealt with, or gone from the mailbox): open the next one, as Gmail does. */
  const advance = useCallback((id: string) => {
    const i = list.findIndex((m) => m.id === id)
    const next = list[i + 1] ?? list[i - 1] ?? null
    setList((l) => l.filter((m) => m.id !== id))
    setOpen(next?.id ?? null)
  }, [list])

  const decide = useCallback(async (id: string, d: Decision, always = false) => {
    const r = await api<{ said: string; ruled: number }>(`messages/${id}/process`, 'POST', { decision: d, always })
    // Kept mail stays in "All mail"; everything else has left the mailbox's inbox.
    if (todo || d.kind !== 'keep') advance(id)
    setWaiting((n) => Math.max(0, n - 1 - r.ruled))
    // A host showing a count elsewhere (janki's top bar) can listen for this.
    window.dispatchEvent(new Event('janki:counts'))
    setFlash(r.ruled ? `${r.said}. The rule did ${r.ruled} more.` : r.said)
    if (always) { setRules((await api<{ rules: RuleView[] }>('rules')).rules); if (r.ruled) await reload() }
  }, [advance, todo, reload])

  /** Queues a reply. It goes after the undo window; archiving it (if asked) happens once it has gone. */
  const sendReply = useCallback(async (m: MessageView, d: Draft) => {
    const box = await api<Outbox>(`messages/${m.id}/reply`, 'POST', d)
    setRestore(null)
    setPending({ box, draft: d, messageId: m.id, to: splitAddrs(d.to).map((p) => p.replace(/\s*<.*>$/, '').replace(/"/g, '')).join(', ') })
    setFlash('')
    if (d.archive) {
      advance(m.id)
      setWaiting((n) => Math.max(0, n - 1))
    }
  }, [advance])

  /** Brings a reply back to edit: after Undo, or when it could not be sent. */
  const bringBack = useCallback((messageId: string, draft: Draft) => {
    setRestore({ messageId, draft })
    setOpen(messageId)
    void reload().catch(() => undefined)
  }, [reload])

  const undo = useCallback(async () => {
    if (!pending) return
    try {
      await api<Outbox>(`outbox/${pending.box.id}`, 'DELETE')
      bringBack(pending.messageId, pending.draft)
      setPending(null)
      setFlash('Undone: not sent')
    } catch (e) {
      setFlash(msg(e))
    }
  }, [pending, bringBack])

  // The countdown, then how it went.
  useEffect(() => {
    if (!pending || pending.box.state === 'sent' || pending.box.state === 'failed' || pending.box.state === 'undone') return
    const t = setInterval(async () => {
      setTick((n) => n + 1)
      if (Date.now() < new Date(pending.box.sendAt).getTime() + 500) return
      try {
        const box = await api<Outbox>(`outbox/${pending.box.id}`)
        if (box.state !== pending.box.state) setPending((p) => (p && p.box.id === box.id ? { ...p, box } : p))
        if (box.state === 'sent') window.dispatchEvent(new Event('janki:counts'))
      } catch { /* try again */ }
    }, 1000)
    return () => clearInterval(t)
  }, [pending])
  // "Sent" fades after a few seconds.
  useEffect(() => {
    if (pending?.box.state !== 'sent') return
    const t = setTimeout(() => setPending((p) => (p?.box.state === 'sent' ? null : p)), 5000)
    return () => clearTimeout(t)
  }, [pending])
  const left = pending ? Math.max(0, Math.ceil((new Date(pending.box.sendAt).getTime() - Date.now()) / 1000)) : 0
  void tick

  const act = useCallback(async (id: string, action: 'unseen') => {
    await api(`messages/${id}/${action}`, 'POST')
    setList((l) => l.map((m) => (m.id === id ? { ...m, seen: false } : m)))
    setOpen(null)
  }, [])

  /** Tick or untick one; shift-click ticks everything between it and the last one ticked. */
  const pick = useCallback((i: number, range: boolean) => {
    setPicked((s) => {
      const next = new Set(s)
      const id = list[i]?.id
      if (!id) return s
      const on = !s.has(id)
      if (range && lastPicked.current !== null) {
        const [a, b] = [Math.min(lastPicked.current, i), Math.max(lastPicked.current, i)]
        for (let k = a; k <= b; k++) next.add(list[k].id)
      } else if (on) next.add(id)
      else next.delete(id)
      return next
    })
    lastPicked.current = i
  }, [list])
  // A new list (another search, view or mailbox) starts with nothing ticked.
  useEffect(() => { setPicked(new Set()); lastPicked.current = null }, [q, unread, todo, account])

  /** The same to every ticked email, or to one from its row. */
  const bulk = useCallback(async (ids: string[], kind: 'archive' | 'trash' | 'keep' | 'read' | 'seen') => {
    if (!ids.length) return
    setBulkBusy(kind)
    setFlash('')
    try {
      const r = await api<{ done: string[]; failed: { id: string; error: string }[] }>('messages/bulk', 'POST', { ids, kind })
      const done = new Set(r.done)
      if (kind === 'seen') setList((l) => l.map((m) => (done.has(m.id) ? { ...m, seen: true } : m)))
      else if (todo || kind !== 'keep') {
        setList((l) => l.filter((m) => !done.has(m.id)))
        if (open && done.has(open)) setOpen(null)
      }
      setPicked((s) => new Set([...s].filter((id) => !done.has(id))))
      if (kind !== 'seen') setWaiting((n) => Math.max(0, n - r.done.length))
      window.dispatchEvent(new Event('janki:counts'))
      const word = { archive: 'Archived', trash: 'Deleted', keep: 'Kept', read: 'To Reading', seen: 'Marked read' }[kind]
      setFlash(`${word} ${r.done.length}${r.failed.length ? `; ${r.failed.length} failed: ${r.failed[0].error}` : ''}`)
    } catch (e) {
      setFlash(msg(e))
    } finally {
      setBulkBusy('')
    }
  }, [todo, open])

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '/') { e.preventDefault(); search.current?.focus() }
      else if (e.key === 'j') setOpen(list[Math.min(list.length - 1, index + 1)]?.id ?? null)
      else if (e.key === 'k') setOpen(list[Math.max(0, index - 1)]?.id ?? null)
      else if (open && e.key === 'e') void decide(open, { kind: 'archive' }).catch((err) => setFlash(msg(err)))
      else if (open && e.key === '#') void decide(open, { kind: 'trash' }).catch((err) => setFlash(msg(err)))
      else if (open && e.key === 'u') void act(open, 'unseen').catch((err) => setFlash(msg(err)))
      else if (open && e.key === 'x' && index >= 0) pick(index, false)
      else if (e.key === 'Escape') setOpen(null)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [list, index, open, act, decide, pick])

  const loadMore = async () => {
    const last = list[list.length - 1]
    if (!last?.sentAt) return
    const r = await api<{ messages: MessageSummary[] }>(query(last.sentAt))
    setList((l) => [...l, ...r.messages])
    setMore(r.messages.length >= 50)
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Mail</h1>
        {accounts.length > 0 && (
          <>
            <div className="inline-flex rounded-lg border border-gray-200 p-0.5 text-sm">
              <button onClick={() => { setTodo(true); setOpen(null) }} className={`rounded-md px-2.5 py-0.5 ${todo ? 'bg-sky-700 text-white' : 'text-gray-600 hover:text-gray-900'}`}>To process{waiting ? ` (${waiting})` : ''}</button>
              <button onClick={() => { setTodo(false); setOpen(null) }} className={`rounded-md px-2.5 py-0.5 ${!todo ? 'bg-sky-700 text-white' : 'text-gray-600 hover:text-gray-900'}`}>All mail</button>
            </div>
            <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search mail…  ( / )" aria-label="Search mail"
              className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 sm:max-w-md" />
            <label className="flex items-center gap-1.5 text-xs text-gray-600">
              <input type="checkbox" className="accent-sky-700" checked={unread} onChange={(e) => setUnread(e.target.checked)} /> Unread
            </label>
            {accounts.length > 1 && (
              <select className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs" value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Mailbox">
                <option value="">All mailboxes</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            )}
            <button className={btn} disabled={syncing} onClick={syncAll}>{syncing ? 'Syncing…' : 'Sync'}</button>
          </>
        )}
        <button className="text-xs text-sky-800 hover:underline" onClick={() => setSettings((s) => !s)}>{settings ? 'Hide mailboxes' : 'Mailboxes'}</button>
        {flash && <span role="status" className="text-xs text-gray-600">{flash}</span>}
      </div>

      {settings && (
        <div className="mb-5 space-y-3">
          {accounts.length > 0 && (
            <ul className="grid gap-2 md:grid-cols-2">
              {accounts.map((a) => (
                <AccountCard key={a.id} a={a} onChanged={async () => { await reloadAccounts(); await reload() }}
                  onRemoved={async () => { await reloadAccounts(); await reload() }} />
              ))}
            </ul>
          )}
          {accounts.length > 0 && <Rules rules={rules} targets={targets} reading={reading} onChanged={setRules} />}
          {adding
            ? <AddAccount providers={providers} onCancel={accounts.length ? () => setAdding(false) : undefined}
                onAdded={async () => { setAdding(false); setSettings(false); await reloadAccounts(); await reload() }} />
            : <button className="text-sm text-sky-800 hover:underline" onClick={() => setAdding(true)}>+ Add a mailbox</button>}
        </div>
      )}

      {accounts.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className={open ? 'hidden lg:block' : ''}>
            {list.length === 0 && <p className="text-sm text-gray-500">{q ? `Nothing matches “${q}”.` : todo ? 'Inbox zero: nothing to process.' : 'No mail here yet. Sync to fetch it.'}</p>}
            {list.length > 0 && (
              <div className={`mb-2 flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${picked.size ? 'bg-sky-50 text-sky-950' : 'text-gray-500'}`}>
                <input type="checkbox" className="accent-sky-700" aria-label="Tick all"
                  checked={picked.size > 0 && picked.size === list.length}
                  ref={(el) => { if (el) el.indeterminate = picked.size > 0 && picked.size < list.length }}
                  onChange={() => setPicked(picked.size === list.length ? new Set() : new Set(list.map((m) => m.id)))} />
                {picked.size === 0
                  ? <span>Tick to deal with many at once · shift-click for a range · x ticks the open one</span>
                  : (
                    <>
                      <span className="font-medium">{picked.size} ticked</span>
                      {reading && <button className={`${iconBtn} hover:text-amber-700`} disabled={bulkBusy !== ''} onClick={() => void bulk([...picked], 'read')} title="Read later: to Reading, and deleted from the mailbox" aria-label="Read later">{bulkBusy === 'read' ? '…' : <Icon name="read" />}</button>}
                      <button className={iconBtn} disabled={bulkBusy !== ''} onClick={() => void bulk([...picked], 'archive')} title="Archive" aria-label="Archive">{bulkBusy === 'archive' ? '…' : <Icon name="archive" />}</button>
                      <button className={`${iconBtn} hover:text-red-700`} disabled={bulkBusy !== ''} title="Delete (to the mailbox's Trash)" aria-label="Delete"
                        onClick={() => { if (window.confirm(`Delete ${picked.size} email${picked.size === 1 ? '' : 's'}? They go to the mailbox's Trash.`)) void bulk([...picked], 'trash') }}>{bulkBusy === 'trash' ? '…' : <Icon name="trash" />}</button>
                      <button className={iconBtn} disabled={bulkBusy !== ''} onClick={() => void bulk([...picked], 'seen')} title="Mark read" aria-label="Mark read">{bulkBusy === 'seen' ? '…' : <Icon name="seen" />}</button>
                      {todo && <button className={iconBtn} disabled={bulkBusy !== ''} onClick={() => void bulk([...picked], 'keep')} title="Keep: leave them in the mailbox, dealt with" aria-label="Keep">{bulkBusy === 'keep' ? '…' : <Icon name="keep" />}</button>}
                      <button className="ml-auto text-gray-500 hover:underline" onClick={() => setPicked(new Set())}>Clear</button>
                    </>
                  )}
              </div>
            )}
            <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
              {list.map((m, i) => (
                <li key={m.id} className={`group relative flex items-stretch ${picked.has(m.id) ? 'bg-sky-50/70' : ''}`}>
                  <label className="flex shrink-0 cursor-pointer items-start pl-3 pt-2.5" onClick={(e) => { e.preventDefault(); pick(i, e.shiftKey) }}>
                    <input type="checkbox" readOnly checked={picked.has(m.id)} className="pointer-events-none accent-sky-700" aria-label={`Tick ${m.subject || 'email'}`} />
                  </label>
                  <button onClick={() => setOpen(m.id)}
                    className={`block min-w-0 flex-1 px-3 py-2 text-left hover:bg-sky-50 ${open === m.id ? 'bg-sky-50' : ''}`}>
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={`truncate text-sm ${m.seen ? 'text-gray-700' : 'font-semibold text-gray-900'}`}>{m.fromName || m.fromAddr}</span>
                      <span className="shrink-0 text-xs text-gray-500">{shortDate(m.sentAt)}</span>
                    </span>
                    <span className={`block truncate text-sm ${m.seen ? 'text-gray-600' : 'font-medium text-gray-900'}`}>{m.subject || '(no subject)'}</span>
                    <span className="block truncate text-xs text-gray-400">{m.snippet}</span>
                  </button>
                  <span className="absolute right-2 top-1/2 hidden -translate-y-1/2 gap-1 rounded-lg bg-white/95 p-0.5 shadow-sm ring-1 ring-gray-200 group-hover:flex group-focus-within:flex">
                    {reading && (
                      <button className="inline-flex h-7 w-7 items-center justify-center rounded text-gray-600 hover:bg-amber-50 hover:text-amber-800 disabled:opacity-40" disabled={bulkBusy !== ''}
                        onClick={() => void bulk([m.id], 'read')} title="Read later: to Reading, and deleted from the mailbox" aria-label="Read later"><Icon name="read" /></button>
                    )}
                    <button className="inline-flex h-7 w-7 items-center justify-center rounded text-gray-600 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40" disabled={bulkBusy !== ''}
                      onClick={() => void bulk([m.id], 'archive')} title="Archive" aria-label="Archive"><Icon name="archive" /></button>
                    <button className="inline-flex h-7 w-7 items-center justify-center rounded text-gray-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-40" disabled={bulkBusy !== ''}
                      onClick={() => void bulk([m.id], 'trash')} title="Delete (to the mailbox's Trash)" aria-label="Delete"><Icon name="trash" /></button>
                  </span>
                </li>
              ))}
            </ul>
            {more && <button className="mt-2 text-xs text-sky-800 hover:underline" onClick={loadMore}>Older…</button>}
          </div>
          <div className={open ? '' : 'hidden lg:block'}>
            {open
              ? <Reader id={open} targets={targets} places={places} reading={reading} self={self} undoMs={undoMs}
                  restore={restore?.messageId === open ? restore.draft : null} onSend={sendReply} onClose={() => setOpen(null)} onAction={(a) => act(open, a)} onDecide={(d, always) => decide(open, d, always)} />
              : <p className="text-sm text-gray-400">{todo && list.length ? 'Open the first one and deal with it: a task, archive, delete or keep. ' : ''}Keys: j / k to move, a reply, A reply all, f forward, t task{reading ? ', l read later' : ''}, e archive, # delete, u unread, x tick, / search.</p>}
          </div>
        </div>
      )}

      {pending && (
        <div role="status" className="fixed bottom-4 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl bg-gray-900 px-4 py-2.5 text-sm text-white shadow-lg">
          {pending.box.state === 'waiting' && (
            <>
              <span className="truncate">Sending to {pending.to || 'them'} in {left} s</span>
              <button className="shrink-0 font-semibold text-sky-300 hover:text-sky-200" onClick={() => void undo()}>Undo</button>
            </>
          )}
          {pending.box.state === 'sending' && <span>Sending…</span>}
          {pending.box.state === 'sent' && <span>Sent.</span>}
          {pending.box.state === 'failed' && (
            <>
              <span className="text-red-200">Not sent: {pending.box.error}</span>
              <button className="shrink-0 font-semibold text-sky-300 hover:text-sky-200" onClick={() => { bringBack(pending.messageId, pending.draft); setPending(null) }}>Edit</button>
              <button className="shrink-0 text-gray-400 hover:text-white" aria-label="Close" onClick={() => setPending(null)}>✕</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
