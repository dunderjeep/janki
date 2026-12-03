'use client'
/**
 * The Cyber dashboard. One map in the middle that does two jobs: how an MDR
 * company like Defendable stops an attack, and the same roles in your own
 * set-up. Around it, the OWASP Top 10 placed on that map with janki's status
 * for each, the checks on your own systems, and how your rehearsal is going.
 */
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { AREAS, CHECKS, CHECK_BY, type CheckDef } from '../data/checks'
import { OWASP, OWASP_EDITION, type OwaspRisk } from '../data/owasp'
import { ONE_PHISH as S, ancestors, labelOf, partOf, stepOf, type Edge, type Fs } from '../data/story'
import { TERM_BY } from '../data/terms'
import type { Grades, ResultView } from '../store'
import { Stage } from './Stage'
import { Detail, type DetailTarget } from './Detail'
import { DEEP_EDGE, edgeKey } from '../data/deep'
import { Linked } from './terms'
import { Pill, Seg, ago, api, btn, card, label, msg, primary, shownOf, worstOf, type Shown } from './bits'

export type DashboardProps = {
  results: Record<string, ResultView>
  grades: Grades
  /** The address the live checks probe, and where they run from. */
  probing: string
  where: string
}

type Lens = 'all' | 'me' | 'yours' | 'fs' | 'owasp'
const OWN: Record<string, string> = {
  me: 'Yours. A Software & Platform Engineer builds and runs this.', def: 'Defendable’s. You build the tools it uses.',
  cust: 'The customer’s. Defendable watches it but does not run it.', att: 'The adversary.', out: 'Outside Defendable. You connect to it.',
  law: 'Rules Defendable and its customers must follow.', std: 'Shared language. You use it in the work.',
}
const LANES: Record<string, string> = { cust: 'Customer column', sensor: 'Sensors', plat: 'Platform', people: 'People', build: 'Build row' }

