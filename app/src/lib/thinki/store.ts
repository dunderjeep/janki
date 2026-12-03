/**
 * THINKi's thoughts, kept as org in thinki.org beside your other notes, so
 * search, the org editor and the graph all see them. Nothing is stored anywhere else.
 *
 *   * Should I take the Specify contract?
 *   :PROPERTIES:
 *   :THINK_ID: …
 *   :PLACE:    PO              IN (the hopper), TO, LO, PO, SO, GO or DONE
 *   :CREATED:  [2026-12-01 Tue 10:00]
 *   :END:
 *   What the thought was when it came in.
 *   ** TO
 *   - [ ] AGO: know by Friday whether it pays for the move
 *   ** LO
 *   - [X] CAF: the lease ends in March           [X] = kept: it carries forward
 *   - [ ] OPV: what the kids want
 *   ** PO
 *   - [ ] RANDOM(kite): …
 *   ** GO
 *   - [X] ACTION: email Anna by Friday            on GO, [X] = sent to Next
 */
import { randomUUID } from 'node:crypto'
import { getProperty, noteAt, nowStamp, setProperty, subtreeEnd, timestampText, updateNoteAt, NOTE, type Heading, type NoteRecord } from 'notes/server'
import { ChainError } from '../chains/errors'
import { capture, INBOX, pathOf, processItem } from '../chains/gtd'
import { itemLine, parseItem, STAGES, TOOL_BY_CODE, type Item, type Place, type Stage } from './tools'

export const THINKI_NOTE = process.env.NOTES_THINKI ?? 'thinki.org'
const PLACES: Place[] = ['IN', ...STAGES, 'DONE']

export type Thought = {
  id: string
  title: string
  detail: string
  place: Place
  created: string | null
  /** Where it came from: inbox, porcupin or reading. */
  from: string | null
  /** A link back to the pin or the article it came from. */
  ref: string | null
  /** Its codes from your code book. */
  codes: string[]
  steps: Record<Stage, Item[]>
}

/** What the hopper offers from elsewhere: Next's inbox, recent pins, what is waiting to be read. */
export type Input = { id: string; title: string; created: string | null; source: 'inbox' | 'porcupin' | 'reading'; thumb?: string }

const emptySteps = (): Record<Stage, Item[]> => ({ TO: [], LO: [], PO: [], SO: [], GO: [] })
const placeOf = (v: string | null): Place => (v && (PLACES as string[]).includes(v) ? (v as Place) : 'IN')
const createdOf = (v: string | null) => {
  const m = v && /(\d{4}-\d{2}-\d{2})[^\]]*?(\d{1,2}:\d{2})?\]/.exec(v)
  return m ? `${m[1]}${m[2] ? ` ${m[2].padStart(5, '0')}` : ''}` : null
}

function readThought(hs: Heading[], start: number): Thought {
  const h = hs[start]
  const steps = emptySteps()
  for (let i = start + 1; i < subtreeEnd(hs, start); i++) {
    const s = hs[i]
    if (s.level !== 2 || !(STAGES as string[]).includes(s.title)) continue
    for (const line of (s.body ?? '').split('\n')) {
      const it = parseItem(line)
      if (it) steps[s.title as Stage].push(it)
    }
  }
  return {
    id: getProperty(h, 'THINK_ID') ?? `pos:${start + 1}`,
    title: h.title,
    detail: (h.body ?? '').trim(),
    place: placeOf(getProperty(h, 'PLACE')),
    created: createdOf(getProperty(h, 'CREATED')),
    from: getProperty(h, 'FROM'),
    ref: getProperty(h, 'REF'),
    codes: (getProperty(h, 'CODE') ?? '').split(/\s+/).filter(Boolean),
    steps,
  }
}

export async function listThoughts(did: string): Promise<Thought[]> {
  const found = await noteAt(did, THINKI_NOTE)
  if (!found) return []
  const hs = found.note.headings
  const out: Thought[] = []
  hs.forEach((h, i) => { if (h.level === 1) out.push(readThought(hs, i)) })
  return out
}

/** Next's inbox items, offered to the hopper as inputs. */
export async function inboxInputs(did: string): Promise<Input[]> {
  const found = await noteAt(did, INBOX)
  if (!found) return []
  return found.note.headings
    .filter((h) => h.level === 1 && !h.todo?.match(/^(DONE|CANCELLED)$/) && getProperty(h, 'CHAIN_ID'))
    .filter((h) => !h.scheduled || h.scheduled.date <= new Date().toISOString().slice(0, 10))
    .map((h) => ({ id: getProperty(h, 'CHAIN_ID')!, title: h.title, created: createdOf(getProperty(h, 'CREATED')), source: 'inbox' as const }))
}

