'use client'
/**
 * A story, played one step at a time: the map draws itself in, with the line
 * to say beside it. Recall shows where the next piece goes without its words;
 * you say it, reveal it and grade yourself, and the weakest steps come back
 * first. Say it back blanks the box names in the whole story.
 */
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Story } from '../data/story'
import type { GradeView, Grades } from '../store'
import { Stage } from './Stage'
import { Linked } from './terms'
import { Seg, api, btn, btnOn, card, label, msg, primary } from './bits'

export type StoryPlayerProps = { story: Story; grades: Grades; step?: number }
type Mode = 'story' | 'next' | 'say'

export default function StoryPlayer({ story, grades: initial, step }: StoryPlayerProps) {
  const [mode, setMode] = useState<Mode>('story')
  const [grades, setGrades] = useState<Grades>(initial)
  return (
    <div className="mx-auto max-w-[1600px] space-y-3 px-4 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/cyber" className="text-sm text-gray-500 hover:text-sky-800">← Cyber</Link>
        <h1 className="text-xl font-semibold text-gray-900">{story.title}</h1>
        <Seg ariaLabel="Mode" value={mode} onChange={setMode} options={[['story', 'Story'], ['next', 'What comes next?'], ['say', 'Say it back']]} />
      </div>
      {mode === 'story' && <Player story={story} start={step ?? 0} />}
      {mode === 'next' && <Recall story={story} grades={grades} onGrade={(n, g) => setGrades((x) => ({ ...x, [n]: g }))} />}
      {mode === 'say' && <SayBack story={story} />}
    </div>
  )
}

function Script({ story, n }: { story: Story; n: number }) {
  if (n === 0) {
    return (
      <>
        <span className={label}>Start and end here</span>
        <h2 className="text-2xl font-semibold leading-tight text-gray-900">{story.failsafe.title}</h2>
        <div className="border-l-2 border-sky-600 pl-3"><div className={`${label} text-sky-700`}>If you forget everything else</div><p className="text-lg text-gray-900"><Linked text={story.failsafe.say} /></p></div>
        <p className="text-sm text-gray-600"><Linked text={story.failsafe.note} /></p>
        <p className="text-sm text-gray-500">Press Play or the right arrow key to draw the story one box at a time.</p>
      </>
    )
  }
  const s = story.steps[n - 1]
  return (
    <>
      <span className={label}>{n <= story.partOneEnd ? 'Part one · one attack' : 'Part two · zoom out'} · step {n}</span>
      <h2 className="text-2xl font-semibold leading-tight text-gray-900">{s.title}</h2>
      <div className="draw border-l-2 border-gray-300 pl-3"><div className={label}>Draw</div><p className="text-sm text-gray-800"><Linked text={s.draw} /></p></div>
      <div className="border-l-2 border-sky-600 pl-3"><div className={`${label} text-sky-700`}>Say</div><p className="say text-lg leading-snug text-gray-900"><Linked text={s.say} /></p></div>
      <p className="note text-sm text-gray-600"><Linked text={s.note} /></p>
      {s.term && <dl className="note rounded-lg bg-sky-50 p-2.5 text-sm"><dt className="font-mono text-[11px] font-semibold tracking-wider text-sky-700">{s.term[0]}</dt><dd className="text-gray-800"><Linked text={s.term[1]} /></dd></dl>}
    </>
  )
}

function Failsafe() {
  const box = (x: number, w: number, t: string, k: string, cls: string, rx = 3) => (
    <g><rect x={x} y={30} width={w} height={54} rx={rx} className={cls} /><text x={x + w / 2} y={54} textAnchor="middle" className="fill-gray-900 font-mono text-[12px]">{t}</text>
      <text x={x + w / 2} y={72} textAnchor="middle" className="fill-gray-500 font-mono text-[8px] tracking-[.15em]">{k}</text></g>
  )
  return (
    <svg viewBox="0 0 920 200" className="block h-auto w-full min-w-[600px]" role="img" aria-label="Failsafe. Signals, decide, act, all built and run as code.">
      <line x1={240} y1={57} x2={365} y2={57} className="stroke-sky-700" strokeWidth={2} /><path d="M365,57 L357,53 L357,61 Z" className="fill-sky-700" />
      <line x1={550} y1={57} x2={675} y2={57} className="stroke-sky-700" strokeWidth={2} /><path d="M675,57 L667,53 L667,61 Z" className="fill-sky-700" />
      {box(60, 180, 'Signals', 'SEE IT', 'fill-white stroke-sky-600 [stroke-width:2.4]')}
      {box(365, 185, 'Decide', 'HUMAN + AI', 'fill-white stroke-violet-600 [stroke-width:2.4]', 14)}
      {box(675, 185, 'Act', 'STOP IT', 'fill-white stroke-rose-600 [stroke-width:2.4]')}
      {[150, 457, 767].map((x) => <line key={x} x1={x} y1={84} x2={x} y2={126} className="stroke-sky-700" strokeDasharray="4 3" />)}
      <rect x={60} y={130} width={800} height={44} rx={3} className="fill-sky-50 stroke-emerald-700 [stroke-width:2.4]" />
      <text x={460} y={150} textAnchor="middle" className="fill-gray-900 font-mono text-[12px]">Built and run as code. That is me.</text>
      <text x={460} y={166} textAnchor="middle" className="fill-gray-500 font-mono text-[8px] tracking-[.15em]">PLATFORM</text>
    </svg>
  )
}

