'use client'

/**
 * THINKi: thoughts through de Bono's TO / LO / PO / SO / GO, as a staircase.
 * Inputs wait in the hopper (yours, and Next's inbox); a thought drops onto
 * TO, steps down through LO and PO where it opens out, SO where it closes
 * down to what you keep, and GO, where each action goes to Next.
 *
 * The same component is the /thinki app and the THINKi tab in Next.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Code, Input, Thought } from '@/lib/thinki/store'
import { DEFAULT_CONTEXTS, placesIn, ProcessCard, type Place as ListPlace } from '@/components/chains/gtd'
import type { OverallView } from '@/lib/chains/store'
import {
  nextStage, PO_KINDS, randomWord, STAGE_INFO, STAGES, TOOL_BY_CODE, toolsFor, type Item, type Place, type Stage,
} from '@/lib/thinki/tools'

type Data = { thoughts: Thought[]; inputs: Input[]; codes: Code[] }

async function call<T = Record<string, unknown>>(body: object): Promise<T> {
  const r = await fetch('/api/thinki', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? 'That did not work')
  return j as T
}

const OPEN_KEY = 'janki.thinki.open'
const PLACE_LABEL: Record<Place, string> = { IN: 'Hopper', TO: 'TO', LO: 'LO', PO: 'PO', SO: 'SO', GO: 'GO', DONE: 'Through' }

function Dot({ className, title }: { className: string; title?: string }) {
  return <span title={title} className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${className}`} />
}

export default function ThinkiApp({ embedded = false }: { embedded?: boolean }) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/thinki')
      const j = await r.json()
      if (!r.ok) throw new Error(j.error ?? 'Could not load THINKi')
      setData(j)
    } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => { try { setOpenId(localStorage.getItem(OPEN_KEY)) } catch { /* private window */ } }, [])
  const open = useCallback((id: string | null) => {
    setOpenId(id)
    try { if (id) localStorage.setItem(OPEN_KEY, id); else localStorage.removeItem(OPEN_KEY) } catch { /* ignore */ }
  }, [])

  /** Runs an op, then reloads; an error shows above the board. */
  const act = useCallback(async <T,>(body: object): Promise<T | null> => {
    setError(null)
    try {
      const r = await call<T>(body)
      await load()
      return r
    } catch (e) {
      setError((e as Error).message)
      await load()
      return null
    }
  }, [load])

  const thought = data?.thoughts.find((t) => t.id === openId) ?? null

  return (
    <div className={embedded ? '' : 'mx-auto max-w-[1600px] px-4 py-6'}>
      {!embedded && (
        <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-2xl font-semibold text-gray-900">THINKi</h1>
          <p className="text-sm text-gray-500">To · Lo · Po · So · Go. A thought goes in at the top and comes out as something to do.</p>
        </div>
      )}
      {error && <p className="mb-3 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-800">{error}</p>}
      {!data ? <p className="text-sm text-gray-500">Loading…</p> : (
        <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <Hopper data={data} openId={openId} act={act} open={open} reload={load} />
          <div className="min-w-0">
            {thought
              ? <Workbench key={thought.id} t={thought} data={data} act={act} open={open} close={() => open(null)} />
              : <>
                  <Staircase thoughts={data.thoughts} showDone={showDone} setShowDone={setShowDone} open={open} />
                  <CodeBook data={data} act={act} open={open} />
                </>}
          </div>
        </div>
      )}
    </div>
  )
}

// ── The hopper: what is waiting to be thought about ─────────────────────────

