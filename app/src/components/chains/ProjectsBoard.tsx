'use client'

import { useMemo, useState } from 'react'
import { api, chainOp } from '@/components/chains/NextList'
import { projectHref, SnoozeMenu, STALL_DAYS, type Project } from '@/components/chains/gtd'
import type { ChainNode, NextAction } from '@/lib/chains/tree'

type Column = 'active' | 'snoozed' | 'parked'

const COLUMNS: { key: Column; title: string; hint: string }[] = [
  { key: 'active', title: 'Active', hint: 'being pushed on now' },
  { key: 'snoozed', title: 'Snoozed', hint: 'back on a set day' },
  { key: 'parked', title: 'Parked', hint: 'ideas kept for later' },
]

const columnOf = (p: Project): Column => (p.front.parked ? 'parked' : p.until ? 'snoozed' : 'active')

const pretty = (day: string) =>
  new Date(`${day.slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', month: 'short', day: 'numeric' })

const daysSince = (day: string) => {
  const today = new Date()
  today.setHours(12, 0, 0, 0)
  return Math.floor((today.getTime() - Date.parse(`${day}T12:00:00`)) / 86_400_000)
}

/** "just now", "3 h ago", "yesterday", "12 d ago" from "YYYY-MM-DD[ HH:MM]". */
function ago(when: string): string {
  const t = Date.parse(when.length > 10 ? when.replace(' ', 'T') : `${when}T12:00`)
  const mins = Math.round((Date.now() - t) / 60_000)
  if (mins < 2) return 'just now'
  if (mins < 60) return `${mins} min ago`
  if (mins < 24 * 60 && when.length > 10) return `${Math.round(mins / 60)} h ago`
  const days = daysSince(when.slice(0, 10))
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  return `${days} d ago`
}

/** Steps under a project that are tasks (TODO and the like), and how many of those are done. */
function progressOf(front: ChainNode): { done: number; total: number } {
  let done = 0
  let total = 0
  const walk = (n: ChainNode) => {
    if (n !== front && n.todo) {
      total++
      if (n.done) done++
    }
    n.children.forEach(walk)
  }
  walk(front)
  return { done, total }
}

/**
 * Every project as a card, Life's and Dough's fronts together, in three
 * columns: active, snoozed and parked. Drag a card to Active or Parked to
 * move it there; snoozing asks for a day.
 */
export default function ProjectsBoard({ projects, items, selected, onSelect, onChanged, onFlash }: {
  projects: Project[]
  items: NextAction[]
  /** The project open in the detail pane. */
  selected: string | null
  onSelect: (id: string | null) => void
  onChanged: () => Promise<void>
  onFlash: (text: string, undo?: () => Promise<void>) => void
}) {
  const domains = useMemo(() => [...new Map(projects.map((p) => [p.domain, p.domainTitle])).entries()], [projects])
  const [domain, setDomain] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<Column | null>(null)
  const [snoozing, setSnoozing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newFirst, setNewFirst] = useState('')
  const [newDomain, setNewDomain] = useState<string>('life')

  const [sort, setSort] = useState<'recent' | 'outline'>('recent')
  // Recent first: by when anything in it last changed (its TOUCHED stamp, or a
  // step ticked off); never-changed last; ties keep outline order.
  const shown = useMemo(() => {
    const list = projects.filter((p) => !domain || p.domain === domain)
    if (sort === 'outline') return list
    return list
      .map((p, i) => ({ p, i }))
      .sort((a, b) => (b.p.updated ?? '').localeCompare(a.p.updated ?? '') || a.i - b.i)
      .map(({ p }) => p)
  }, [projects, domain, sort])
  const byId = new Map(projects.map((p) => [p.front.id, p]))
  const nextOf = (p: Project) => items.find((a) => a.frontId === p.front.id)

  const run = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await work()
      await onChanged()
    } catch (e) {
      onFlash(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const setParked = (p: Project, on: boolean) =>
    run(async () => {
      await chainOp(p.domain, { op: 'set', id: p.front.id, field: 'parked', value: on ? 't' : 'nil' })
      onFlash(on ? `Parked: ${p.front.title}` : `Back from the park: ${p.front.title}`, async () => {
        await chainOp(p.domain, { op: 'set', id: p.front.id, field: 'parked', value: on ? 'nil' : 't' })
        await onChanged()
      })
    })
  const snooze = (p: Project, until: string | null) =>
    run(async () => {
      await api('/api/gtd/snooze', 'POST', { place: p.domain, id: p.front.id, until })
      onFlash(until ? `Snoozed until ${pretty(until)}: ${p.front.title}` : `Awake: ${p.front.title}`)
    })

  /** A new project: a heading of its own in Life or Money, with its first step if given; opened beside the board. */
  const create = () => {
    const title = newTitle.trim()
    if (!title) return
    const first = newFirst.trim()
    return run(async () => {
      const { id } = await chainOp(newDomain, { op: 'add', anchor: null, place: 'last', title, todo: false })
      if (id && first) await chainOp(newDomain, { op: 'add', anchor: id, place: 'last', title: first })
      setNewTitle('')
      setNewFirst('')
      setAdding(false)
      if (id) onSelect(id)
      onFlash(first ? `New project: ${title}` : `New project: ${title} (give it a first step)`)
    })
  }

  /** A card dropped on a column: Active wakes or unparks it, Parked parks it. */
  const drop = (to: Column) => {
    const p = dragging ? byId.get(dragging) : undefined
    setDragging(null)
    setOver(null)
    if (!p || columnOf(p) === to) return
    if (to === 'parked') return setParked(p, true)
    if (to === 'active') return p.front.parked ? setParked(p, false) : snooze(p, null)
    // Snoozed: ask for the day. A parked one is unparked first, from its card.
    if (!p.front.parked) setSnoozing(p.front.id)
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-gray-500">Show</span>
        {[[null, 'All'] as const, ...domains].map(([key, title]) => (
          <button key={key ?? 'all'} onClick={() => setDomain(key)}
            className={`rounded-full px-3 py-0.5 ${domain === key ? 'bg-sky-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
            {title}
          </button>
        ))}
        <span className="ml-3 text-gray-500">Sort</span>
        {([['recent', 'Recently updated'], ['outline', 'Outline order']] as const).map(([key, title]) => (
          <button key={key} onClick={() => setSort(key)}
            className={`rounded-full px-3 py-0.5 ${sort === key ? 'bg-sky-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
            {title}
          </button>
        ))}
        <span className="ml-auto text-xs text-gray-400">drag a card between Active and Parked · click one to open it</span>
      </div>

      <div className="space-y-4">
        {COLUMNS.map((col) => {
          const cards = shown.filter((p) => columnOf(p) === col.key)
          return (
            <section key={col.key}
              onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(col.key) } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null) }}
              onDrop={(e) => { e.preventDefault(); drop(col.key) }}
              className={`rounded-xl border p-3 transition-colors ${over === col.key ? 'border-sky-400 bg-sky-50' : 'border-gray-200 bg-gray-50/60'}`}>
              <h2 className="mb-2 text-sm font-medium text-gray-800">
                {col.title} <span className="text-gray-400">({cards.length})</span>
                <span className="ml-2 text-xs font-normal text-gray-400">{col.hint}</span>
              </h2>
              <div className="grid items-start gap-3 [grid-template-columns:repeat(auto-fill,minmax(17rem,1fr))]">
                {cards.length === 0 && col.key !== 'active' && <p className="text-xs text-gray-400">{dragging ? 'Drop here.' : 'Nothing here.'}</p>}
                {cards.map((p) => {
                  const next = nextOf(p)
                  const { done, total } = progressOf(p.front)
                  const stalled = col.key === 'active' && p.moved !== null && daysSince(p.moved) > STALL_DAYS
                  const ideas = col.key === 'parked' ? p.front.children.filter((c) => !c.done) : []
                  return (
                    <article key={p.front.id} draggable
                      onDragStart={(e) => { setDragging(p.front.id); e.dataTransfer.effectAllowed = 'move' }}
                      onDragEnd={() => { setDragging(null); setOver(null) }}
                      onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button,input')) onSelect(selected === p.front.id ? null : p.front.id) }}
                      className={`cursor-grab rounded-lg border bg-white p-3 shadow-sm active:cursor-grabbing ${selected === p.front.id ? 'ring-2 ring-sky-500' : ''} ${col.key === 'parked' ? 'border-dashed border-gray-300' : 'border-gray-200'} ${dragging === p.front.id ? 'opacity-50' : ''}`}>
                      <div className="mb-1 flex items-center gap-2">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${p.domain === 'money' ? 'bg-amber-100 text-amber-900' : 'bg-sky-100 text-sky-900'}`}>
                          {p.domainTitle}
                        </span>
                        {stalled && <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-900">stalled {daysSince(p.moved!)} d</span>}
                        {p.until && <span className="text-[11px] text-gray-500">until {pretty(p.until)}</span>}
                        {p.updated && <span className="ml-auto text-[11px] text-gray-400" title={`Last changed ${p.updated}`}>{ago(p.updated)}</span>}
                      </div>
                      <button className="block w-full text-left text-sm font-semibold text-gray-900 break-words hover:text-sky-800"
                        onClick={() => onSelect(selected === p.front.id ? null : p.front.id)} title="Open it beside the board">
                        {p.front.title}
                      </button>
                      {p.front.purpose && <p className="mt-0.5 text-xs text-gray-600 break-words">{p.front.purpose}</p>}

                      {col.key !== 'parked' && (
                        <p className={`mt-1.5 text-xs break-words ${next && !next.needsStep ? 'text-gray-800' : p.upcoming ? 'text-gray-500' : 'text-amber-800'}`}>
                          {next && !next.needsStep
                            ? `→ ${next.title}`
                            : p.upcoming ? `→ ${p.upcoming.title} · from ${pretty(p.upcoming.on)}` : 'needs a next step'}
                        </p>
                      )}
                      {ideas.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5 text-xs text-gray-600">
                          {ideas.slice(0, 6).map((c) => <li key={c.id} className="break-words">· {c.title}</li>)}
                          {ideas.length > 6 && <li className="text-gray-400">and {ideas.length - 6} more</li>}
                        </ul>
                      )}

                      {total > 0 && (
                        <div className="mt-2 flex items-center gap-2" title={`${done} of ${total} steps done`}>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
                            <div className="h-full rounded-full bg-sky-600" style={{ width: `${Math.round((done / total) * 100)}%` }} />
                          </div>
                          <span className="shrink-0 text-[11px] text-gray-500">{done}/{total}</span>
                        </div>
                      )}

                      <div className="mt-2 flex flex-wrap gap-x-3 text-[11px]">
                        <a className="text-sky-800 hover:underline" href={projectHref(p.front.id)}>
                          Open
                        </a>
                        {col.key === 'parked'
                          ? <button className="text-gray-500 hover:text-gray-800" onClick={() => setParked(p, false)}>Unpark</button>
                          : <button className="text-gray-500 hover:text-gray-800" onClick={() => setParked(p, true)}>Park</button>}
                        {col.key !== 'parked' && (
                          <button className="text-gray-500 hover:text-gray-800" onClick={() => setSnoozing(snoozing === p.front.id ? null : p.front.id)}>
                            {p.until ? 'Reschedule' : 'Snooze'}
                          </button>
                        )}
                        {p.until && <button className="text-gray-500 hover:text-gray-800" onClick={() => snooze(p, null)}>Wake</button>}
                        {p.domain === 'life' && (
                          <button className="text-gray-400 hover:text-gray-800" title="Bills, Tasks and the like: a list of things, not one outcome. It leaves the board."
                            onClick={() => run(async () => {
                              await chainOp(p.domain, { op: 'set', id: p.front.id, field: 'area', value: 't' })
                              onFlash(`${p.front.title} is a list now, not a project`, async () => {
                                await chainOp(p.domain, { op: 'set', id: p.front.id, field: 'area', value: 'nil' })
                                await onChanged()
                              })
                            })}>a list, not a project</button>
                        )}
                      </div>
                      {snoozing === p.front.id && (
                        <div className="mt-1.5">
                          <SnoozeMenu busy={busy} onSnooze={(when) => { setSnoozing(null); void snooze(p, when) }} />
                        </div>
                      )}
                    </article>
                  )
                })}
                {col.key === 'active' && (adding ? (
                  <form className="space-y-2 rounded-lg border-2 border-dashed border-sky-300 bg-white p-3 text-sm"
                    onSubmit={(e) => { e.preventDefault(); void create() }}
                    onKeyDown={(e) => { if (e.key === 'Escape') setAdding(false) }}>
                    <p className="text-xs font-medium uppercase tracking-wide text-sky-800">New project</p>
                    <input autoFocus className="w-full rounded-lg border border-gray-200 px-2 py-1.5" placeholder="The project: what done looks like"
                      value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
                    <input className="w-full rounded-lg border border-gray-200 px-2 py-1.5" placeholder="Its first physical step (optional)"
                      value={newFirst} onChange={(e) => setNewFirst(e.target.value)} />
                    <div className="flex items-center gap-2">
                      <select className="rounded-lg border border-gray-200 bg-white px-2 py-1.5" value={newDomain} onChange={(e) => setNewDomain(e.target.value)}>
                        {(domains.length ? domains : [['life', 'Life'], ['money', 'Money']]).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                      </select>
                      <button className="rounded-lg bg-sky-700 px-3 py-1.5 text-white hover:bg-sky-800 disabled:opacity-50" disabled={busy || !newTitle.trim()}>Add</button>
                      <button type="button" className="text-gray-500 hover:text-gray-800" onClick={() => setAdding(false)}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <button onClick={() => { setAdding(true); if (domain) setNewDomain(domain) }} title="Add a project"
                    className="flex min-h-[8.5rem] items-center justify-center rounded-lg border-2 border-dashed border-gray-300 text-5xl font-light text-gray-400 transition-colors hover:border-sky-400 hover:bg-white hover:text-sky-700">
                    +
                  </button>
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