function Player({ story, start }: { story: Story; start: number }) {
  const N = story.steps.length
  const [n, setN] = useState(Math.max(0, Math.min(N, start)))
  const [playing, setPlaying] = useState(false)
  const [present, setPresent] = useState(false)
  const fig = useRef<HTMLDivElement>(null)

  const go = useCallback((m: number) => setN(Math.max(0, Math.min(N, m))), [N])

  // Play: each step stays up long enough to say its line.
  useEffect(() => {
    if (!playing) return
    if (n >= N) { setPlaying(false); return }
    const say = n === 0 ? '' : story.steps[n - 1].say
    const t = setTimeout(() => setN((x) => x + 1), n === 0 ? 600 : Math.min(9000, 2600 + say.length * 45))
    return () => clearTimeout(t)
  }, [playing, n, N, story])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return
      if (e.key === 'ArrowRight') { setPlaying(false); go(n + 1); e.preventDefault() }
      else if (e.key === 'ArrowLeft') { setPlaying(false); go(n - 1); e.preventDefault() }
      else if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) { setPlaying((p) => !p); e.preventDefault() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [n, go])

  // On a narrow screen, keep the new piece in view.
  useEffect(() => {
    const f = fig.current
    if (!f || f.scrollWidth <= f.clientWidth + 4) return
    const el = f.querySelector('.new') as SVGGraphicsElement | null
    const svg = f.querySelector('svg')
    if (!el || !svg) return
    const r = el.getBoundingClientRect(), fr = f.getBoundingClientRect()
    f.scrollBy({ left: r.left + r.width / 2 - (fr.left + fr.width / 2), behavior: 'smooth' })
  }, [n])

  const dot = (i: number) => (
    <button key={i} type="button" onClick={() => { setPlaying(false); go(i) }} aria-label={i === 0 ? 'Failsafe' : `Step ${i}. ${story.steps[i - 1].title}`} title={i === 0 ? 'Failsafe' : story.steps[i - 1].title}
      aria-current={i === n ? 'step' : undefined}
      className={`h-6 w-6 rounded border font-mono text-[10px] tabular-nums ${i === n ? 'border-sky-700 bg-sky-700 text-white' : i < n ? 'border-sky-200 bg-sky-50 text-gray-800' : 'border-gray-200 bg-white text-gray-500'}`}>
      {i === 0 ? '!' : i}
    </button>
  )
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, k) => a + k)

  return (
    <div className={`grid items-start gap-4 ${present ? 'xl:grid-cols-[minmax(0,1fr)_30rem]' : 'xl:grid-cols-[minmax(0,1fr)_24rem]'}`}>
      <div className="min-w-0 space-y-3">
        <div ref={fig} className={`${card} overflow-x-auto p-2`}>
          {n === 0 ? <Failsafe /> : <Stage story={story} n={n} animate shadeMine label={`${story.title}, step ${n}`} />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className={btn} onClick={() => { setPlaying(false); go(n - 1) }} disabled={n === 0}>← Back</button>
          <button className={primary} onClick={() => { if (n >= N) setN(0); setPlaying((p) => !p) }}>{playing ? '❚❚ Pause' : '▶ Play'}</button>
          <button className={btn} onClick={() => { setPlaying(false); go(n + 1) }} disabled={n === N}>Next →</button>
          <button className={present ? btnOn : btn} aria-pressed={present} onClick={() => setPresent((p) => !p)} title="Hide the notes and show only the line to say">Present</button>
          <span className="ml-auto font-mono text-xs tabular-nums text-gray-500">{n === 0 ? 'Failsafe' : `Step ${n} of ${N}`}</span>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div><div className={label}>Failsafe</div><div className="flex gap-0.5">{dot(0)}</div></div>
          <div><div className={label}>Part one · one attack</div><div className="flex flex-wrap gap-0.5">{range(1, story.partOneEnd).map(dot)}</div></div>
          <div><div className={label}>Part two · zoom out</div><div className="flex flex-wrap gap-0.5">{range(story.partOneEnd + 1, N).map(dot)}</div></div>
        </div>
      </div>
      <aside className={`${card} flex min-w-0 flex-col gap-3 p-4 ${present ? '[&_.draw]:hidden [&_.note]:hidden [&_.say]:text-2xl' : ''}`} aria-live="polite">
        <Script story={story} n={n} />
      </aside>
    </div>
  )
}

/** The step to practise next: never tried first, then missed, shaky, got it, oldest first. */
function pickNext(N: number, grades: Grades): number {
  const order = Array.from({ length: N }, (_, k) => {
    const g = grades[k + 1]
    return { n: k + 1, rank: g ? g.grade : -1, t: g ? new Date(g.gradedAt).getTime() : 0 }
  })
  order.sort((a, b) => a.rank - b.rank || a.t - b.t || a.n - b.n)
  return order[0].n
}