function Hopper({ data, openId, act, open, reload }: {
  data: Data; openId: string | null
  act: <T>(b: object) => Promise<T | null>; open: (id: string | null) => void
  reload: () => Promise<void>
}) {
  /** The inbox item being processed here, as in Next's inbox, and what that said. */
  const [processing, setProcessing] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  const [lists, setLists] = useState<{ places: ListPlace[]; contexts: string[] } | null>(null)
  const process = async (inboxId: string | null) => {
    setSaid('')
    setProcessing(inboxId)
    if (!inboxId || lists) return
    // Where it could be filed: Next's and Dough's lists and projects.
    const r = await fetch('/api/chains')
    if (!r.ok) { setSaid('Could not read your lists'); setProcessing(null); return }
    const view = (await r.json()) as OverallView
    setLists({ places: placesIn(view.outline), contexts: [...new Set([...DEFAULT_CONTEXTS, ...view.next.flatMap((a) => a.contexts)])] })
  }
  const processCard = (i: Input) => processing === i.id && lists && (
    <div className="mt-1">
      <ProcessCard compact item={{ id: i.id, title: i.title, created: i.created, until: null, attachments: [], hasDetail: false }}
        places={lists.places} knownContexts={lists.contexts} onRenamed={reload}
        onDone={(s) => { setSaid(`${i.title}: ${s}`); setProcessing(null); void reload() }}
        onThought={(id) => { setProcessing(null); void reload().then(() => open(id)) }} />
      <button onClick={() => setProcessing(null)} className="mt-1 text-xs text-gray-500 hover:text-gray-800">Leave it for now</button>
    </div>
  )
  const backToInbox = async (t: Thought) => {
    const r = await act<{ inboxId: string }>({ op: 'toInbox', id: t.id })
    if (r) await process(r.inboxId)
  }
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')
  const [more, setMore] = useState(false)
  const waiting = data.thoughts.filter((t) => t.place === 'IN')

  const add = async () => {
    if (!title.trim()) return
    const said = { title, detail }
    setTitle(''); setDetail(''); setMore(false)
    const r = await act<{ id: string }>({ op: 'add', ...said })
    if (!r) { setTitle(said.title); setDetail(said.detail) }
  }
  const drop = async (id: string) => {
    await act({ op: 'place', id, place: 'TO' })
    open(id)
  }

  return (
    <aside className="rounded-xl border border-gray-200 bg-gray-50 p-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500">Hopper</h2>
      <p className="mb-2 text-xs text-gray-500">What is going on. Drop one into the pipe when you are ready to think it through.</p>
      <form onSubmit={(e) => { e.preventDefault(); void add() }} className="mb-3 space-y-1.5">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="A thought, a problem, an idea…"
          className="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm" />
        {more && (
          <textarea value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} placeholder="Anything more about it"
            className="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm" />
        )}
        <div className="flex items-center gap-2">
          <button type="submit" disabled={!title.trim()} className="rounded-md bg-gray-900 px-3 py-1 text-sm text-white disabled:opacity-40">Add</button>
          {!more && <button type="button" onClick={() => setMore(true)} className="text-xs text-gray-500 hover:text-gray-800">+ more</button>}
        </div>
      </form>

      <ul className="space-y-1.5">
        {waiting.map((t) => (
          <li key={t.id} className={`group rounded-md border bg-white px-2 py-1.5 text-sm ${openId === t.id ? 'border-gray-900' : 'border-gray-200'}`}>
            <button onClick={() => open(t.id)} className="block w-full text-left text-gray-900">{t.title}</button>
            <div className="mt-1 flex items-center gap-3 text-xs">
              <button onClick={() => void drop(t.id)} className="font-medium text-red-700 hover:underline" title="Start on TO: where am I going?">Into the pipe ↓</button>
              <button onClick={() => void backToInbox(t)} className="text-gray-500 hover:text-sky-800 hover:underline"
                title="Not one to think through: process it like an inbox item (snooze, wait for, file it)">Process…</button>
              {t.from === 'inbox' && <span className="text-gray-400">from the inbox</span>}
              {t.from === 'task' && t.ref && <a href={t.ref.split('#')[0]} className="text-gray-400 hover:underline">a task ↗</a>}
            </div>
          </li>
        ))}
        {!waiting.length && <li className="text-xs text-gray-400">Nothing waiting.</li>}
      </ul>

      {said && <p className="mt-3 rounded-md bg-green-50 px-2 py-1 text-xs text-green-900" role="status">{said}</p>}
      <Inputs title="Next’s inbox" note="Think moves it out of the inbox. Process decides it here, as in the inbox." items={data.inputs.filter((i) => i.source === 'inbox')}
        take={async (i) => { const r = await act<{ id: string }>({ op: 'fromInbox', inboxId: i.id }); if (r) open(r.id) }}
        process={(i) => void process(processing === i.id ? null : i.id)} processing={processing} below={processCard} />
      <Inputs title="Porcupin" note="Newest pins. Each stays on its board." items={data.inputs.filter((i) => i.source === 'porcupin')}
        take={async (i) => { const r = await act<{ id: string }>({ op: 'fromSource', source: 'porcupin', ref: i.id, title: i.title }); if (r) open(r.id) }} />
      <Inputs title="Reading" note="Waiting to be read. Each stays on the list." items={data.inputs.filter((i) => i.source === 'reading')}
        take={async (i) => { const r = await act<{ id: string }>({ op: 'fromSource', source: 'reading', ref: i.id, title: i.title }); if (r) open(r.id) }} />
    </aside>
  )
}

