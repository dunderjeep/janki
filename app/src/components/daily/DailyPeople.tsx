'use client'

/**
 * The Daily's people: the five contacts most worth keeping in mind today
 * (anyone with something this week first, then whoever changed last), each
 * opening their page in Next's Contacts.
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { foldMark, useFolded } from '@/components/useFolded'
import type { Contact } from '@/lib/contacts'
import { Avatar } from '@/components/contacts/ContactDetail'

export default function DailyPeople() {
  const [open, toggle] = useFolded('daily:people')
  const [data, setData] = useState<{ contacts: Contact[]; today: string } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const load = () => fetch('/api/contacts?top=5').then(async (r) => {
      const body = await r.json()
      if (!r.ok) throw new Error(body.error ?? 'Could not read contacts')
      setData(body)
    }).catch((e) => setError(e.message))
    void load()
    const again = () => { if (document.visibilityState === 'visible') void load() }
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [])
  const when = (d: string) => {
    const diff = Math.round((Date.parse(`${d}T12:00:00`) - Date.parse(`${data!.today}T12:00:00`)) / 86_400_000)
    return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white">
      <header className="flex items-center gap-2 px-3 py-2">
        <button onClick={toggle} aria-expanded={open} className="flex flex-1 items-center gap-1.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-900">
          <span aria-hidden className="w-3 text-gray-400">{foldMark(open)}</span>People
        </button>
        <Link href="/next?tab=contacts" className="text-[11px] text-sky-800 hover:underline">all →</Link>
      </header>
      {open && (
        <div className="border-t border-gray-100 px-3 pb-2 pt-1.5">
          {error && <p className="text-xs text-red-700">{error}</p>}
          {!data && !error && <p className="py-1 text-xs text-gray-400">Reading…</p>}
          {data && data.contacts.length === 0 && (
            <p className="py-1 text-xs text-gray-400">No contacts yet. <Link className="text-sky-800 hover:underline" href="/next?tab=contacts">Add someone</Link></p>
          )}
          <ul className="space-y-1">
            {data?.contacts.map((c) => {
              const n = c.upcoming[0]
              return (
                <li key={c.id}>
                  <Link href={`/next?tab=contacts&contact=${encodeURIComponent(c.id)}`} className="group flex items-baseline gap-2 rounded px-1 py-0.5 hover:bg-sky-50">
                    <Avatar c={c} className="h-5 w-5 translate-y-[3px] text-[10px]" />
                    <span className="min-w-0 flex-1">
                      <span className="text-sm font-medium text-gray-900 group-hover:text-sky-800">{c.name}</span>
                      {n
                        ? <span className="block truncate text-[11px] text-gray-500">{n.kind === 'anniversary' ? '🎂' : n.kind === 'reminder' ? '⏰' : '●'} {n.title} · {when(n.date)}</span>
                        : c.notes[0] && <span className="block truncate text-[11px] text-gray-400">✎ {c.notes[0].title}</span>}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