// ── Writing ───────────────────────────────────────────────────────────────────

const line = (v: unknown, max: number, what: string): string => {
  const t = typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ').trim() : ''
  if (!t) throw new ChainError(`${what} is missing`)
  if (t.length > max) throw new ChainError(`${what} is too long`)
  return t
}
const block = (v: unknown, max: number): string => {
  const t = typeof v === 'string' ? v.replace(/\r/g, '').trim() : ''
  if (t.length > max) throw new ChainError('That is too long')
  // A line starting with * would become a heading in org.
  return t.split('\n').map((l) => (/^\*+\s/.test(l) ? ` ${l}` : l)).join('\n')
}
const stageOf = (v: unknown): Stage => {
  if (!(STAGES as unknown[]).includes(v)) throw new ChainError('Which step?')
  return v as Stage
}

async function edit<T>(did: string, change: (note: NoteRecord) => T): Promise<T> {
  return (await updateNoteAt(did, THINKI_NOTE, change, {
    create: () => ({ $type: NOTE, title: 'THINKi', path: THINKI_NOTE, headings: [], createdAt: new Date().toISOString() }),
  })) as T
}

function locate(note: NoteRecord, id: string): { start: number; end: number } {
  const hs = note.headings
  const start = hs.findIndex((h, i) => h.level === 1 && (getProperty(h, 'THINK_ID') ?? `pos:${i + 1}`) === id)
  if (start < 0) throw new ChainError('That thought is no longer there. Reload the page.', 404)
  return { start, end: subtreeEnd(hs, start) }
}

/** The step's heading under the thought, made in TO…GO order if it is not there yet. */
function stepHeading(note: NoteRecord, id: string, stage: Stage): Heading {
  const { start, end } = locate(note, id)
  const hs = note.headings
  for (let i = start + 1; i < end; i++) if (hs[i].level === 2 && hs[i].title === stage) return hs[i]
  // Before the first later step, else at the end of the thought.
  let at = end
  for (let i = start + 1; i < end; i++) {
    if (hs[i].level === 2 && STAGES.indexOf(hs[i].title as Stage) > STAGES.indexOf(stage)) { at = i; break }
  }
  const h: Heading = { level: 2, title: stage }
  hs.splice(at, 0, h)
  return h
}

/** Rewrites the step's item lines; other lines under it are left where they are. */
function changeItems(h: Heading, change: (items: Item[]) => void) {
  const lines = h.body ? h.body.split('\n') : []
  const items: Item[] = []
  const rest: string[] = []
  for (const l of lines) {
    const it = parseItem(l)
    if (it) items.push(it)
    else if (l.trim()) rest.push(l)
  }
  change(items)
  const body = [...rest, ...items.map(itemLine)].join('\n')
  if (body) h.body = body
  else delete h.body
}

export async function addThought(did: string, title: unknown, detail?: unknown, from?: string, ref?: string): Promise<{ id: string }> {
  const t = line(title, 300, 'The thought')
  const d = block(detail, 20_000)
  const id = randomUUID()
  await edit(did, (note) => {
    const properties = [{ key: 'THINK_ID', value: id }, { key: 'PLACE', value: 'IN' }, { key: 'CREATED', value: timestampText(nowStamp()) }]
    if (from) properties.push({ key: 'FROM', value: from })
    if (ref) properties.push({ key: 'REF', value: ref })
    note.headings.push({ level: 1, title: t, properties, ...(d ? { body: d } : {}) })
  })
  return { id }
}

/** Takes an item out of Next's inbox and drops it in the hopper; the inbox copy goes to the trash, where it can be restored. */
export async function fromInbox(did: string, inboxId: string): Promise<{ id: string }> {
  const found = await noteAt(did, INBOX)
  const h = found?.note.headings.find((x) => x.level === 1 && getProperty(x, 'CHAIN_ID') === inboxId)
  if (!h) throw new ChainError('That inbox item is no longer there. Reload the page.', 404)
  const made = await addThought(did, h.title, h.body ?? '', 'inbox')
  await processItem(did, inboxId, { kind: 'trash' })
  return made
}

/**
 * A task from Next or Dough (Daily's Coming up, the Do list) into the hopper.
 * The task stays where it is, with its date; the thought links to its project.
 * Thinking about the same task twice opens the thought already there.
 */