function Inputs({ title, note, items, take, process, processing, below }: {
  title: string; note: string; items: Input[]; take: (i: Input) => Promise<void>
  /** Inbox items only: decide it in place (next action, waiting for, snooze…). */
  process?: (i: Input) => void; processing?: string | null; below?: (i: Input) => React.ReactNode
}) {
  if (!items.length) return null
  return (
    <section className="mt-4">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500">{title}</h3>
      <p className="mb-1 text-xs text-gray-400">{note}</p>
      <ul className="space-y-1">
        {items.map((i) => (
          <li key={`${i.source}:${i.id}`} className="text-sm">
           <div className="flex items-center gap-2">
            {i.thumb && <img src={i.thumb} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />}
            <span className="min-w-0 flex-1 truncate text-gray-700" title={i.title}>{i.title}</span>
            {process && (
              <button onClick={() => process(i)} aria-expanded={processing === i.id}
                className={`shrink-0 text-xs hover:underline ${processing === i.id ? 'font-medium text-gray-900' : 'text-gray-500'}`}
                title="Decide it here: do it, next action, waiting for, snooze, someday…">Process</button>
            )}
            <button onClick={() => void take(i)} className="shrink-0 text-xs text-sky-800 hover:underline" title="Into the hopper">Think</button>
           </div>
           {below?.(i)}
          </li>
        ))}
      </ul>
    </section>
  )
}

// ── The code book: your own codes for kinds of situation ─────────────────────

function CodeBook({ data, act, open }: { data: Data; act: <T>(b: object) => Promise<T | null>; open: (id: string) => void }) {
  const [shown, setShown] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [meaning, setMeaning] = useState('')
  const [code, setCode] = useState('')
  const [newMeaning, setNewMeaning] = useState('')
  return (
    <div className="mt-3 border-t border-gray-200 pt-2">
      <button onClick={() => setShown(!shown)} className="text-xs text-gray-500 hover:text-gray-800">
        {shown ? '▾' : '▸'} Code book ({data.codes.length})
      </button>
      {shown && (
        <div className="mt-2 max-w-3xl">
          <p className="mb-2 text-xs text-gray-500">Your codes for kinds of situation, after de Bono’s Code Book. Give a thought a code on its page; here you see what each code means and which thoughts carry it.</p>
          <ul className="divide-y divide-gray-100">
            {data.codes.map((c) => {
              const ts = data.thoughts.filter((t) => t.codes.includes(c.code))
              return (
                <li key={c.code} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1.5 text-sm">
                  <span className="w-16 shrink-0 font-mono font-semibold text-gray-900">{c.code}</span>
                  {editing === c.code ? (
                    <form className="flex flex-1 gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act({ op: 'define', code: c.code, meaning }) !== null) setEditing(null) }}>
                      <input value={meaning} onChange={(e) => setMeaning(e.target.value)} className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-0.5" autoFocus />
                      <button className="text-xs text-gray-900">Save</button>
                    </form>
                  ) : (
                    <button onClick={() => { setEditing(c.code); setMeaning(c.meaning) }} className="min-w-0 flex-1 text-left text-gray-700" title="Change what it means">{c.meaning}</button>
                  )}
                  <span className="flex flex-wrap gap-1">
                    {ts.map((t) => <button key={t.id} onClick={() => open(t.id)} className="rounded border border-gray-200 px-1.5 text-xs text-gray-600 hover:border-gray-500">{t.title}</button>)}
                  </span>
                </li>
              )
            })}
          </ul>
          <form className="mt-2 flex flex-wrap gap-2 text-sm" onSubmit={async (e) => {
            e.preventDefault()
            if (await act({ op: 'define', code, meaning: newMeaning }) !== null) { setCode(''); setNewMeaning('') }
          }}>
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code" className="w-20 rounded border border-gray-300 px-2 py-0.5 font-mono" />
            <input value={newMeaning} onChange={(e) => setNewMeaning(e.target.value)} placeholder="What it means" className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-0.5" />
            <button disabled={!code.trim() || !newMeaning.trim()} className="rounded bg-gray-900 px-3 py-0.5 text-white disabled:opacity-40">Add</button>
          </form>
        </div>
      )}
    </div>
  )
}

