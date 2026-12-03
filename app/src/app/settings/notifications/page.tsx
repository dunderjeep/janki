'use client'

import { useCallback, useEffect, useState } from 'react'

type Device = { endpoint: string; label: string; tz: string; since: string }
type State = { publicKey: string | null; devices: Device[] }

/** The VAPID key as the bytes PushManager.subscribe wants. */
function keyBytes(base64url: string): Uint8Array {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

function deviceLabel(): string {
  const ua = navigator.userAgent
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  const app = window.matchMedia('(display-mode: standalone)').matches ? ' (Home Screen)' : ''
  return `${os} ${browser}${app}`.replace(/\s+/g, ' ').trim()
}

type Pref = { enabled: boolean; at: string }

/** "Dough: morning nudge with today's count". Off until turned on here. */
function DoughNudge() {
  const [pref, setPref] = useState<Pref | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/push/prefs').then((r) => r.json()).then((j) => setPref(j.dough ?? null)).catch(() => setError('Could not load'))
  }, [])
  const save = async (next: Pref) => {
    const before = pref
    setPref(next)
    setError(null)
    const res = await fetch('/api/push/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'dough', ...next }) })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setPref(before); setError(json.error ?? 'Could not save') } else setPref(json.dough)
  }
  if (!pref) return error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 p-3 text-sm">
      <label className="flex flex-1 items-center gap-2 text-gray-800">
        <input type="checkbox" checked={pref.enabled} onChange={(e) => void save({ ...pref, enabled: e.target.checked })} />
        Dough: morning nudge with today&apos;s count
      </label>
      <label className="flex items-center gap-1.5 text-gray-600">
        at
        <input type="time" value={pref.at} className="rounded border border-gray-200 px-1.5 py-0.5"
          onChange={(e) => /^\d{2}:\d{2}$/.test(e.target.value) && void save({ ...pref, at: e.target.value })} />
      </label>
      <p className="basis-full text-xs text-gray-500">
        How many Dough projects need a move today (teed up or stalled). Sent only when there is at least one.
      </p>
      {error && <p className="basis-full text-xs text-red-700">{error}</p>}
    </div>
  )
}

export default function NotificationsPage() {
  const [state, setState] = useState<State | null>(null)
  const [mine, setMine] = useState<string | null>(null)
  const [support, setSupport] = useState<'ok' | 'none' | 'ios-browser' | null>(null)
  const [permission, setPermission] = useState<NotificationPermission | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/push')
    const json = await res.json()
    if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`)
    setState(json)
  }, [])

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
    const ios = /iPhone|iPad/.test(navigator.userAgent)
    if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
      setSupport('ok')
      setPermission(Notification.permission)
      navigator.serviceWorker.register('/sw.js').then(async (reg) => {
        const sub = await reg.pushManager.getSubscription()
        setMine(sub?.endpoint ?? null)
      }).catch(() => {})
    } else setSupport(ios && !standalone ? 'ios-browser' : 'none')
    load().catch((err) => setError((err as Error).message))
  }, [load])

  const run = async (what: () => Promise<void>) => {
    setBusy(true); setError(null); setNote(null)
    try { await what() } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  // iOS asks for permission only from a tap, so this is a button, never on load.
  const enable = () => run(async () => {
    if (!state?.publicKey) throw new Error('Push is not set up on the server yet.')
    const p = await Notification.requestPermission()
    setPermission(p)
    if (p !== 'granted') throw new Error('Notifications were not allowed. Change it in the device settings for janki.')
    const reg = await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
    const sub = (await reg.pushManager.getSubscription())
      ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(state.publicKey) as BufferSource })
    const res = await fetch('/api/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, label: deviceLabel() }),
    })
    if (!res.ok) throw new Error((await res.json()).error ?? 'Could not save this device')
    setMine(sub.endpoint)
    await load()
    setNote('This device will get notifications.')
  })

  const remove = (endpoint: string) => run(async () => {
    if (endpoint === mine) {
      const reg = await navigator.serviceWorker.getRegistration()
      await (await reg?.pushManager.getSubscription())?.unsubscribe()
      setMine(null)
    }
    await fetch('/api/push', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint }) })
    await load()
  })

  const test = () => run(async () => {
    const res = await fetch('/api/push/test', { method: 'POST' })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error ?? 'Could not send')
    setNote(json.sent ? `Sent to ${json.sent} device${json.sent === 1 ? '' : 's'}.` : 'No device took it. Turn notifications on first.')
  })

  const subscribed = Boolean(mine && state?.devices.some((d) => d.endpoint === mine))

  return (
    <div className="max-w-xl mx-auto px-6 py-8">
      <h1 className="text-xl font-semibold text-gray-900">Notifications</h1>
      <p className="mt-1 text-sm text-gray-500">
        janki can remind you on your phone even when it is closed. Give a habit in your Rutine a reminder time
        (Edit on the routine) and, if it is not ticked by then, this device gets a notification.
      </p>

      {support === 'ios-browser' && (
        <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          On iPhone, notifications only work from the Home Screen app. In Safari tap <b>Share → Add to Home Screen</b>,
          open janki from that icon, sign in, and come back to this page.
        </div>
      )}
      {support === 'none' && <p className="mt-5 text-sm text-gray-600">This browser cannot get push notifications.</p>}
      {state && !state.publicKey && (
        <p className="mt-5 rounded-lg border border-gray-200 p-3 text-sm text-gray-600">
          Push is not set up on this server: it needs <code>VAPID_PUBLIC_KEY</code> and <code>VAPID_PRIVATE_KEY</code>.
        </p>
      )}

      {support === 'ok' && state?.publicKey && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {!subscribed ? (
            <button onClick={enable} disabled={busy} className="rounded bg-sky-700 px-3 py-1.5 text-sm text-white hover:bg-sky-800 disabled:opacity-50">
              Turn on notifications on this device
            </button>
          ) : (
            <span className="text-sm text-emerald-700">✓ This device gets notifications</span>
          )}
          <button onClick={test} disabled={busy || !state.devices.length} className="rounded border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            Send a test
          </button>
          {permission === 'denied' && <span className="text-xs text-red-700">Blocked in this device&apos;s settings.</span>}
        </div>
      )}

      {note && <p className="mt-3 text-sm text-gray-700">{note}</p>}
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

      <h2 className="mt-8 text-sm font-medium text-gray-900">Messages</h2>
      <DoughNudge />

      {state && state.devices.length > 0 && (
        <>
          <h2 className="mt-8 text-sm font-medium text-gray-900">Devices</h2>
          <ul className="mt-2 divide-y divide-gray-100 border-y border-gray-100">
            {state.devices.map((d) => (
              <li key={d.endpoint} className="flex items-center gap-3 py-2 text-sm">
                <span className="flex-1 text-gray-800">
                  {d.label || 'A device'}{d.endpoint === mine && <span className="ml-1.5 text-xs text-gray-500">(this one)</span>}
                  <span className="block text-xs text-gray-500">{d.tz} · since {new Date(d.since).toLocaleDateString()}</span>
                </span>
                <button onClick={() => remove(d.endpoint)} disabled={busy} className="text-xs text-gray-500 hover:text-red-700">Remove</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