export async function fromTask(did: string, place: string, taskId: string): Promise<{ id: string; already?: boolean }> {
  if (place !== 'life' && place !== 'money') throw new ChainError('Which list?')
  const found = await noteAt(did, pathOf(place))
  const hs = found?.note.headings ?? []
  const at = hs.findIndex((x) => getProperty(x, 'CHAIN_ID') === taskId)
  if (at < 0) throw new ChainError('That task is no longer there. Reload the page.', 404)
  // Its project: the level-1 heading above it (or itself, a project or a loose task).
  let top = at
  while (top > 0 && hs[top].level > 1) top--
  const front = getProperty(hs[top], 'CHAIN_ID')
  const href = top !== at && front ? `/project/${front}` : place === 'money' ? '/dough' : '/next'
  const ref = `${href}#task=${taskId}`
  const mine = (await listThoughts(did)).find((t) => t.ref === ref && t.place !== 'DONE')
  if (mine) return { id: mine.id, already: true }
  const h = hs[at]
  const title = h.title.replace(/<\d{4}-\d{2}-\d{2}[^>]*>/g, '').trim() || h.title
  return addThought(did, title, h.body ?? '', 'task', ref)
}

/**
 * A thought still in the hopper back out to Next's inbox, to process there
 * (snooze it, wait for it, file it). Only before it has gone down the steps.
 */
export async function toInbox(did: string, id: string): Promise<{ inboxId: string }> {
  const t = (await listThoughts(did)).find((x) => x.id === id)
  if (!t) throw new ChainError('That thought is no longer there. Reload the page.', 404)
  if (t.place !== 'IN' || Object.values(t.steps).some((l) => l.length)) throw new ChainError('It is already on the steps: finish it there')
  const inboxId = await capture(did, t.title, t.detail || undefined)
  await deleteThought(did, id)
  return { inboxId }
}

export async function updateThought(did: string, id: string, title: unknown, detail: unknown): Promise<void> {
  const t = line(title, 300, 'The thought')
  const d = block(detail, 20_000)
  await edit(did, (note) => {
    const h = note.headings[locate(note, id).start]
    h.title = t
    if (d) h.body = d
    else delete h.body
  })
}

export async function setPlace(did: string, id: string, place: unknown): Promise<void> {
  if (!(PLACES as unknown[]).includes(place)) throw new ChainError('Which step?')
  await edit(did, (note) => { setProperty(note.headings[locate(note, id).start], 'PLACE', place as string) })
}

export async function deleteThought(did: string, id: string): Promise<void> {
  await edit(did, (note) => {
    const { start, end } = locate(note, id)
    note.headings.splice(start, end - start)
  })
}

export async function addItem(did: string, id: string, stage: unknown, raw: { tool?: unknown; word?: unknown; text?: unknown }): Promise<void> {
  const s = stageOf(stage)
  const tool = typeof raw.tool === 'string' && TOOL_BY_CODE[raw.tool] ? raw.tool : null
  const word = tool && typeof raw.word === 'string' && /^[\p{L}\p{N} -]{1,40}$/u.test(raw.word.trim()) ? raw.word.trim() : null
  const text = line(raw.text, 1000, 'The item')
  await edit(did, (note) => changeItems(stepHeading(note, id, s), (items) => { items.push({ kept: false, tool, word, text }) }))
}

/** Changes item `index` (its place among the step's items): kept, its text, or gone. */
export async function changeItem(did: string, id: string, stage: unknown, index: number, change: { kept?: unknown; text?: unknown; remove?: unknown }): Promise<void> {
  const s = stageOf(stage)
  await edit(did, (note) => changeItems(stepHeading(note, id, s), (items) => {
    const it = items[index]
    if (!it) throw new ChainError('That item is no longer there. Reload the page.', 404)
    if (change.remove) { items.splice(index, 1); return }
    if (typeof change.kept === 'boolean') it.kept = change.kept
    if (change.text !== undefined) it.text = line(change.text, 1000, 'The item')
  }))
}

/**
 * Sends GO item `index` to Next's inbox as a task, with what was concluded
 * (the kept SO items) under it, and ticks it as sent.
 */
