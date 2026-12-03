'use client'
/**
 * Talking to DunderJeep's API from the browser: a guest id for people who are
 * not signed in, JSON calls, and a live game feed.
 */
import { useEffect, useState } from 'react'

const BASE = '/api/dunderjeep'
const COOKIE = 'dj_guest'

/**
 * Makes sure this browser has a guest id (a cookie, so it rides along on
 * EventSource requests too). Signed-in people have one as well; the server
 * ignores it for them.
 */
export function ensureGuest() {
  if (typeof document === 'undefined') return
  if (document.cookie.split('; ').some((c) => c.startsWith(`${COOKIE}=`))) return
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  const id = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${COOKIE}=${id}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax${secure}`
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  ensureGuest()
  const res = await fetch(`${BASE}/${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError((json as { error?: string }).error || `Request failed (${res.status})`, res.status)
  return json as T
}

/**
 * The latest value of a live game feed (`<path>/live`), or null until the
 * first arrives. `gone` is true once the game has been deleted.
 * EventSource reconnects on its own after a dropped connection.
 */
export function useLive<T>(path: string | null): { data: T | null; gone: boolean; error: string | null } {
  const [data, setData] = useState<T | null>(null)
  const [gone, setGone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!path) return
    ensureGuest()
    setData(null)
    setGone(false)
    const es = new EventSource(`${BASE}/${path}`)
    es.onmessage = (e) => {
      setError(null)
      try { setData(JSON.parse(e.data) as T) } catch { /* a partial line; the next one replaces it */ }
    }
    es.addEventListener('gone', () => { setGone(true); es.close() })
    es.onerror = () => setError('Connection lost — reconnecting…')
    return () => es.close()
  }, [path])
  return { data, gone, error }
}

export type Me = { uid: string; guest: boolean; canGenerate: boolean }

/** Who the server takes this browser to be. */
export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null)
  useEffect(() => {
    api<Me>('me').then(setMe).catch(() => setMe(null))
  }, [])
  return me
}
