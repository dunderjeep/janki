/** What the Org app's panels pass between them. */
import { orgFilePath } from '@/lib/orgFileLink'

/** A note to show, and the heading in it to land on (0 or absent: the top). `n` makes the same place openable twice. */
export type Target = { rkey: string; idx?: number; n?: number }

export type Summary = { rkey: string; title: string; path: string | null; tags: string[]; updatedAt: string }

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`)
  return body as T
}

/**
 * Where an org link lands: an `id:` link at its heading, a `file:` link at its
 * note. A web link opens in a new tab and gives null, as does anything else.
 */
export async function resolveLink(target: string, fromPath: string | null): Promise<Target | null> {
  if (/^https?:\/\//.test(target)) {
    window.open(target, '_blank', 'noopener')
    return null
  }
  if (target.startsWith('id:')) {
    const id = target.slice(3).split('::')[0]
    return getJson<Target>(`/api/notes/place?id=${encodeURIComponent(id)}`)
  }
  const path = orgFilePath(target, fromPath ?? '')
  if (path) return getJson<Target>(`/api/notes/place?path=${encodeURIComponent(path)}`)
  return null
}

/** "5m", "3h", "2d", or the date. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`
  return new Date(iso).toLocaleDateString('sv-SE')
}

/** The #+title in a note's text, so the list can follow a rename before it reloads. */
export const titleIn = (text: string) => /^#\+title:\s*(.+)$/im.exec(text)?.[1].trim() ?? null