/** A thought's codes: chips, and a box to add one. A code new to the book asks what it means. */
function Codes({ t, data, act, open }: { t: Thought; data: Data; act: <T>(b: object) => Promise<T | null>; open: (id: string) => void }) {
  const [code, setCode] = useState('')
  const [meaning, setMeaning] = useState('')
  const book = new Map(data.codes.map((c) => [c.code, c.meaning]))
  const fresh = code.trim() && !book.has(code.trim())
  const set = (codes: string[], meanings: Record<string, string> = {}) => act({ op: 'codes', id: t.id, codes, meanings })
  const same = data.thoughts.filter((x) => x.id !== t.id && x.codes.some((c) => t.codes.includes(c)))
  return (
    <div className="mb-4 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-gray-500">Code</span>
        {t.codes.map((c) => (
          <span key={c} className="inline-flex items-center gap-1 rounded bg-gray-100 px-1.5 py-0.5 text-xs" title={book.get(c)}>
            <span className="font-mono font-semibold text-gray-900">{c}</span>
            <span className="text-gray-600">{book.get(c)}</span>
            <button onClick={() => void set(t.codes.filter((x) => x !== c))} className="text-gray-400 hover:text-red-700" title="Take it off">×</button>
          </span>
        ))}
        <form className="inline-flex flex-wrap items-center gap-1" onSubmit={async (e) => {
          e.preventDefault()
          const c = code.trim()
          if (!c || (fresh && !meaning.trim())) return
          if (await set([...t.codes, c], fresh ? { [c]: meaning } : {}) !== null) { setCode(''); setMeaning('') }
        }}>
          <input value={code} onChange={(e) => setCode(e.target.value)} list="thinki-codes" placeholder="+ code" className="w-20 rounded border border-gray-300 px-1.5 py-0.5 font-mono text-xs" />
          <datalist id="thinki-codes">{data.codes.map((c) => <option key={c.code} value={c.code}>{c.meaning}</option>)}</datalist>
          {fresh && <input value={meaning} onChange={(e) => setMeaning(e.target.value)} placeholder="New code: what it means" className="w-56 rounded border border-gray-300 px-1.5 py-0.5 text-xs" />}
          {code.trim() && <button className="text-xs text-gray-900">Add</button>}
        </form>
      </div>
      {same.length > 0 && (
        <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-gray-500">
          Same code:
          {same.map((x) => <button key={x.id} onClick={() => open(x.id)} className="rounded border border-gray-200 px-1.5 text-gray-700 hover:border-gray-500">{x.title}</button>)}
        </p>
      )}
    </div>
  )
}

// ── The staircase: every thought on its step ────────────────────────────────

