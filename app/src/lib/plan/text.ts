/**
 * The plan as org text. Pure: text in, text out.
 *
 * Today's goals are a checklist under the daily's "Dagens mål" heading, so
 * the day's intentions are kept with the day. Experiments are headings in
 * experiments.org:
 *
 *   * TODO Cold shower every morning
 *   :PROPERTIES:
 *   :ID:         0c1d…
 *   :HYPOTHESIS: If I take a cold shower each morning for 14 days, I'll be alert by 10
 *   :START:      2026-11-18
 *   :UNTIL:      2026-12-02
 *   :NEXT_CHAIN: 5e2a…   (its project in Next, where the next action lives)
 *   :VERDICT:    keep     (once it has ended: keep, adjust or drop)
 *   :END:
 *   - [2026-11-19 Thu] Shorter than planned, but did it
 *
 * TODO while it runs, DONE once it has a verdict of keep or drop. An adjusted
 * experiment starts again with a new end date: an experiment that did not
 * work is a result, not a failure.
 */
import { CHECKBOX } from '@/lib/orgChecklist'

// ── Sections ─────────────────────────────────────────────────────────────────

const levelOf = (l: string) => /^(\*+) /.exec(l)?.[1].length ?? 0

/** The heading matching `re`, and the line after the end of its subtree. */
export function sectionOf(lines: string[], re: RegExp): { at: number; end: number } | null {
  const at = lines.findIndex((l) => levelOf(l) > 0 && re.test(l))
  if (at < 0) return null
  const level = levelOf(lines[at])
  let end = at + 1
  while (end < lines.length && !(levelOf(lines[end]) > 0 && levelOf(lines[end]) <= level)) end++
  return { at, end }
}

// ── Today's goals ────────────────────────────────────────────────────────────

export const GOALS_HEADING = 'Dagens mål'
const GOALS = /^\*+ +(?:(?:TODO|DONE)\s+)?Dagens mål\b/

export type Goal = { raw: string; done: boolean; line: number }

export function goalsIn(text: string): Goal[] {
  const lines = text.split('\n')
  const s = sectionOf(lines, GOALS)
  if (!s) return []
  const out: Goal[] = []
  for (let i = s.at + 1; i < s.end; i++) {
    const m = CHECKBOX.exec(lines[i])
    if (m) out.push({ raw: m[2], done: m[1] === 'X' || m[1] === 'x', line: i + 1 })
  }
  return out
}

/**
 * A goal for the day, at the end of "Dagens mål", which is made, near the
 * top of the daily, if it is not there yet.
 */
export function addGoal(text: string, raw: string): string {
  const item = raw.replace(/[\r\n]+/g, ' ').trim()
  if (!item) throw new Error('Write something to add')
  const lines = text.replace(/\n+$/, '').split('\n')
  let s = sectionOf(lines, GOALS)
  if (!s) {
    // Below the journal, before the review: the journal stays at the top.
    const review = lines.findIndex((l) => /^\*+ +(?:TODO\s+)?Anmeldelse\b/.test(l))
    if (review < 0 && lines[lines.length - 1]?.trim()) lines.push('')
    const at = review < 0 ? lines.length : review
    lines.splice(at, 0, `* ${GOALS_HEADING} [0/0]`, '')
    s = sectionOf(lines, GOALS)!
  }
  if (goalsIn(lines.join('\n')).some((g) => g.raw === item)) return text
  let last = s.at
  for (let i = s.at + 1; i < s.end; i++) if (CHECKBOX.test(lines[i])) last = i
  lines.splice(last + 1, 0, `- [ ] ${item}`)
  const cookie = /\[\d+\/\d+\]/
  if (cookie.test(lines[s.at])) {
    const goals = goalsIn(lines.join('\n'))
    lines[s.at] = lines[s.at].replace(cookie, `[${goals.filter((g) => g.done).length}/${goals.length}]`)
  }
  return lines.join('\n') + '\n'
}

// ── Candidates: open items in the horizon notes ──────────────────────────────

export type Candidate = { raw: string; under: string | null }

/**
 * What a horizon note still has open: unticked checkboxes and TODO headings,
 * with the heading each sits under. These are what a day's goals are picked from.
 */
export function openItems(text: string): Candidate[] {
  const out: Candidate[] = []
  let under: string | null = null
  for (const line of text.split('\n')) {
    const h = /^\*+ +(?:(TODO|NEXT|WAIT|DONE|CANCELLED)\s+)?(.*?)\s*(?:\[\d+\/\d+\]|\[\d+%\])?\s*(?::[\w@:]+:)?\s*$/.exec(line)
    if (h) {
      under = h[2] || null
      if (h[1] && h[1] !== 'DONE' && h[1] !== 'CANCELLED' && h[2]) out.push({ raw: h[2], under: null })
      continue
    }
    const m = CHECKBOX.exec(line)
    if (m && m[1] === ' ' && m[2].length <= 200) out.push({ raw: m[2], under })
  }
  return out
}

// ── Experiments ──────────────────────────────────────────────────────────────

export type Verdict = 'keep' | 'adjust' | 'drop'