export async function sendAction(did: string, id: string, index: number): Promise<{ title: string }> {
  const found = await noteAt(did, THINKI_NOTE)
  if (!found) throw new ChainError('That thought is no longer there. Reload the page.', 404)
  const { start } = locate(found.note, id)
  const t = readThought(found.note.headings, start)
  const it = t.steps.GO[index]
  if (!it) throw new ChainError('That action is no longer there. Reload the page.', 404)
  if (it.kept) throw new ChainError('That one has gone to Next already')
  const so = t.steps.SO.filter((x) => x.kept).map((x) => `- ${x.text}`)
  const detail = [`From THINKi: ${t.title}`, ...(so.length ? ['', 'So:', ...so] : [])].join('\n')
  await capture(did, it.text, detail)
  await changeItem(did, id, 'GO', index, { kept: true })
  return { title: it.text }
}

// ── Inputs from Porcupin and Reading ────────────────────────────────────────

/**
 * Takes a pin or a reading item into the hopper. Unlike the inbox, it stays
 * where it is: the thought keeps a link back (:REF:), and the hopper stops
 * offering it once it has been taken.
 */
export async function fromSource(did: string, source: 'porcupin' | 'reading', ref: string, title: unknown, detail?: unknown): Promise<{ id: string }> {
  if (!/^[\w-]{1,64}$/.test(ref)) throw new ChainError('Which one?')
  const href = source === 'porcupin' ? `/porcupin?pin=${ref}` : `/reading?d=${ref}`
  const d = block(detail, 5000)
  return addThought(did, title, [d, href].filter(Boolean).join('\n\n'), source, href)
}

// ── The code book ──────────────────────────────────────────────────────────

/**
 * Your own code book, after de Bono's: a short code for a kind of thinking
 * situation, and what it means. Kept in thinki-codes.org, one heading per code:
 *
 *   * Get more information before deciding
 *   :PROPERTIES:
 *   :CODE: 1/3
 *   :END:
 */
export const CODES_NOTE = process.env.NOTES_THINKI_CODES ?? 'thinki-codes.org'
export type Code = { code: string; meaning: string }
const CODE_RE = /^[\p{L}\p{N}/.:#-]{1,16}$/u

export async function listCodes(did: string): Promise<Code[]> {
  const found = await noteAt(did, CODES_NOTE)
  if (!found) return []
  return found.note.headings
    .filter((h) => h.level === 1 && getProperty(h, 'CODE'))
    .map((h) => ({ code: getProperty(h, 'CODE')!, meaning: h.title }))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
}

/** Sets a thought's codes. A code new to the book needs its meaning, and goes in the book. */
export async function setCodes(did: string, id: string, raw: unknown, meanings: Record<string, unknown> = {}): Promise<void> {
  const codes = [...new Set((Array.isArray(raw) ? raw : []).map((c) => (typeof c === 'string' ? c.trim() : '')).filter(Boolean))]
  if (codes.length > 8) throw new ChainError('Eight codes at most')
  for (const c of codes) if (!CODE_RE.test(c)) throw new ChainError(`“${c}” is not a code: letters, numbers and / . : # - only`)
  const known = new Set((await listCodes(did)).map((c) => c.code))
  const fresh = codes.filter((c) => !known.has(c))
  if (fresh.length) {
    const add = fresh.map((c) => ({ code: c, meaning: line(meanings[c], 200, `What ${c} means`) }))
    await updateNoteAt(did, CODES_NOTE, (note) => {
      for (const a of add) note.headings.push({ level: 1, title: a.meaning, properties: [{ key: 'CODE', value: a.code }] })
    }, { create: () => ({ $type: NOTE, title: 'THINKi code book', path: CODES_NOTE, headings: [], createdAt: new Date().toISOString() }) })
  }
  await edit(did, (note) => { setProperty(note.headings[locate(note, id).start], 'CODE', codes.length ? codes.join(' ') : null) })
}

/** Changes what a code means in the book. */
export async function defineCode(did: string, code: unknown, meaning: unknown): Promise<void> {
  const c = typeof code === 'string' ? code.trim() : ''
  if (!CODE_RE.test(c)) throw new ChainError('Which code?')
  const m = line(meaning, 200, 'What it means')
  await updateNoteAt(did, CODES_NOTE, (note) => {
    const h = note.headings.find((x) => x.level === 1 && getProperty(x, 'CODE') === c)
    if (h) h.title = m
    else note.headings.push({ level: 1, title: m, properties: [{ key: 'CODE', value: c }] })
  }, { create: () => ({ $type: NOTE, title: 'THINKi code book', path: CODES_NOTE, headings: [], createdAt: new Date().toISOString() }) })
}