function Recall({ story, grades, onGrade }: { story: Story; grades: Grades; onGrade: (n: number, g: GradeView) => void }) {
  const N = story.steps.length
  const [q, setQ] = useState(() => pickNext(N, grades))
  const [shown, setShown] = useState(false)
  const [err, setErr] = useState('')
  const s = story.steps[q - 1]

  const ask = (m: number) => { setQ(m); setShown(false); setErr('') }
  const grade = async (g: 0 | 1 | 2) => {
    try {
      const res = await api<{ grade: GradeView }>('grades', 'POST', { story: story.id, step: q, grade: g })
      const next = { ...grades, [q]: res.grade }
      onGrade(q, res.grade)
      ask(pickNext(N, next))
    } catch (e) { setErr(msg(e)) }
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-3">
        <div className={`${card} overflow-x-auto p-2`}>
          {shown ? <Stage story={story} n={q} animate label={`Step ${q} revealed`} /> : <Stage story={story} n={q - 1} ghost={q} label={`Before step ${q}, with an outline of what comes next`} />}
        </div>
        <div>
          <div className={`${label} mb-1`}>Your last grade per step. Tap one to practise it.</div>
          <div className="flex flex-wrap gap-0.5">
            {story.steps.map((st, k) => {
              const g = grades[k + 1]?.grade
              return (
                <button key={k} type="button" onClick={() => ask(k + 1)} title={st.title}
                  aria-label={`Step ${k + 1}${g === undefined ? ', not tried' : `, ${['missed', 'shaky', 'got it'][g]}`}`}
                  className={`h-6 w-6 rounded border font-mono text-[10px] tabular-nums ${k + 1 === q ? 'ring-2 ring-sky-600' : ''} ${g === 2 ? 'border-emerald-300 bg-emerald-100 text-emerald-900' : g === 1 ? 'border-amber-300 bg-amber-100 text-amber-900' : g === 0 ? 'border-rose-300 bg-rose-100 text-rose-900' : 'border-gray-200 bg-white text-gray-500'}`}>
                  {k + 1}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      <aside className={`${card} flex min-w-0 flex-col gap-3 p-4`} aria-live="polite">
        <span className={label}>Step {q} of {N} · {q <= story.partOneEnd ? 'Part one' : 'Part two'}</span>
        {!shown ? (
          <>
            <h2 className="text-2xl font-semibold text-gray-900">What goes here?</h2>
            <p className="text-sm text-gray-600">The dashed outline shows where the new piece sits. Say out loud what you draw and the line you say. Then reveal it.</p>
            {q > 1 && <p className="text-sm text-gray-500">The step before was <b className="text-gray-800">{story.steps[q - 2].title}</b>.</p>}
            <div><button className={primary} onClick={() => setShown(true)}>Reveal</button></div>
          </>
        ) : (
          <>
            <h2 className="text-2xl font-semibold text-gray-900">{s.title}</h2>
            <div className="border-l-2 border-gray-300 pl-3"><div className={label}>Draw</div><p className="text-sm text-gray-800"><Linked text={s.draw} /></p></div>
            <div className="border-l-2 border-sky-600 pl-3"><div className={`${label} text-sky-700`}>Say</div><p className="text-lg leading-snug text-gray-900"><Linked text={s.say} /></p></div>
            <div className={label}>How did you do?</div>
            <div className="flex flex-wrap gap-2">
              <button className={`${btn} border-rose-300`} onClick={() => grade(0)}>Missed it</button>
              <button className={`${btn} border-amber-300`} onClick={() => grade(1)}>Shaky</button>
              <button className={`${btn} border-emerald-400`} onClick={() => grade(2)}>Got it</button>
            </div>
          </>
        )}
        {err && <p className="text-sm text-rose-700">{err}</p>}
      </aside>
    </div>
  )
}

function SayBack({ story }: { story: Story }) {
  const [hide, setHide] = useState(true)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button className={hide ? btnOn : btn} aria-pressed={hide} onClick={() => { setHide((h) => !h); setOpen(new Set()) }}>Hide the box names</button>
        <span className="text-sm text-gray-500">Say it aloud without stopping. Tap a grey blank to check it.</span>
      </div>
      <div className={`${card} max-w-3xl space-y-4 p-5 text-lg leading-relaxed text-gray-900`}>
        {story.sayBack.map((p, pi) => {
          const parts = p.split(/\[([^\]]+)\]/)
          return (
            <p key={pi}>
              {parts.map((t, i) => {
                if (i % 2 === 0) return <Linked key={i} text={t} />
                const k = `${pi}.${i}`
                const blank = hide && !open.has(k)
                return (
                  <button key={i} type="button" onClick={() => toggle(k)}
                    className={`mx-0.5 rounded px-1 font-mono text-[0.85em] ${blank ? 'inline-block min-w-[5em] select-none bg-gray-200 text-transparent' : 'bg-sky-50 text-gray-900'}`}>
                    {t}
                  </button>
                )
              })}
            </p>
          )
        })}
      </div>
    </div>
  )
}
