'use client'

/**
 * Next's Contacts tab: everyone in contacts.org as a list or as cards, and
 * the one you pick opened beside them in a pane you can widen (on a laptop),
 * or above them (on a phone).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '@/components/chains/NextList'
import { ResizeHandle, usePanelWidth } from '@/components/ResizeHandle'
import ContactDetail, { ageOf, Allergies, Avatar, Signs, contactOp, prettyDay, workLine } from './ContactDetail'
import type { Contact } from '@/lib/contacts'

type View = { contacts: Contact[]; today: string; file: string }
const VIEW_KEY = 'janki.contacts.view'

const nextOf = (c: Contact) => c.upcoming[0] ?? null
const when = (d: string, today: string) => {
  const diff = Math.round((Date.parse(`${d}T12:00:00`) - Date.parse(`${today}T12:00:00`)) / 86_400_000)
  return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff < 7 ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' }) : prettyDay(d)
}

export default function ContactsTab({ initialId, onFlash }: { initialId: string | null; onFlash: (text: string) => void }) {
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<string | null>(initialId)
  const [layout, setLayoutState] = useState<'cards' | 'list'>('cards')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [pane, setPane, resetPane] = usePanelWidth('next:contacts:pane', 520, 340, 1000)

  const load = useCallback(async () => {
    try {
      setView(await api<View>('/api/contacts'))
      setError('')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => { if (initialId) setSelected(initialId) }, [initialId])
  useEffect(() => {
    try { const v = localStorage.getItem(VIEW_KEY); if (v === 'list' || v === 'cards') setLayoutState(v) } catch { /* not kept */ }
  }, [])
  const setLayout = (v: 'cards' | 'list') => {
    setLayoutState(v)
    try { localStorage.setItem(VIEW_KEY, v) } catch { /* not kept */ }
  }
  /** The open contact is kept in the address, so a link (from the Daily) opens it. */
  const select = (id: string | null) => {
    setSelected(id)
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('contact', id)
    else url.searchParams.delete('contact')
    window.history.replaceState(null, '', url)
  }

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const all = view?.contacts ?? []
    if (!needle) return all
    return all.filter((c) => [c.name, c.relation, c.jobTitle, c.company, ...c.allergies, c.about, ...c.emails, ...c.phones.map((p) => p.number), ...c.links.flatMap((l) => [l.url, l.handle]), c.address, ...c.tags, ...c.notes.map((n) => `${n.title} ${n.text}`)]
      .some((s) => s?.toLowerCase().includes(needle)))
  }, [view, q])
  const open = view?.contacts.find((c) => c.id === selected) ?? null
  const today = view?.today ?? ''

  return (
    <div className={open ? 'grid gap-6 lg:grid-cols-[minmax(0,1fr)_var(--pane)]' : ''} style={{ '--pane': `${pane}px` } as React.CSSProperties}>
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find someone…" className="w-48 rounded border border-gray-300 bg-white px-2 py-1 text-sm" />
          {(['cards', 'list'] as const).map((v) => (
            <button key={v} onClick={() => setLayout(v)}
              className={`rounded-full px-3 py-0.5 ${layout === v ? 'bg-sky-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
              {v === 'cards' ? 'Cards' : 'List'}
            </button>
          ))}
          <button className="ml-auto rounded bg-sky-700 px-3 py-1 text-xs font-medium text-white hover:bg-sky-800" onClick={() => setAdding((a) => !a)}>+ New contact</button>
        </div>

        {adding && (
          <form className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-sky-200 bg-sky-50/50 p-2" onSubmit={async (e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            try {
              const { id } = await contactOp({ op: 'create', contact: { name: f.get('name'), relation: f.get('relation') } })
              setAdding(false)
              await load()
              if (id) select(id)
              onFlash(`Added ${f.get('name')}`)
            } catch (err) { onFlash(err instanceof Error ? err.message : String(err)) }
          }}>
            <label className="text-xs text-gray-600">Name<input name="name" required autoFocus className="block rounded border border-gray-300 bg-white px-2 py-1 text-sm" /></label>
            <label className="text-xs text-gray-600">Relation<input name="relation" placeholder="friend, son, client…" className="block rounded border border-gray-300 bg-white px-2 py-1 text-sm" /></label>
            <button className="rounded bg-sky-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-800">Add</button>
          </form>
        )}

        {error && <p className="mb-2 rounded bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        {!view && !error && <p className="text-sm text-gray-400">Reading contacts…</p>}
        {view && view.contacts.length === 0 && (
          <p className="text-sm text-gray-500">No contacts yet. Add someone and their birthdays, events and notes; they live in the note {view.file}.</p>
        )}

        {layout === 'cards' ? (
          <div className="grid items-start gap-3 [grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))]">
            {shown.map((c) => {
              const n = nextOf(c)
              return (
                <button key={c.id} onClick={() => select(selected === c.id ? null : c.id)}
                  className={`rounded-lg border bg-white p-3 text-left shadow-sm hover:border-sky-300 ${selected === c.id ? 'border-sky-500 ring-2 ring-sky-500' : 'border-gray-200'}`}>
                  <span className="flex items-center gap-2.5">
                    <Avatar c={c} className="h-11 w-11 text-base" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-gray-900 break-words">{c.name}</span>
                      {(c.jobTitle || c.company) && <span className="block truncate text-xs text-gray-700">{workLine(c)}</span>}
                      <span className="block text-xs text-gray-500">{[c.relation, ageOf(c, today) !== null && `age ${ageOf(c, today)}`, ...c.tags.map((t) => `#${t}`)].filter(Boolean).join(' · ') || ' '}</span>
                    </span>
                  </span>
                  {(c.phone || c.email) && (
                    <span className="mt-2 block truncate text-xs text-gray-500">
                      {[c.phone, c.email].filter(Boolean).join(' · ')}
                    </span>
                  )}
                  <Signs c={c} className="mt-1.5 text-[11px] text-gray-600" />
                  <Allergies list={c.allergies} className="mt-1.5" />
                  {c.links.length > 0 && (
                    <span className="mt-1 block truncate text-[11px] text-gray-500">{c.links.map((l) => (l.kind === 'website' ? l.url.replace(/^https?:\/\/(www\.)?/i, '') : l.name)).join(' · ')}</span>
                  )}
                  {n && <span className="mt-2 block text-xs text-gray-700">{n.kind === 'anniversary' ? '🎂' : n.kind === 'reminder' ? '⏰' : '●'} {n.title} · {when(n.date, today)}</span>}
                  {c.notes[0] && <span className="mt-1 block truncate text-xs text-gray-500">✎ {c.notes[0].title}</span>}
                </button>
              )
            })}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                <th className="py-1.5 pr-3 font-medium">Name</th>
                <th className="py-1.5 pr-3 font-medium">Relation · job</th>
                <th className="hidden py-1.5 pr-3 font-medium sm:table-cell">Next</th>
                <th className="hidden py-1.5 font-medium md:table-cell">Latest note</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const n = nextOf(c)
                return (
                  <tr key={c.id} onClick={() => select(selected === c.id ? null : c.id)}
                    className={`cursor-pointer border-b border-gray-100 hover:bg-sky-50 ${selected === c.id ? 'bg-sky-50' : ''}`}>
                    <td className="py-1.5 pr-3 font-medium text-gray-900">
                      <span className="flex items-center gap-2"><Avatar c={c} className="h-6 w-6 text-[11px]" />{c.name}</span>
                    </td>
                    <td className="py-1.5 pr-3 text-gray-600">{[c.relation, workLine(c)].filter(Boolean).join(' · ')}</td>
                    <td className="hidden py-1.5 pr-3 text-gray-700 sm:table-cell">{n ? `${n.title} · ${when(n.date, today)}` : ''}</td>
                    <td className="hidden max-w-xs truncate py-1.5 text-gray-500 md:table-cell">{c.notes[0]?.title ?? ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {open && (
        <aside className="relative order-first lg:order-none lg:sticky lg:top-4 lg:self-start">
          <div className="lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
            <ContactDetail key={open.id} contact={open} today={today} onChanged={load} onClose={() => select(null)} onFlash={onFlash} />
          </div>
          <ResizeHandle side="right" width={pane} onWidth={setPane} onReset={resetPane} min={340} max={1000} className="hidden lg:block" />
        </aside>
      )}
    </div>
  )
}