export type Experiment = {
  id: string
  title: string
  hypothesis: string
  start: string | null
  until: string | null
  chain: string | null
  verdict: Verdict | null
  running: boolean
  /** Observations, oldest first: "[2026-11-19 Thu] …" lines without the dash. */
  log: string[]
}

const PROP = /^\s*:([A-Za-z_-]+):\s*(.*?)\s*$/

type Block = { start: number; end: number; exp: Experiment }

function blocks(lines: string[]): Block[] {
  const out: Block[] = []
  for (let i = 0; i < lines.length; i++) {
    const h = /^\* +(?:(TODO|DONE)\s+)?(.*?)\s*$/.exec(lines[i])
    if (!h) continue
    let end = i + 1
    while (end < lines.length && levelOf(lines[end]) !== 1) end++
    const exp: Experiment = { id: '', title: h[2], hypothesis: '', start: null, until: null, chain: null, verdict: null, running: h[1] !== 'DONE', log: [] }
    let drawer = false
    for (let j = i + 1; j < end; j++) {
      const l = lines[j]
      if (/^\s*:PROPERTIES:\s*$/.test(l)) { drawer = true; continue }
      if (drawer) {
        if (/^\s*:END:\s*$/.test(l)) { drawer = false; continue }
        const p = PROP.exec(l)
        if (!p) continue
        const k = p[1].toUpperCase()
        if (k === 'ID') exp.id = p[2]
        else if (k === 'HYPOTHESIS') exp.hypothesis = p[2]
        else if (k === 'START') exp.start = p[2] || null
        else if (k === 'UNTIL') exp.until = p[2] || null
        else if (k === 'NEXT_CHAIN') exp.chain = p[2] || null
        else if (k === 'VERDICT' && ['keep', 'adjust', 'drop'].includes(p[2])) exp.verdict = p[2] as Verdict
        continue
      }
      const item = /^\s*-\s+(\[\d{4}-\d{2}-\d{2}[^\]]*\].*)$/.exec(l)
      if (item) exp.log.push(item[1])
    }
    // Only headings that are experiments: an ID and a hypothesis or dates.
    if (exp.id && (exp.hypothesis || exp.until)) out.push({ start: i, end, exp })
  }
  return out
}

export const experimentsIn = (text: string): Experiment[] => blocks(text.split('\n')).map((b) => b.exp)

const stamp = (date: string) => `[${date} ${new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })}]`
const flat = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00`)
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE')
}

export function newExperiment(text: string, e: { id: string; title: string; hypothesis: string; start: string; days: number; chain: string | null }): string {
  const title = flat(e.title)
  if (!title) throw new Error('An experiment needs a name')
  const props = [
    `:ID: ${e.id}`,
    `:HYPOTHESIS: ${flat(e.hypothesis)}`,
    `:START: ${e.start}`,
    `:UNTIL: ${addDays(e.start, e.days)}`,
    ...(e.chain ? [`:NEXT_CHAIN: ${e.chain}`] : []),
  ]
  return `${text.replace(/\n+$/, '')}\n\n* TODO ${title}\n:PROPERTIES:\n${props.join('\n')}\n:END:\n`
}

function withBlock(text: string, id: string, edit: (lines: string[], b: Block) => void): string {
  const lines = text.split('\n')
  const b = blocks(lines).find((x) => x.exp.id === id)
  if (!b) throw new Error('That experiment is no longer in experiments.org. Reload it.')
  edit(lines, b)
  return lines.join('\n')
}

/** An observation, dated, at the end of the experiment's log. */
export function logExperiment(text: string, id: string, date: string, note: string): string {
  const said = flat(note)
  if (!said) throw new Error('Write the observation first')
  return withBlock(text, id, (lines, b) => {
    let at = b.end
    while (at > b.start + 1 && !lines[at - 1].trim()) at--
    lines.splice(at, 0, `- ${stamp(date)} ${said}`)
  })
}

function setProp(lines: string[], b: Block, key: string, value: string) {
  const drawerEnd = lines.findIndex((l, i) => i > b.start && i < b.end && /^\s*:END:\s*$/.test(l))
  for (let i = b.start + 1; i < drawerEnd; i++) {
    const p = PROP.exec(lines[i])
    if (p && p[1].toUpperCase() === key) { lines[i] = `:${key}: ${value}`; return }
  }
  lines.splice(drawerEnd, 0, `:${key}: ${value}`)
}

/**
 * The verdict at the end of an experiment. Keep and drop close it; adjust
 * starts it again for `days` more from `date`, with what changes in the note.
 */
export function judgeExperiment(text: string, id: string, verdict: Verdict, date: string, note: string, days: number): string {
  const said = flat(note)
  const word = { keep: 'Keep', adjust: 'Adjust', drop: 'Drop' }[verdict]
  let out = withBlock(text, id, (lines, b) => {
    setProp(lines, b, 'VERDICT', verdict)
    if (verdict === 'adjust') {
      setProp(lines, b, 'START', date)
      setProp(lines, b, 'UNTIL', addDays(date, days))
    } else {
      lines[b.start] = lines[b.start].replace(/^\* +(?:TODO\s+)?/, '* DONE ')
    }
  })
  out = logExperiment(out, id, date, `${word}${said ? `: ${said}` : ''}`)
  return out
}
