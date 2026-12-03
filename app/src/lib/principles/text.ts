/**
 * Principles as org text. Pure: text in, text out.
 *
 * principles.org holds one top-level heading per principle. A principle is
 * made actionable by an if-then: the moment it applies (WHEN) and what to do
 * then (THEN). Practising it, or noticing too late, is logged under it:
 *
 *   * [[id:…][be cool]]
 *   :PROPERTIES:
 *   :ID:    3f0e…
 *   :WHEN:  my voice speeds up
 *   :THEN:  exhale, drop my shoulders, "let me think about it"
 *   :TODAY: 2026-11-18      (chosen for that day; else the rotation picks)
 *   :PAUSED: t              (out of the rotation for now)
 *   :END:
 *   - [2026-11-18 Wed] practised: noticed early at dinner
 *   - [2026-11-19 Thu] missed: only noticed afterwards
 */

export type Practice = { date: string; ok: boolean; note: string }

export type Principle = {
  id: string
  /** The heading, links and all. */
  raw: string
  when: string
  then: string
  paused: boolean
  /** The day it was chosen for, if any. */
  today: string | null
  log: Practice[]
}

const PROP = /^\s*:([A-Za-z_-]+):\s*(.*?)\s*$/
const LOG = /^\s*-\s+\[(\d{4}-\d{2}-\d{2})[^\]]*\]\s+(practised|missed):?\s*(.*)$/

type Block = { start: number; end: number; p: Principle }

function blocks(lines: string[]): Block[] {
  const out: Block[] = []
  for (let i = 0; i < lines.length; i++) {
    const h = /^\* +(.*?)\s*$/.exec(lines[i])
    if (!h) continue
    let end = i + 1
    while (end < lines.length && !/^\* /.test(lines[end])) end++
    const p: Principle = { id: '', raw: h[1], when: '', then: '', paused: false, today: null, log: [] }
    let drawer = false
    for (let j = i + 1; j < end; j++) {
      const l = lines[j]
      if (/^\s*:PROPERTIES:\s*$/.test(l)) { drawer = true; continue }
      if (drawer) {
        if (/^\s*:END:\s*$/.test(l)) { drawer = false; continue }
        const m = PROP.exec(l)
        if (!m) continue
        const k = m[1].toUpperCase()
        if (k === 'ID') p.id = m[2]
        else if (k === 'WHEN') p.when = m[2]
        else if (k === 'THEN') p.then = m[2]
        else if (k === 'PAUSED') p.paused = /^(t|yes|true)$/i.test(m[2])
        else if (k === 'TODAY') p.today = /^\d{4}-\d{2}-\d{2}$/.test(m[2]) ? m[2] : null
        continue
      }
      const g = LOG.exec(l)
      if (g) p.log.push({ date: g[1], ok: g[2] === 'practised', note: g[3].trim() })
    }
    if (p.id) out.push({ start: i, end, p })
  }
  return out
}

export const principlesIn = (text: string): Principle[] => blocks(text.split('\n')).map((b) => b.p)

const flat = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()
const stamp = (date: string) => `[${date} ${new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })}]`

function setProp(lines: string[], b: Block, key: string, value: string | null) {
  let open = -1, close = -1
  for (let i = b.start + 1; i < b.end; i++) {
    if (open < 0 && /^\s*:PROPERTIES:\s*$/.test(lines[i])) open = i
    else if (open >= 0 && /^\s*:END:\s*$/.test(lines[i])) { close = i; break }
  }
  for (let i = open + 1; open >= 0 && i < close; i++) {
    const m = PROP.exec(lines[i])
    if (m && m[1].toUpperCase() === key) {
      if (value === null || value === '') lines.splice(i, 1)
      else lines[i] = `:${key}: ${value}`
      return
    }
  }
  if (value === null || value === '') return
  if (open < 0) lines.splice(b.start + 1, 0, ':PROPERTIES:', `:${key}: ${value}`, ':END:')
  else lines.splice(close, 0, `:${key}: ${value}`)
}

export type PrincipleEdit =
  | { op: 'add'; id: string; raw: string; when?: string; then?: string }
  | { op: 'update'; id: string; raw?: string; when?: string; then?: string; paused?: boolean }
  | { op: 'delete'; id: string }
  | { op: 'pick'; id: string; date: string }
  | { op: 'log'; id: string; date: string; ok: boolean; note?: string }

/** Applies one edit to principles.org's text. */
export function editPrinciples(text: string, e: PrincipleEdit): string {
  const lines = text.replace(/\n+$/, '').split('\n')
  if (e.op === 'add') {
    const raw = flat(e.raw).replace(/^\*+\s*/, '')
    if (!raw) throw new Error('A principle needs a name')
    const props = [`:ID: ${e.id}`, ...(e.when?.trim() ? [`:WHEN: ${flat(e.when)}`] : []), ...(e.then?.trim() ? [`:THEN: ${flat(e.then)}`] : [])]
    return `${lines.join('\n')}\n* ${raw}\n:PROPERTIES:\n${props.join('\n')}\n:END:\n`
  }
  const all = blocks(lines)
  const b = all.find((x) => x.p.id === e.id)
  if (!b) throw new Error('That principle is no longer in principles.org. Reload it.')
  if (e.op === 'delete') {
    lines.splice(b.start, b.end - b.start)
  } else if (e.op === 'update') {
    // Bottom of the drawer upwards is not needed: setProp re-finds the drawer each time.
    if (e.when !== undefined) setProp(lines, blocks(lines).find((x) => x.p.id === e.id)!, 'WHEN', flat(e.when))
    if (e.then !== undefined) setProp(lines, blocks(lines).find((x) => x.p.id === e.id)!, 'THEN', flat(e.then))
    if (e.paused !== undefined) setProp(lines, blocks(lines).find((x) => x.p.id === e.id)!, 'PAUSED', e.paused ? 't' : null)
    if (e.raw !== undefined) {
      const raw = flat(e.raw).replace(/^\*+\s*/, '')
      if (!raw) throw new Error('A principle needs a name')
      lines[b.start] = `* ${raw}`
    }
  } else if (e.op === 'pick') {
    // One principle a day: the pick moves.
    for (const x of [...blocks(lines)].reverse()) if (x.p.today) setProp(lines, x, 'TODAY', null)
    setProp(lines, blocks(lines).find((x) => x.p.id === e.id)!, 'TODAY', e.date)
  } else {
    const x = blocks(lines).find((y) => y.p.id === e.id)!
    let at = x.end
    while (at > x.start + 1 && !lines[at - 1].trim()) at--
    const note = flat(e.note ?? '')
    lines.splice(at, 0, `- ${stamp(e.date)} ${e.ok ? 'practised' : 'missed'}${note ? `: ${note}` : ''}`)
  }
  return lines.join('\n') + '\n'
}

const dayNumber = (date: string) => Math.floor(new Date(`${date}T12:00:00Z`).getTime() / 86_400_000)

/**
 * The principle for a day: the one chosen for it, or else the rotation, which
 * goes through the unpaused principles one a day in the note's order.
 */
export function principleFor(list: Principle[], date: string): Principle | null {
  const chosen = list.find((p) => p.today === date)
  if (chosen) return chosen
  const active = list.filter((p) => !p.paused)
  return active.length ? active[dayNumber(date) % active.length] : null
}