export default function Dashboard(props: DashboardProps) {
  const [results, setResults] = useState(props.results)
  const [part, setPart] = useState<1 | 2>(1)
  const [lens, setLens] = useState<Lens>('all')
  const [sel, setSel] = useState<string | null>(null)
  /** The box or arrow open in the detail modal. */
  const [detail, setDetail] = useState<DetailTarget | null>(null)
  const [risk, setRisk] = useState<string | null>(null)
  /** A part of the guide strip picked on Everything: Signals, Decide, Act or Platform. */
  const [fsPick, setFsPick] = useState<Fs | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')

  const shown = (id: string) => shownOf(id, results[id])
  const riskShown = (r: OwaspRisk): Shown | 'design' => (r.checks.length ? worstOf(r.checks.map(shown))! : 'design')
  const boxStatus = (id: string) => worstOf(CHECKS.filter((c) => c.box === id).map((c) => shown(c.id)))

  const run = async () => {
    setRunning(true); setError('')
    try { setResults((await api<{ results: Record<string, ResultView> }>('run', 'POST')).results) } catch (e) { setError(msg(e)) }
    setRunning(false)
  }

  const counts = useMemo(() => {
    const c: Record<Shown, number> = { ok: 0, warn: 0, fail: 0, na: 0, unchecked: 0, stale: 0 }
    for (const d of CHECKS) c[shown(d.id)]++
    return c
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results])
  const owaspCounts = OWASP.map(riskShown)
  const lastLive = Object.values(results).filter((r) => r.source === 'live').map((r) => r.checkedAt).sort().pop()
  const green = Object.values(props.grades).filter((g) => g.grade === 2).length

  const activeRisk = OWASP.find((r) => r.code === risk) ?? null
  const classFor = (id: string): string => {
    const i = S.info[id]
    let c = id === sel ? 'sel ' : ''
    if (lens === 'all' && fsPick) return c + (i?.fs === fsPick ? `fs-${fsPick}` : 'dim')
    if (!i) return c + (lens === 'all' ? '' : 'dim')
    if (lens === 'me') c += i.own === 'me' ? 'hi' : 'dim'
    else if (lens === 'fs') c += i.fs ? `fs-${i.fs}` : 'dim'
    else if (lens === 'owasp') c += activeRisk?.boxes.includes(id) ? 'hi' : 'dim'
    else if (lens === 'yours') {
      const st = boxStatus(id)
      c += st === 'ok' ? 'st-ok' : st === 'warn' || st === 'stale' ? 'st-warn' : st === 'fail' ? 'st-fail' : i.yours ? 'hi' : 'dim'
    }
    return c
  }

  // With a guide part picked, an arrow stays lit when it touches that part. Act in
  // Part one has no box of its own: it is the contain arrow.
  const edgeClass = (e: Edge): string => {
    if (lens !== 'all' || !fsPick) return ''
    if (fsPick === 'act' && e.cls === 'resp') return 'fs-act'
    const touches = [e.from, e.to].some((id) => id && S.info[id]?.fs === fsPick)
    return touches ? '' : 'dim'
  }

  const pickRisk = (code: string) => {
    const next = risk === code ? null : code
    setRisk(next)
    if (next) { setLens('owasp'); setPart(1) } else if (lens === 'owasp') setLens('all')
  }
  const pickBox = (id: string) => { setSel(id); if (partOf(S, id) !== part) setPart(partOf(S, id)) }
  /** A click on the map: select the box (its panel below) and open its details. */
  const openBox = (id: string) => { pickBox(id); setDetail({ kind: 'box', id }) }
  const openEdge = (key: string) => setDetail({ kind: 'edge', key })
  const openDetail = (t: DetailTarget) => { if (t.kind === 'box') pickBox(t.id); setDetail(t) }

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 px-4 py-4">
      {/* Header and the four numbers that matter */}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-gray-900">Cyber</h1>
          <p className="text-sm text-gray-500">One map for how attacks get stopped, and for your own systems.</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-500">Probes <span className="font-mono">{props.probing}</span> from {props.where}</span>
          <button className={primary} onClick={run} disabled={running}>{running ? 'Checking…' : 'Run checks'}</button>
        </div>
      </div>
      {error && <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat title={`OWASP Top 10 · janki`} href="#owasp">
          <Counts items={[['ok', owaspCounts.filter((s) => s === 'ok').length], ['warn', owaspCounts.filter((s) => s === 'warn' || s === 'stale').length], ['fail', owaspCounts.filter((s) => s === 'fail').length]]} />
          <span className="text-xs text-gray-500">{owaspCounts.filter((s) => s === 'unchecked').length} not checked · {owaspCounts.filter((s) => s === 'design').length} design only</span>
        </Stat>
        <Stat title="My systems" href="#systems">
          <Counts items={[['ok', counts.ok], ['warn', counts.warn + counts.stale], ['fail', counts.fail]]} />
          <span className="text-xs text-gray-500">{counts.unchecked} of {CHECKS.length} not looked at yet</span>
        </Stat>
        <Stat title="Rehearsal · One Phish" href="/cyber/one-phish">
          <div className="flex flex-wrap gap-0.5" aria-label={`${green} of ${S.steps.length} steps got right last time`}>
            {S.steps.map((_, i) => {
              const g = props.grades[i + 1]?.grade
              return <span key={i} className={`h-3 w-3 rounded-sm ${g === 2 ? 'bg-emerald-500' : g === 1 ? 'bg-amber-400' : g === 0 ? 'bg-rose-500' : 'bg-gray-200'}`} />
            })}
          </div>
          <span className="text-xs text-gray-500">{green} of {S.steps.length} got right · play or drill it</span>
        </Stat>
        <Stat title="Last live check">
          <span className="text-lg font-semibold text-gray-900">{lastLive ? ago(lastLive) : 'Never'}</span>
          <span className="text-xs text-gray-500">{lastLive ? new Date(lastLive).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'Press Run checks to probe the site'}</span>
        </Stat>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_28rem]">
        {/* The map */}
        <section className={`${card} min-w-0 p-3`} aria-label="Map">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Seg ariaLabel="Which part" value={part} onChange={(v) => { setPart(v); setSel(null) }} options={[[1, 'One attack'], [2, 'Zoomed out']]} />
            <Seg ariaLabel="Lens" value={lens} onChange={(v) => { setLens(v); setFsPick(null); if (v !== 'owasp') setRisk(null) }}
              options={[['all', 'Everything'], ['me', 'My role'], ['yours', 'Your setup'], ['fs', 'Failsafe'], ...(activeRisk ? [['owasp', activeRisk.code] as [Lens, string]] : [])]} />
            <Link href="/cyber/one-phish" className={`${btn} ml-auto`}>Play the story ▶</Link>
          </div>
          {lens === 'all' && <Guide pick={fsPick} onPick={(f) => setFsPick((x) => (x === f ? null : f))} part={part} />}
          <div className="overflow-x-auto">
            <Stage story={S} n={part === 1 ? S.partOneEnd : S.steps.length} classFor={classFor} edgeClass={edgeClass} onPick={openBox}
              onPickEdge={openEdge} edgeHasDetail={(k) => k in DEEP_EDGE} label="The One Phish map" />
          </div>
          <Legend lens={lens} risk={activeRisk} />
          <BoxPanel id={sel} results={results} lens={lens} onPick={pickBox} onDetail={openDetail} />
          <Detail target={detail} onOpen={openDetail} onClose={() => setDetail(null)} />
        </section>

        {/* OWASP Top 10 */}
        <section id="owasp" className={`${card} min-w-0 p-3`} aria-label="OWASP Top 10">
          <div className="mb-2 flex items-baseline gap-2">
            <h2 className="text-base font-semibold text-gray-900">OWASP Top 10 <span className="font-normal text-gray-500">{OWASP_EDITION}</span></h2>
            <span className="ml-auto text-xs text-gray-500">Status is janki’s</span>
          </div>
          <ol className="divide-y divide-gray-100">
            {OWASP.map((r) => {
              const st = riskShown(r)
              const open = risk === r.code
              return (
                <li key={r.code}>
                  <button type="button" onClick={() => pickRisk(r.code)} aria-expanded={open}
                    className={`flex w-full items-start gap-2 rounded-md px-1.5 py-1.5 text-left hover:bg-gray-50 ${open ? 'bg-sky-50/60' : ''}`}>
                    <span className="mt-0.5 w-8 shrink-0 font-mono text-xs font-semibold text-sky-700">{r.code}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-gray-900">{r.name}{r.change?.startsWith('New') && <span className="ml-1.5 rounded bg-violet-50 px-1 py-px align-middle font-mono text-[9px] font-semibold uppercase tracking-wider text-violet-700">New</span>}</span>
                      <span className="block text-xs text-gray-500">{r.short}</span>
                    </span>
                    {st === 'design' ? <span className="mt-0.5 shrink-0 font-mono text-[10px] uppercase tracking-wider text-gray-400">Design</span> : <Pill s={st} className="mt-0.5" />}
                  </button>
                  {open && <RiskDetail r={r} results={results} onPick={pickBox} />}
                </li>
              )
            })}
          </ol>
        </section>
      </div>

      {/* Your own systems */}
      <section id="systems" aria-label="My systems" className="space-y-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="text-base font-semibold text-gray-900">My systems</h2>
          <span className="text-xs text-gray-500">You are the SOC. Live checks probe janki; the rest you look at and mark.</span>
        </div>
        <div className="grid gap-3 lg:grid-cols-3">
          {AREAS.map((a) => (
            <div key={a.id} className={`${card} min-w-0 p-3`}>
              <div className="mb-1 flex items-baseline gap-2">
                <h3 className="text-sm font-semibold text-gray-900">{a.title}</h3>
                <span className="text-xs text-gray-500">{a.sub}</span>
              </div>
              <ul className="divide-y divide-gray-100">
                {CHECKS.filter((c) => c.area === a.id).map((c) => (
                  <CheckRow key={c.id} def={c} result={results[c.id]} onChange={(r) => setResults((x) => ({ ...x, [c.id]: r }))} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function Stat({ title, href, children }: { title: string; href?: string; children: React.ReactNode }) {
  const inner = <><span className={label}>{title}</span>{children}</>
  const cls = `${card} flex min-w-0 flex-col gap-1 p-3`
  return href ? <a href={href} className={`${cls} hover:border-sky-600`}>{inner}</a> : <div className={cls}>{inner}</div>
}

function Counts({ items }: { items: [Shown, number][] }) {
  return (
    <div className="flex items-baseline gap-3 font-mono tabular-nums">
      {items.map(([s, n]) => (
        <span key={s} className={`text-lg font-semibold ${n === 0 ? 'text-gray-300' : s === 'ok' ? 'text-emerald-700' : s === 'fail' ? 'text-rose-700' : 'text-amber-700'}`}>
          {n}<span className="ml-0.5 text-[10px] font-normal uppercase tracking-wider">{s}</span>
        </span>
      ))}
    </div>
  )
}

/**
 * The failsafe as a strip above the map: Signals, Decide, Act, on a Platform
 * floor. Picking a part lights its boxes on the map and dims the rest.
 */
const GUIDE: { fs: Fs; name: string; sub: string; cls: string; on: string }[] = [
  { fs: 'sig', name: 'Signals', sub: 'see it', cls: 'border-sky-600 rounded-md', on: 'bg-sky-50' },
  { fs: 'dec', name: 'Decide', sub: 'human + AI', cls: 'border-violet-600 rounded-2xl', on: 'bg-violet-50' },
  { fs: 'act', name: 'Act', sub: 'stop it', cls: 'border-rose-600 rounded-md', on: 'bg-rose-50' },
]
function Guide({ pick, onPick, part }: { pick: Fs | null; onPick: (f: Fs) => void; part: 1 | 2 }) {
  const b = (fs: Fs, cls: string, on: string, name: string, sub: string, wide = false) => (
    <button type="button" aria-pressed={pick === fs} onClick={() => onPick(fs)}
      className={`flex min-w-0 flex-col items-center border-2 px-2 py-1.5 transition-opacity ${cls} ${pick === fs ? on : 'bg-white'} ${pick && pick !== fs ? 'opacity-40' : ''} ${wide ? 'w-full' : 'flex-1'}`}>
      <span className="font-mono text-sm text-gray-900">{name}</span>
      <span className="font-mono text-[9px] uppercase tracking-widest text-gray-500">{sub}</span>
    </button>
  )
  const hint = !pick ? 'The whole map in four words. Pick one to light up its boxes.'
    : pick === 'act' && part === 1 ? 'In one attack, Act is the red contain arrow. Zoom out to see SOAR and the IR team.'
    : pick === 'floor' ? 'Everything here is built and run as code. That is the job.'
    : pick === 'dec' ? 'The rule, the case, AI triage and the analyst. AI suggests. A human decides.'
    : pick === 'sig' ? 'The sensors and the pipes that carry what they saw. They decide nothing.'
    : 'Playbooks and the IR team. They stop it.'
  return (
    <div className="mb-3 space-y-1.5" aria-label="The failsafe guide">
      <div className="flex items-center gap-1.5">
        {GUIDE.map((g, i) => (
          <span key={g.fs} className="contents">
            {i > 0 && <span aria-hidden className="shrink-0 text-sky-700">→</span>}
            {b(g.fs, g.cls, g.on, g.name, g.sub)}
          </span>
        ))}
      </div>
      {b('floor', 'border-emerald-700 rounded-md', 'bg-emerald-50', 'Built and run as code. That is me.', 'platform', true)}
      <p className="text-xs text-gray-500">{hint}</p>
    </div>
  )
}

function Legend({ lens, risk }: { lens: Lens; risk: OwaspRisk | null }) {
  const sw = (cls: string, t: string) => <span className="inline-flex items-center gap-1"><i className={`inline-block h-2.5 w-2.5 rounded-sm border-2 ${cls}`} />{t}</span>
  const text: Record<Lens, React.ReactNode> = {
    all: 'Click any box to see where it lives, what it connects to, and what plays its part for you.',
    me: 'Shaded: what a Software & Platform Engineer builds and runs.',
    yours: <span className="flex flex-wrap gap-3">{sw('border-emerald-600', 'Your check is OK')}{sw('border-amber-500', 'Warn or stale')}{sw('border-rose-600', 'Failing')}{sw('border-sky-600', 'Plays a part, not checked')}</span>,
    fs: <span className="flex flex-wrap gap-3">{sw('border-sky-600', 'Signals · see it')}{sw('border-violet-600', 'Decide · human + AI')}{sw('border-rose-600', 'Act · stop it')}{sw('border-emerald-700', 'Floor · built as code')}</span>,
    owasp: risk ? `${risk.code} ${risk.name} lands here.` : '',
  }
  return <div className="mt-2 min-h-[1.25rem] text-xs text-gray-500">{text[lens]}</div>
}

function Chip({ id, onPick, mine }: { id: string; onPick: (id: string) => void; mine?: boolean }) {
  return (
    <button type="button" onClick={() => onPick(id)}
      className={`rounded border px-1.5 py-0.5 font-mono text-[11px] hover:border-sky-600 hover:text-sky-800 ${mine ? 'border-sky-600 bg-sky-50 text-sky-800' : 'border-gray-200 bg-white text-gray-700'}`}>
      {labelOf(S, id)}
    </button>
  )
}

/** An arrow's verb; with details, a link that opens them. */
function Verb({ e, onDetail }: { e: Edge; onDetail: (t: DetailTarget) => void }) {
  const k = edgeKey(e)
  const text = e.lab ?? e.verb
  if (!k || !(k in DEEP_EDGE)) return <span className="italic text-gray-500">{text}</span>
  return <button type="button" onClick={() => onDetail({ kind: 'edge', key: k })} className="italic text-sky-700 underline decoration-dotted underline-offset-2 hover:text-sky-900">{text}</button>
}

/** A box's address: inside, beside, its arrows, whose it is, and what plays its part for you. */
function BoxPanel({ id, results, lens, onPick, onDetail }: { id: string | null; results: Record<string, ResultView>; lens: Lens; onPick: (id: string) => void; onDetail: (t: DetailTarget) => void }) {
  if (!id) return null
  const i = S.info[id]
  if (!i) return null
  const p = partOf(S, id)
  const term = i.term ? TERM_BY[i.term] : null
  const inside = p === 1 ? (i.seam ? [...ancestors(S, i.seam), i.seam] : []) : ancestors(S, id)
  const beside = p === 1
    ? S.boxes.filter((b) => b.part === 1 && b.id !== id && S.info[b.id]?.lane === i.lane).map((b) => b.id)
    : Object.keys(S.parent).filter((k) => S.parent[k] === S.parent[id] && k !== id)
  const kids = Object.keys(S.parent).filter((k) => S.parent[k] === id)
  const ins = S.edges.filter((e) => e.to === id && e.from), outs = S.edges.filter((e) => e.from === id && e.to)
  const step = stepOf(S, id)
  const checks = CHECKS.filter((c) => c.box === id)
  const mine = (x: string) => S.info[x]?.own === 'me'
  const L = ({ t }: { t: string }) => <div className={`${label} mb-1`}>{t}</div>

  return (
    <div className="mt-3 grid gap-4 border-t border-gray-100 pt-3 text-sm md:grid-cols-2">
      <div className="space-y-3">
        <div>
          <div className={label}>{p === 1 ? 'One attack' : 'Zoomed out'}</div>
          <h3 className="text-lg font-semibold text-gray-900">{labelOf(S, id)}</h3>
          <button type="button" onClick={() => onDetail({ kind: 'box', id })} className="text-xs text-sky-700 hover:underline">How it works in practice ›</button>
          {term && <div className="text-xs text-gray-500"><Linked text={term.k} /> stands for {term.x}</div>}
        </div>
        <p className="text-gray-700"><Linked text={i.role} /></p>
        <div><L t="Whose is it" /><p className="text-gray-700">{OWN[i.own]}</p></div>
        {step && <div><L t="What you say when you draw it" /><p className="border-l-2 border-sky-600 pl-2 italic text-gray-800"><Linked text={S.steps[step - 1].say} /></p>
          <Link href={`/cyber/one-phish?step=${step}`} className={`${btn} mt-2 inline-block`}>Play from step {step}</Link></div>}
      </div>
      <div className="space-y-3">
        <div><L t="Inside" />
          <div className="flex flex-wrap items-center gap-1">
            {inside.length ? inside.map((x, k) => <span key={x} className="contents">{k > 0 && <span className="text-gray-400">›</span>}<Chip id={x} onPick={onPick} mine={mine(x)} /></span>) : <span className="text-xs text-gray-500">The outermost ring.</span>}
            {p === 1 && i.lane && <><span className="text-gray-400">›</span><span className="font-mono text-[11px] text-gray-500">{LANES[i.lane]}</span></>}
          </div>
          {i.madeBy && <p className="mt-1 text-xs text-gray-500">Runs at the customer. Made by <Chip id={i.madeBy} onPick={onPick} /></p>}
        </div>
        {kids.length > 0 && <div><L t="Contains" /><div className="flex flex-wrap gap-1">{kids.map((x) => <Chip key={x} id={x} onPick={onPick} mine={mine(x)} />)}</div></div>}
        <div><L t="Beside" /><div className="flex flex-wrap gap-1">{beside.length ? beside.map((x) => <Chip key={x} id={x} onPick={onPick} mine={mine(x)} />) : <span className="text-xs text-gray-500">Nothing else at this level.</span>}</div></div>
        <div><L t="Arrows" />
          {ins.length + outs.length ? (
            <ul className="space-y-1">
              {ins.map((e, k) => <li key={`i${k}`} className="flex flex-wrap items-baseline gap-1.5"><span className="font-mono text-sky-700">←</span><Chip id={e.from!} onPick={onPick} /><Verb e={e} onDetail={onDetail} /></li>)}
              {outs.map((e, k) => <li key={`o${k}`} className="flex flex-wrap items-baseline gap-1.5"><span className="font-mono text-sky-700">→</span><Chip id={e.to!} onPick={onPick} /><Verb e={e} onDetail={onDetail} /></li>)}
            </ul>
          ) : <span className="text-xs text-gray-500">Placed, not connected.</span>}
        </div>
        {(i.yours || checks.length > 0) && (
          <div className={`rounded-lg p-2.5 ${lens === 'yours' ? 'bg-sky-50' : 'bg-gray-50'}`}>
            <L t="In your setup" />
            {i.yours && <p className="text-gray-800"><Linked text={i.yours} /></p>}
            {checks.length > 0 && (
              <ul className="mt-1.5 space-y-1">
                {checks.map((c) => <li key={c.id} className="flex items-center gap-2 text-xs"><Pill s={shownOf(c.id, results[c.id])} /><a href="#systems" className="text-gray-700 hover:text-sky-800">{c.title}</a></li>)}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function RiskDetail({ r, results, onPick }: { r: OwaspRisk; results: Record<string, ResultView>; onPick: (id: string) => void }) {
  return (
    <div className="space-y-2.5 px-1.5 pb-3 pt-1 text-sm">
      {r.change && <p className="text-xs font-medium text-violet-700">{r.change}</p>}
      <p className="text-gray-700"><Linked text={r.what} /></p>
      <div><div className={`${label} mb-0.5`}>In the story</div><p className="text-gray-700"><Linked text={r.story} /></p>
        <div className="mt-1 flex flex-wrap gap-1">{r.boxes.map((b) => <Chip key={b} id={b} onPick={onPick} />)}</div></div>
      <div><div className={`${label} mb-0.5`}>In janki</div><p className="text-gray-700"><Linked text={r.janki} /></p></div>
      {r.checks.length > 0 ? (
        <ul className="space-y-1.5">
          {r.checks.map((id) => {
            const res = results[id], def = CHECK_BY[id]
            return (
              <li key={id} className="rounded-md bg-gray-50 p-2">
                <div className="flex items-center gap-2"><Pill s={shownOf(id, res)} /><span className="text-xs font-medium text-gray-900">{def.title}</span></div>
                {res ? <p className="mt-1 text-xs text-gray-600">{res.summary} <span className="text-gray-400">· {ago(res.checkedAt)}</span></p>
                  : <p className="mt-1 text-xs text-gray-500">{def.how === 'live' ? 'Press Run checks.' : 'Look at it under My systems and mark it.'}</p>}
              </li>
            )
          })}
        </ul>
      ) : <p className="text-xs text-gray-500">A design risk. No check can prove it; a threat model and review can.</p>}
    </div>
  )
}

function CheckRow({ def, result, onChange }: { def: CheckDef; result?: ResultView; onChange: (r: ResultView) => void }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [hist, setHist] = useState<ResultView[] | null>(null)
  const s = shownOf(def.id, result)

  const mark = async (status: 'ok' | 'warn' | 'fail' | 'na') => {
    setBusy(true); setErr('')
    try { onChange((await api<{ result: ResultView }>(`checks/${def.id}`, 'POST', { status, note })).result); setNote('') } catch (e) { setErr(msg(e)) }
    setBusy(false)
  }
  const loadHist = async () => {
    try { setHist((await api<{ history: ResultView[] }>(`checks/${def.id}/history`)).history) } catch (e) { setErr(msg(e)) }
  }

  return (
    <li className="py-1.5">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-2 text-left">
        <Pill s={s} className="mt-0.5 w-[5.5rem] justify-center" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-gray-900">{def.title}{def.owasp && <span className="ml-1.5 font-mono text-[10px] text-sky-700">{def.owasp}</span>}</span>
          {result && <span className="block truncate text-xs text-gray-500">{result.summary} · {ago(result.checkedAt)}</span>}
        </span>
      </button>
      {open && (
        <div className="ml-[6rem] mt-1.5 space-y-2 text-xs">
          <p className="text-gray-600"><Linked text={def.why} /></p>
          {def.steps && <p className="rounded bg-gray-50 p-2 font-mono text-[11px] text-gray-700">{def.steps}</p>}
          {result && result.evidence.length > 0 && (
            <table className="w-full text-left">
              <tbody>
                {result.evidence.map((e, k) => (
                  <tr key={k} className="border-t border-gray-100 align-top">
                    <td className="py-0.5 pr-2 text-gray-600">{e.ok === undefined ? '·' : e.ok ? <span className="text-emerald-700">✓</span> : <span className="text-rose-700">✗</span>} {e.label}</td>
                    <td className="break-all py-0.5 font-mono text-[11px] text-gray-800">{e.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {result && <p className="text-gray-400">{result.source === 'manual' ? 'Marked by you' : `Ran ${result.ranWhere}`} · {new Date(result.checkedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
          {def.how === 'manual' && (
            <div className="space-y-1.5">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note, e.g. 3 high in sharp, fix pending" aria-label={`Note for ${def.title}`}
                className="w-full rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-900 focus:border-sky-600 focus:outline-none" />
              <div className="flex flex-wrap gap-1.5">
                <button className={btn} disabled={busy} onClick={() => mark('ok')}>It’s fine</button>
                <button className={btn} disabled={busy} onClick={() => mark('warn')}>Needs work</button>
                <button className={btn} disabled={busy} onClick={() => mark('fail')}>It’s bad</button>
                <button className={btn} disabled={busy} onClick={() => mark('na')}>Doesn’t apply</button>
              </div>
            </div>
          )}
          {result && (hist ? (
            <ul className="space-y-0.5">{hist.map((h, k) => <li key={k} className="flex items-center gap-2"><Pill s={h.status} /><span className="text-gray-500">{ago(h.checkedAt)}</span><span className="truncate text-gray-600">{h.summary}</span></li>)}</ul>
          ) : <button className="text-sky-700 hover:underline" onClick={loadHist}>History</button>)}
          {err && <p className="text-rose-700">{err}</p>}
        </div>
      )}
    </li>
  )
}
