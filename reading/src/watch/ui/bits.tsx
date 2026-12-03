'use client'
/** What the Watching screens share: the API, a poster, labels. Stars, dates and the modal are Books'. */
import { useState } from 'react'
import type { Candidate, Kind } from '../lookup'
import type { Status, TitleSummary } from '../store'
import { Board } from '../../books/ui/bits'

export { btn, field, Modal, msg, primary, Stars, today, WhenInput, whenRead } from '../../books/ui/bits'

export async function api<T = { ok: true }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const res = await fetch(`/api/watch/${path}`, {
    method,
    headers: body && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? body : body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`)
  return data as T
}

export const STATUS_LABEL: Record<Status, string> = { want: 'Want to watch', watching: 'Watching', watched: 'Watched', dropped: 'Dropped' }
export const KIND_LABEL: Record<Kind, string> = { movie: 'Movie', series: 'Series', mini: 'Mini-series', special: 'Special', short: 'Short', video: 'Video' }
export const SOURCE_LABEL: Record<string, string> = { imdb: 'IMDb', tvmaze: 'TVmaze', wikipedia: 'Wikipedia', youtube: 'YouTube', link: 'the link', manual: 'Typed in' }

/** "1989", "2020–2023", "2021–" for a series still running. */
export function years(t: { year: number | null; endYear: number | null; kind: Kind }): string {
  if (!t.year) return ''
  if (t.kind === 'series' || t.kind === 'mini') return t.endYear && t.endYear !== t.year ? `${t.year}–${t.endYear}` : t.endYear ? String(t.year) : `${t.year}–`
  return String(t.year)
}

export const isSeries = (k: Kind) => k === 'series' || k === 'mini'

/** "1 h 25 min" */
export const runtime = (m: number | null) => (m ? (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`) : '')

export function Poster({ t, className = '' }: { t: Pick<TitleSummary, 'id' | 'title' | 'people' | 'poster'>; className?: string }) {
  const [broken, setBroken] = useState(false)
  if (t.poster && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/api/watch/titles/${t.id}/poster?v=${t.poster}`} alt="" loading="lazy" onError={() => setBroken(true)}
      className={`aspect-[2/3] w-full rounded-md object-cover shadow-sm ring-1 ring-black/10 ${className}`} />
  }
  return <Board title={t.title} authors={t.people.slice(0, 2)} className={className} />
}

export function CandidatePoster({ c, className = '' }: { c: Candidate; className?: string }) {
  const [broken, setBroken] = useState(false)
  if (!c.posterUrl || broken) return <Board title={c.title} authors={c.people.slice(0, 2)} className={className} />
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={c.posterUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)}
    className={`aspect-[2/3] w-full rounded-md bg-gray-100 object-cover shadow-sm ring-1 ring-black/10 ${className}`} />
}

export type { Candidate, Kind, Status, TitleSummary }
