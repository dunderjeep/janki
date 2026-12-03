'use client'
/** What the Books screens share: the API, a cover, stars, dates. */
import { useState, type ReactNode } from 'react'
import type { Candidate } from '../lookup'
import type { BookSummary, Format, Precision, ReadView, Status } from '../store'

export async function api<T = { ok: true }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const res = await fetch(`/api/books/${path}`, {
    method,
    headers: body && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? body : body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`)
  return data as T
}

export const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
export const btn = 'rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-amber-600 disabled:opacity-50'
export const primary = 'rounded-lg bg-amber-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50'
export const field = 'w-full rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm text-gray-900 focus:border-amber-600 focus:outline-none'

export const STATUS_LABEL: Record<Status, string> = { want: 'Want to read', reading: 'Reading', read: 'Read', dropped: 'Dropped' }
export const FORMAT_LABEL: Record<Format, string> = { book: 'Book', graphic: 'Graphic novel', audio: 'Audiobook', ebook: 'E-book' }
export const SOURCE_LABEL: Record<string, string> = { openlibrary: 'Open Library', nb: 'Nasjonalbiblioteket', google: 'Google Books', manual: 'Typed in' }

export const byline = (authors: string[]) => authors.length > 2 ? `${authors[0]} and others` : authors.join(' & ')

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "31 Oct 2026", "Oct 2026" or "2026", as much as is known. */
export function whenRead(date: string | null, precision: Precision): string {
  if (!date) return ''
  const [y, m, d] = date.split('-').map(Number)
  if (precision === 'year') return String(y)
  if (precision === 'month') return `${MONTHS[m - 1]} ${y}`
  return `${d} ${MONTHS[m - 1]} ${y}`
}

export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** A steady colour for a book without a cover, from its title. */
function hue(s: string) {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360
  return h
}

/** A book's cover, or its title on a coloured board when it has none. */
export function Cover({ book, className = '' }: { book: Pick<BookSummary, 'id' | 'title' | 'authors' | 'cover'>; className?: string }) {
  const [broken, setBroken] = useState(false)
  if (book.cover && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/api/books/books/${book.id}/cover?v=${book.cover}`} alt="" loading="lazy" onError={() => setBroken(true)}
      className={`aspect-[2/3] w-full rounded-md object-cover shadow-sm ring-1 ring-black/10 ${className}`} />
  }
  return <Board title={book.title} authors={book.authors} className={className} />
}

export function Board({ title, authors, className = '' }: { title: string; authors: string[]; className?: string }) {
  const h = hue(title)
  return (
    <span className={`flex aspect-[2/3] w-full flex-col justify-between overflow-hidden rounded-md p-2 text-left shadow-sm ring-1 ring-black/10 ${className}`}
      style={{ background: `hsl(${h} 35% 32%)`, color: `hsl(${h} 40% 92%)` }}>
      <span className="line-clamp-5 font-serif text-[13px] font-semibold leading-tight">{title}</span>
      <span className="line-clamp-2 text-[10px] opacity-80">{byline(authors)}</span>
    </span>
  )
}

/** A catalogue's cover, shown from the catalogue itself until the book is added. */
export function CandidateCover({ c, className = '' }: { c: Candidate; className?: string }) {
  const [broken, setBroken] = useState(false)
  if (!c.coverUrl || broken) return <Board title={c.title} authors={c.authors} className={className} />
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={c.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)}
    onLoad={(e) => { if ((e.target as HTMLImageElement).naturalWidth < 5) setBroken(true) }}
    className={`aspect-[2/3] w-full rounded-md bg-gray-100 object-cover shadow-sm ring-1 ring-black/10 ${className}`} />
}

/** Five stars in halves. Click the left half of a star for a half; click the rating again to clear it. */
export function Stars({ value, onChange, size = 'text-base' }: { value: number | null; onChange?: (v: number | null) => void; size?: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const shown = hover ?? value ?? 0
  const at = (e: React.MouseEvent<HTMLButtonElement>, i: number) => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientX - r.left < r.width / 2 ? i - 0.5 : i
  }
  return (
    <span className={`inline-flex items-center ${size} leading-none`} onMouseLeave={() => setHover(null)} aria-label={value ? `${value} out of 5` : 'Not rated'}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = shown >= i ? 1 : shown >= i - 0.5 ? 0.5 : 0
        const star = (
          <span className="relative inline-block w-[1em] text-gray-300">
            ★
            {fill > 0 && <span className="absolute inset-0 overflow-hidden text-amber-500" style={{ width: fill === 1 ? '100%' : '50%' }}>★</span>}
          </span>
        )
        if (!onChange) return <span key={i}>{star}</span>
        return (
          <button key={i} type="button" className="px-px" onMouseMove={(e) => setHover(at(e, i))}
            onClick={(e) => { const v = at(e, i); onChange(v === value ? null : v) }} aria-label={`${i} stars`}>{star}</button>
        )
      })}
      {onChange && value != null && <span className="ml-1 text-[11px] text-gray-500">{value}</span>}
    </span>
  )
}

/** A date read, as exact as it is known: a day, a month or a year. */
export function WhenInput({ date, precision, onChange }: { date: string | null; precision: Precision; onChange: (date: string | null, precision: Precision) => void }) {
  const [y = '', m = '01'] = (date ?? '').split('-')
  return (
    <span className="inline-flex items-center gap-1">
      {precision === 'day' && <input type="date" className={`${field} w-auto`} value={date ?? ''} onChange={(e) => onChange(e.target.value || null, 'day')} />}
      {precision === 'month' && <input type="month" className={`${field} w-auto`} value={date ? `${y}-${m}` : ''} onChange={(e) => onChange(e.target.value ? `${e.target.value}-01` : null, 'month')} />}
      {precision === 'year' && <input type="number" min={1900} max={2200} className={`${field} w-20`} value={y} onChange={(e) => onChange(/^\d{4}$/.test(e.target.value) ? `${e.target.value}-01-01` : null, 'year')} />}
      <select className={`${field} w-auto text-xs`} value={precision} aria-label="How exact"
        onChange={(e) => {
          const p = e.target.value as Precision
          const base = date ?? today()
          onChange(p === 'day' ? base : p === 'month' ? `${base.slice(0, 7)}-01` : `${base.slice(0, 4)}-01-01`, p)
        }}>
        <option value="day">day</option><option value="month">month</option><option value="year">year</option>
      </select>
      {date && <button type="button" className="text-xs text-gray-400 hover:text-gray-700" onClick={() => onChange(null, precision)} aria-label="No date">×</button>}
    </span>
  )
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={title} className={`w-full ${wide ? 'max-w-5xl' : 'max-w-2xl'} rounded-2xl border border-gray-200 bg-white p-4 shadow-xl sm:p-5`}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <button onClick={onClose} className="rounded px-2 text-xl leading-none text-gray-400 hover:text-gray-800" aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export type { BookSummary, Candidate, Format, Precision, ReadView, Status }
