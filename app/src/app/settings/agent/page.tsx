'use client'

import { useCallback, useEffect, useState } from 'react'

type TokenInfo = { id: string; name: string; prefix: string; scopes: string[]; createdAt: string; lastUsedAt: string | null }
type ScopeInfo = { key: string; label: string }

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'never'

export default function AgentAccessPage() {
  const [tokens, setTokens] = useState<TokenInfo[] | null>(null)
  const [scopes, setScopes] = useState<ScopeInfo[]>([])
  const [name, setName] = useState('Laptop Claude Code')
  const [picked, setPicked] = useState<string[]>(['chains', 'bills'])
  const [made, setMade] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/settings/agent-tokens')
    const json = await res.json()
    if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`)
    setTokens(json.tokens)
    setScopes(json.scopes)
  }, [])

  useEffect(() => { load().catch((e) => setError((e as Error).message)) }, [load])

  async function create() {
    setBusy(true)
    setError(null)
    setCopied(false)
    try {
      const res = await fetch('/api/settings/agent-tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, scopes: picked }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`)
      setMade(json.token)
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function revoke(t: TokenInfo) {
    if (!confirm(`Revoke “${t.name}”? Anything using it stops working at once.`)) return
    setError(null)
    const res = await fetch(`/api/settings/agent-tokens?id=${encodeURIComponent(t.id)}`, { method: 'DELETE' })
    if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? 'Could not revoke it')
    await load().catch(() => {})
  }

  async function copy() {
    if (!made) return
    try {
      await navigator.clipboard.writeText(made)
      setCopied(true)
    } catch {
      setError('Could not copy: select the token and copy it by hand')
    }
  }

  return (
    <div className="max-w-xl mx-auto px-6 py-8">
      <h1 className="text-xl font-semibold text-gray-900">Agent access</h1>
      <p className="mt-1 text-sm text-gray-500">
        A token lets Claude Code on your laptop work in janki as you, only in the parts you tick: reading your projects,
        adding and ticking steps, adding bills. It never reaches mail, money accounts or anything else.
      </p>

      {error && <p className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      {made ? (
        <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
          <p className="font-medium text-amber-950">Your new token. It is shown this once.</p>
          <p className="mt-2 break-all rounded bg-white px-3 py-2 font-mono text-xs text-gray-900">{made}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button onClick={() => void copy()} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button onClick={() => setMade(null)} className="text-sm text-gray-600 hover:text-gray-900">Done, hide it</button>
          </div>
          <p className="mt-3 text-amber-950">On the laptop, in the janki folder, run this and paste the token when it asks:</p>
          <p className="mt-1 rounded bg-white px-3 py-2 font-mono text-xs text-gray-900">node scripts/janki-mcp.mjs --setup</p>
          <p className="mt-2 text-xs text-amber-900">
            It saves the token in ~/.config/janki/token (only you can read it) and checks it works. Do not paste it into
            a chat, a file in a repo or a shell command.
          </p>
        </div>
      ) : (
        <div className="mt-5 space-y-3 rounded-lg border border-gray-200 p-4">
          <label className="block text-sm">
            <span className="font-medium text-gray-800">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80}
              className="mt-1 w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm" />
          </label>
          <fieldset className="space-y-2 text-sm">
            <legend className="font-medium text-gray-800">It may</legend>
            {scopes.map((s) => (
              <label key={s.key} className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={picked.includes(s.key)}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.key] : p.filter((x) => x !== s.key)))} />
                <span className="text-gray-700">{s.label}</span>
              </label>
            ))}
          </fieldset>
          <button onClick={() => void create()} disabled={busy || picked.length === 0 || !name.trim()}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
            {busy ? 'Making…' : 'Make a token'}
          </button>
        </div>
      )}

      <h2 className="mt-8 text-sm font-semibold text-gray-900">Your tokens</h2>
      {tokens === null ? (
        <p className="mt-2 text-sm text-gray-500">Loading…</p>
      ) : tokens.length === 0 ? (
        <p className="mt-2 text-sm text-gray-500">None yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100 text-sm">
          {tokens.map((t) => (
            <li key={t.id} className="flex items-start justify-between gap-4 py-3">
              <span className="min-w-0">
                <span className="block font-medium text-gray-800">{t.name}</span>
                <span className="block font-mono text-xs text-gray-500">{t.prefix}…</span>
                <span className="block text-gray-500">May use: {t.scopes.join(', ')}</span>
                <span className="block text-gray-500">Made {when(t.createdAt)} · last used {when(t.lastUsedAt)}</span>
              </span>
              <button onClick={() => void revoke(t)} className="shrink-0 rounded-lg border border-red-200 px-3 py-1 text-sm text-red-700 hover:bg-red-50">
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
