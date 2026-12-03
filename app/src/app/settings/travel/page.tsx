'use client'

import { useEffect, useState } from 'react'
import { PlaceLink } from '@/components/PlaceLink'

type Home = { address: string; label: string; lat: number; lon: number }

/** Where home is, so the calendar can say how long the trip to an event takes by transit. */
export default function TravelPage() {
  const [home, setHome] = useState<Home | null | undefined>(undefined)
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/transit').then((r) => r.json()).then((j) => { setHome(j.home ?? null); setAddress(j.home?.address ?? '') }).catch(() => setHome(null))
  }, [])

  const save = async (value: string) => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/transit', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: value }) })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status})`)
      setHome(j.home)
      setAddress(j.home?.address ?? '')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-xl mx-auto px-6 py-8">
      <h1 className="text-xl font-semibold text-gray-900">Travel</h1>
      <p className="mt-1 text-sm text-gray-500">
        With a home, a calendar event with a time and a place shows the trip there by public transport, from
        Entur&apos;s journey planner: when to leave, how long, which lines. A &ldquo;when to leave&rdquo; reminder
        then tells your phone. Entur is sent the two places and the time, nothing else.
      </p>
      <form className="mt-5 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void save(address) }}>
        <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Your street and number, town"
          className="min-w-[14rem] flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none" />
        <button disabled={busy || !address.trim()} className="rounded bg-sky-700 px-3 py-1.5 text-sm text-white hover:bg-sky-800 disabled:opacity-50">
          {busy ? 'Looking…' : 'Save'}
        </button>
        {home && <button type="button" disabled={busy} onClick={() => void save('')} className="text-sm text-gray-500 hover:text-red-700">Forget</button>}
      </form>
      {home && <p className="mt-3 text-sm text-gray-700">🏠 Found as <PlaceLink place={home.label} /></p>}
      {home === null && !error && <p className="mt-3 text-sm text-gray-500">No home set.</p>}
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
    </div>
  )
}
