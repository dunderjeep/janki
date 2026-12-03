'use client'
/** What the Wishlist screens share: the API, a picture, prices, a modal. */
import { useState, type ReactNode } from 'react'
import type { HostContact } from '../host'
import type { LinkPreview } from '../preview'
import type { CollectionView, ItemView, ListSummary, ListView, Status } from '../store'

export async function api<T = { ok: true }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const res = await fetch(`/api/wishlist/${path}`, {
    method,
    headers: body && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? body : body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`)
  return data as T
}

export const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
export const btn = 'rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-rose-600 disabled:opacity-50'
export const primary = 'rounded-lg bg-rose-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50'
/** A field's look without a width, for one that sits in a row. */
export const fieldBase = 'rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm text-gray-900 focus:border-rose-600 focus:outline-none'
export const field = `w-full ${fieldBase}`

/** A list for someone is gifts: "Given" rather than "Got". */
export const statusLabel = (s: Status, forOthers: boolean) =>
  s === 'want' ? 'Want' : s === 'bought' ? (forOthers ? 'Bought' : 'Ordered') : forOthers ? 'Given' : 'Got it'

export const looksLikeUrl = (s: string) => /^(https?:\/\/)?([a-z\d-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(s.trim()) && !/\s/.test(s.trim())

/** 1 299 kr, €49.90, 120.00 */
export function money(n: number | null, currency: string): string {
  if (n == null) return ''
  if (currency) {
    try {
      return new Intl.NumberFormat('nb-NO', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n)
    } catch {
      // An unknown code: shown as written.
    }
  }
  return `${n.toLocaleString('nb-NO', { maximumFractionDigits: 2 })}${currency ? ` ${currency}` : ''}`
}

/** Open things' prices added up, one sum per currency. */
export function totals(items: ItemView[]): string {
  const sums = new Map<string, number>()
  for (const i of items) if (i.price != null && i.status === 'want') sums.set(i.currency, (sums.get(i.currency) ?? 0) + i.price * i.quantity)
  return [...sums.entries()].map(([c, n]) => money(Math.round(n * 100) / 100, c)).join(' + ')
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function prettyDate(d: string): string {
  const [y, m, day] = d.split('-').map(Number)
  return `${day} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ''}`
}
export function daysUntil(d: string): number {
  const now = new Date()
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const [y, m, day] = d.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, day) - today) / 86_400_000)
}
export const whenText = (d: string) => {
  const n = daysUntil(d)
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 && n < 60 ? `in ${n} days` : n < 0 ? `${prettyDate(d)}, past` : prettyDate(d)
}

function hue(s: string) {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360
  return h
}

/** An item's picture, or its name on a coloured square when it has none. */
export function Picture({ item, className = '' }: { item: Pick<ItemView, 'id' | 'title' | 'image'>; className?: string }) {
  const [broken, setBroken] = useState(false)
  if (item.image && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/api/wishlist/items/${item.id}/image?v=${item.image}`} alt="" loading="lazy" onError={() => setBroken(true)}
      className={`aspect-square w-full rounded-lg bg-white object-contain p-1 ring-1 ring-black/10 ${className}`} />
  }
  const h = hue(item.title)
  return (
    <span className={`flex aspect-square w-full items-end overflow-hidden rounded-lg p-2 text-left ring-1 ring-black/10 ${className}`}
      style={{ background: `hsl(${h} 30% 88%)`, color: `hsl(${h} 35% 25%)` }}>
      <span className="line-clamp-4 text-[13px] font-semibold leading-tight">{item.title}</span>
    </span>
  )
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={title} className={`w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} rounded-2xl border border-gray-200 bg-white p-4 shadow-xl sm:p-5`}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <button onClick={onClose} className="rounded px-2 text-xl leading-none text-gray-400 hover:text-gray-800" aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export type { CollectionView, HostContact, ItemView, LinkPreview, ListSummary, ListView, Status }