function Staircase({ thoughts, showDone, setShowDone, open }: {
  thoughts: Thought[]; showDone: boolean; setShowDone: (v: boolean) => void; open: (id: string) => void
}) {
  const by = useMemo(() => {
    const m: Record<Place, Thought[]> = { IN: [], TO: [], LO: [], PO: [], SO: [], GO: [], DONE: [] }
    for (const t of thoughts) m[t.place].push(t)
    return m
  }, [thoughts])
  return (
    <div>
      {/* Each step sits lower than the one before: the stairs the thinking goes down. */}
      <div className="grid gap-3 md:grid-cols-[1fr_1.25fr_1.25fr_1fr_0.9fr]">
        {STAGES.map((s, i) => {
          const info = STAGE_INFO[s]
          return (
            <section key={s} className="min-w-0 md:mt-[var(--step)]" style={{ ['--step' as string]: `${i * 2.5}rem` }}>
              <header className="mb-2 border-b-2 border-gray-900 pb-1">
                <div className="flex items-center gap-2">
                  <Dot className={info.dot} />
                  <span className="text-lg font-semibold tracking-wide text-gray-900">{s}</span>
                  <span className="ml-auto text-xs text-gray-400">{info.shape}</span>
                </div>
                <p className="text-xs text-gray-500">{info.question}</p>
              </header>
              <ul className="space-y-1.5">
                {by[s].map((t) => {
                  const n = t.steps[s].length
                  return (
                    <li key={t.id}>
                      <button onClick={() => open(t.id)} className="w-full rounded-md border border-gray-200 bg-white px-2 py-1.5 text-left text-sm text-gray-900 hover:border-gray-500">
                        {t.title}
                        {n > 0 && <span className="ml-1.5 text-xs text-gray-400">{n}</span>}
                        {t.codes.length > 0 && <span className="ml-1.5 font-mono text-xs text-gray-500">{t.codes.join(' ')}</span>}
                      </button>
                    </li>
                  )
                })}
                {!by[s].length && <li className="text-xs text-gray-300">—</li>}
              </ul>
            </section>
          )
        })}
      </div>
      <div className="mt-8 border-t border-gray-200 pt-2">
        <button onClick={() => setShowDone(!showDone)} className="text-xs text-gray-500 hover:text-gray-800">
          {showDone ? '▾' : '▸'} Through the pipe ({by.DONE.length})
        </button>
        {showDone && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {by.DONE.map((t) => (
              <li key={t.id}><button onClick={() => open(t.id)} className="rounded border border-gray-200 px-2 py-0.5 text-xs text-gray-600 hover:border-gray-500">{t.title}</button></li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

// ── The workbench: one thought, step by step ────────────────────────────────

function Workbench({ t, data, act, open, close }: { t: Thought; data: Data; act: <T>(b: object) => Promise<T | null>; open: (id: string) => void; close: () => void }) {
  const current: Stage | null = (STAGES as Place[]).includes(t.place) ? (t.place as Stage) : null
  const [expanded, setExpanded] = useState<Stage | null>(current ?? (t.place === 'DONE' ? 'GO' : null))
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(t.title)
  const [detail, setDetail] = useState(t.detail)

  const save = async () => {
    if (await act({ op: 'update', id: t.id, title, detail }) !== null) setEditing(false)
  }
  const step = async (place: Place) => {
    await act({ op: 'place', id: t.id, place })
    if ((STAGES as Place[]).includes(place)) setExpanded(place as Stage)
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start gap-3">
        <button onClick={close} className="pt-1 text-sm text-gray-500 hover:text-gray-900">← All thoughts</button>
        <div className="min-w-0 flex-1">
          {editing ? (
            <form onSubmit={(e) => { e.preventDefault(); void save() }} className="space-y-1.5">
              <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-md border border-gray-300 px-2 py-1 text-lg" />
              <textarea value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} className="w-full rounded-md border border-gray-300 px-2 py-1 text-sm" />
              <div className="flex gap-2 text-sm">
                <button className="rounded-md bg-gray-900 px-3 py-1 text-white">Save</button>
                <button type="button" onClick={() => { setEditing(false); setTitle(t.title); setDetail(t.detail) }} className="text-gray-500">Cancel</button>
              </div>
            </form>
          ) : (
            <button onClick={() => setEditing(true)} className="block text-left" title="Edit">
              <h2 className="text-xl font-semibold text-gray-900">{t.title}</h2>
              {t.detail && <p className="mt-1 whitespace-pre-wrap text-sm text-gray-600">{t.detail}</p>}
            </button>
          )}
          {t.ref && <a href={t.ref} className="mt-1 inline-block text-xs text-sky-800 hover:underline">From {t.from === 'porcupin' ? 'Porcupin' : t.from === 'reading' ? 'Reading' : 'elsewhere'} ↗</a>}
        </div>
        <div className="flex items-center gap-3 pt-1 text-sm">
          <span className="text-gray-500">{PLACE_LABEL[t.place]}</span>
          {t.place === 'IN' && <button onClick={() => void step('TO')} className="font-medium text-red-700 hover:underline">Into the pipe ↓</button>}
          {t.place === 'DONE' && <button onClick={() => void step('GO')} className="text-gray-500 hover:text-gray-900">Back to GO</button>}
          <button onClick={async () => { if (confirm(`Delete “${t.title}” and everything thought about it?`)) { await act({ op: 'delete', id: t.id }); close() } }}
            className="text-gray-400 hover:text-red-700">Delete</button>
        </div>
      </div>

      <Codes t={t} data={data} act={act} open={open} />

      <ol className="space-y-2">
        {STAGES.map((s, i) => {
          const reached = t.place === 'DONE' || (current !== null && STAGES.indexOf(current) >= i)
          return (
            <li key={s} className="md:ml-[var(--step)]" style={{ ['--step' as string]: `${i * 2}rem` }}>
              <Step t={t} stage={s} reached={reached} isCurrent={current === s} open={expanded === s}
                toggle={() => setExpanded(expanded === s ? null : s)} act={act}
                onward={() => void step(nextStage(s))} />
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Step({ t, stage, reached, isCurrent, open, toggle, act, onward }: {
  t: Thought; stage: Stage; reached: boolean; isCurrent: boolean; open: boolean
  toggle: () => void; act: <T>(b: object) => Promise<T | null>; onward: () => void
}) {
  const info = STAGE_INFO[stage]
  const items = t.steps[stage]
  const tools = toolsFor(stage)
  const [tool, setTool] = useState<string>(tools[0].code)
  const [word, setWord] = useState(() => randomWord())
  const [text, setText] = useState('')
  const picked = TOOL_BY_CODE[tool]
  // Claude's suggestions for the tool picked: nothing is written until one is added.
  const [ideas, setIdeas] = useState<{ tool: string; word: string | null; items: string[] } | null>(null)
  const [asking, setAsking] = useState(false)
  const [askError, setAskError] = useState('')
  const ask = async () => {
    setAsking(true); setAskError('')
    try {
      const r = await call<{ items: string[] }>({ op: 'spar', id: t.id, stage, tool, word: tool === 'RANDOM' ? word : undefined })
      setIdeas({ tool, word: tool === 'RANDOM' ? word : null, items: r.items })
    } catch (e) { setAskError((e as Error).message) } finally { setAsking(false) }
  }
  const take = async (text: string) => {
    if (!ideas) return
    const r = await act({ op: 'item', id: t.id, stage, tool: ideas.tool, word: ideas.word ?? undefined, text })
    if (r !== null) setIdeas((x) => x && { ...x, items: x.items.filter((i) => i !== text) })
  }
  // On SO, what was kept on LO and PO comes forward to be weighed and recombined.
  const carried = stage === 'SO' ? [...t.steps.LO, ...t.steps.PO].filter((x) => x.kept) : []

  const add = async () => {
    if (!text.trim()) return
    // Cleared straight away, so the next one can be typed; put back if it did not save.
    const said = text
    setText('')
    const r = await act({ op: 'item', id: t.id, stage, tool, word: tool === 'RANDOM' ? word : undefined, text: said })
    if (r === null) setText(said)
    else if (tool === 'RANDOM') setWord(randomWord(word))
  }

  return (
    <div className={`rounded-xl border ${isCurrent ? 'border-gray-900 bg-white shadow-sm' : 'border-gray-200 bg-white'} ${reached ? '' : 'opacity-60'}`}>
      <button onClick={toggle} className="flex w-full items-center gap-3 px-3 py-2 text-left">
        <Dot className={info.dot} />
        <span className="w-8 text-lg font-semibold tracking-wide text-gray-900">{stage}</span>
        <span className="text-sm text-gray-600">{info.question}</span>
        <span className="ml-auto text-xs text-gray-400">{items.length ? `${items.length} · ${items.filter((x) => x.kept).length} ${stage === 'GO' ? 'sent' : 'kept'}` : info.shape}</span>
      </button>
      {!open && items.some((x) => x.kept) && (
        <ul className="px-3 pb-2 pl-14 text-sm text-gray-700">
          {items.filter((x) => x.kept).map((x, i) => <li key={i}>✓ {x.text}</li>)}
        </ul>
      )}
      {open && (
        <div className="border-t border-gray-100 px-3 pb-3 pt-2">
          <p className="mb-2 text-xs text-gray-500">{info.what}</p>

          {carried.length > 0 && (
            <div className="mb-3 rounded-md bg-gray-50 px-3 py-2">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-gray-500">Carried from LO and PO</p>
              <ul className="space-y-0.5 text-sm text-gray-700">
                {carried.map((x, i) => <li key={i}><ToolTag item={x} /> {x.text}</li>)}
              </ul>
            </div>
          )}

          <ul className="mb-3 space-y-1">
            {items.map((x, i) => (
              <li key={i} className="group flex items-start gap-2 text-sm">
                {stage === 'GO' ? (
                  x.kept
                    ? <span className="w-14 shrink-0 text-xs text-green-700" title="In Next’s inbox">sent ✓</span>
                    : <button onClick={() => void act({ op: 'send', id: t.id, index: i })}
                        className="w-14 shrink-0 rounded bg-blue-700 px-1.5 py-0.5 text-xs text-white hover:bg-blue-800" title="Send to Next’s inbox as a task">→ Next</button>
                ) : (
                  <input type="checkbox" checked={x.kept} title={x.kept ? 'Kept' : 'Keep this one'} className="mt-1"
                    onChange={(e) => void act({ op: 'change', id: t.id, stage, index: i, kept: e.target.checked })} />
                )}
                <span className="min-w-0 flex-1 text-gray-800"><ToolTag item={x} /> {x.text}</span>
                <button onClick={() => void act({ op: 'change', id: t.id, stage, index: i, remove: true })}
                  className="text-gray-300 opacity-0 hover:text-red-700 group-hover:opacity-100" title="Remove">×</button>
              </li>
            ))}
          </ul>

          <div className="mb-2 flex flex-wrap gap-1">
            {tools.map((x) => (
              <button key={x.code} onClick={() => setTool(x.code)} title={`${x.name} (${x.from})`}
                className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${tool === x.code ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 text-gray-700 hover:border-gray-500'}`}>
                {x.dot && <Dot className={x.dot} />}{x.code}
              </button>
            ))}
          </div>
          <p className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-sm text-gray-700">
            <span><span className="font-medium">{picked.name}.</span> {picked.prompt}</span>
            <button onClick={() => void ask()} disabled={asking} className="text-xs text-sky-800 hover:underline disabled:text-gray-400"
              title={`Claude uses ${picked.name} on this thought and suggests a few; you choose what to keep`}>
              {asking ? 'Asking Claude…' : `Ask Claude (${picked.code})`}
            </button>
          </p>
          {askError && <p className="mb-1.5 text-xs text-red-700">{askError}</p>}
          {ideas && ideas.items.length > 0 && (
            <div className="mb-2 rounded-md border border-dashed border-gray-300 px-3 py-2">
              <p className="mb-1 flex text-xs text-gray-500">
                <span>Claude, with {TOOL_BY_CODE[ideas.tool]?.name}{ideas.word ? ` (${ideas.word})` : ''}. Add what is worth keeping.</span>
                <button onClick={() => setIdeas(null)} className="ml-auto text-gray-400 hover:text-gray-800">clear</button>
              </p>
              <ul className="space-y-1">
                {ideas.items.map((x) => (
                  <li key={x} className="flex items-start gap-2 text-sm">
                    <button onClick={() => void take(x)} className="shrink-0 rounded border border-gray-300 px-1.5 text-xs text-gray-700 hover:border-gray-900" title="Add it to this step">+ add</button>
                    <span className="text-gray-800">{x}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {tool === 'RANDOM' && (
            <p className="mb-1.5 text-sm">
              Word: <span className="rounded bg-yellow-100 px-1.5 py-0.5 font-semibold text-gray-900">{word}</span>
              <button onClick={() => setWord(randomWord(word))} className="ml-2 text-xs text-gray-500 hover:text-gray-900">another</button>
            </p>
          )}
          {tool === 'PO' && (
            <ul className="mb-1.5 space-y-0.5 text-xs text-gray-500">
              {PO_KINDS.map((k) => <li key={k.kind}><span className="font-medium text-gray-700">{k.kind}:</span> {k.hint}</li>)}
            </ul>
          )}
          <form onSubmit={(e) => { e.preventDefault(); void add() }} className="flex gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={tool === 'PO' ? 'Po, …' : picked.prompt}
              className="min-w-0 flex-1 rounded-md border border-gray-300 px-2 py-1 text-sm" />
            <button disabled={!text.trim()} className="rounded-md bg-gray-900 px-3 py-1 text-sm text-white disabled:opacity-40">Add</button>
          </form>

          {isCurrent && (
            <div className="mt-3 flex justify-end">
              <button onClick={onward} className="rounded-md border border-gray-900 px-3 py-1 text-sm font-medium text-gray-900 hover:bg-gray-900 hover:text-white">
                {stage === 'GO' ? 'Through the pipe ✓' : `On to ${nextStage(stage)} →`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ToolTag({ item }: { item: Item }) {
  if (!item.tool) return null
  const tool = TOOL_BY_CODE[item.tool]
  return (
    <span className="mr-1 inline-flex items-center gap-1 rounded bg-gray-100 px-1.5 text-xs font-medium text-gray-600" title={tool?.name}>
      {tool?.dot && <Dot className={tool.dot} />}{item.tool}{item.word ? `(${item.word})` : ''}
    </span>
  )
}
