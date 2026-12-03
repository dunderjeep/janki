/**
 * The Plan tab in Next: the day's goals, what is scheduled, the horizon notes
 * (this week, this month, this year, goals) and the experiments, from the
 * shortest horizon to the longest. See ./text for the formats.
 */
import { randomUUID } from 'node:crypto'
import { AppError } from '@janki/app-kit/api'
import { createNote, dayAgenda, editText, noteAt, orgText, replaceNoteText, textSha, type DayEntry, type TextSave } from 'notes/server'
import { deleteCheckbox, setCheckbox } from '@/lib/orgChecklist'
import { createDaily, dailyPath, todayString } from '@/lib/orgDailies'
import { AGENDA_NOTES, AGENDA_OPTIONS } from '@/lib/orgAgenda'
import { addHeading, setField } from '@/lib/chains/notesChains'
import { addGoal, experimentsIn, goalsIn, judgeExperiment, logExperiment, newExperiment, openItems, type Candidate, type Experiment, type Goal, type Verdict } from './text'

/** The horizon notes, shortest first. Their own titles name them. */
export const HORIZONS = ['this_week.org', 'this_month.org', 'this_year.org', 'goals.org']
export const EXPERIMENTS = 'experiments.org'
/** The notes the Plan tab may read and write as text. */
export const PLAN_NOTES = new Set([...HORIZONS, EXPERIMENTS])
/** Where an experiment's project goes in Next. */
const LIFE = 'tasks.org'
export const EXPERIMENT_DAYS = 14

export type Horizon = { path: string; title: string; exists: boolean; open: number }

export type PlanDay = {
  date: string
  goals: Goal[]
  scheduled: DayEntry[]
  horizons: Horizon[]
  /** Open items in the horizon notes, to pick the day's goals from. */
  candidates: (Candidate & { from: string })[]
  experiments: Experiment[]
  experimentsTitle: string
}

const titleOf = (path: string, title: string | undefined) => title?.trim() || path.replace(/\.org$/, '').replace(/_/g, ' ')

export async function planDay(did: string, date: string): Promise<PlanDay> {
  const [daily, exps, ...horizonNotes] = await Promise.all([
    noteAt(did, dailyPath(date)),
    noteAt(did, EXPERIMENTS),
    ...HORIZONS.map((p) => noteAt(did, p)),
  ])
  const horizons: Horizon[] = []
  const candidates: PlanDay['candidates'] = []
  HORIZONS.forEach((path, i) => {
    const n = horizonNotes[i]
    const title = titleOf(path, n?.note.title)
    const open = n ? openItems(orgText(n.note)) : []
    horizons.push({ path, title, exists: Boolean(n), open: open.length })
    candidates.push(...open.map((c) => ({ ...c, from: title })))
  })
  const expText = exps ? orgText(exps.note) : ''
  const experiments = experimentsIn(expText)
  for (const e of experiments) if (e.running) candidates.push({ raw: e.title, under: null, from: titleOf(EXPERIMENTS, exps?.note.title) })
  const scheduled = await dayAgenda(did, [...new Set([...AGENDA_NOTES, ...HORIZONS])], date, todayString(), AGENDA_OPTIONS).catch(() => [])
  return {
    date,
    goals: daily ? goalsIn(orgText(daily.note)) : [],
    scheduled,
    horizons,
    candidates,
    experiments,
    experimentsTitle: titleOf(EXPERIMENTS, exps?.note.title),
  }
}

// ── Today's goals ────────────────────────────────────────────────────────────

export type GoalOp =
  | { op: 'add'; raw: string }
  | { op: 'tick'; raw: string; line: number; want: 'done' | 'open' }
  | { op: 'delete'; raw: string; line: number }

export async function goalOp(did: string, date: string, o: GoalOp): Promise<void> {
  const path = dailyPath(date)
  if (!(await noteAt(did, path))) {
    if (o.op !== 'add') throw new AppError('No daily for that day yet', 404)
    await createDaily(did, new Date(), date)
  }
  await editText(did, path, (t) => {
    try {
      if (o.op === 'add') return addGoal(t, o.raw)
      if (o.op === 'tick') return setCheckbox(t, o.line, o.raw, o.want)
      return deleteCheckbox(t, o.line, o.raw)
    } catch (err) {
      if (err instanceof AppError) throw err
      throw new AppError((err as Error).message)
    }
  })
}

// ── Plan notes as text ───────────────────────────────────────────────────────

const allowed = (path: string) => {
  if (!PLAN_NOTES.has(path)) throw new AppError('No such note', 404)
}

/**
 * A note as org text. The plan notes read as empty until made; any other note
 * (picked beside the daily) must already exist.
 */
export async function readPlanNote(did: string, path: string): Promise<{ path: string; title: string; text: string; sha: string | null }> {
  const n = await noteAt(did, path)
  if (!n) {
    allowed(path)
    return { path, title: titleOf(path, undefined), text: '', sha: null }
  }
  const text = orgText(n.note)
  return { path, title: titleOf(path, n.note.title), text, sha: textSha(text) }
}

export async function savePlanNote(did: string, path: string, text: string, expectedSha: string | null, force: boolean): Promise<TextSave> {
  if (!(await noteAt(did, path))) {
    // Only the plan notes are made on first save; any other note is edited, never made, here.
    allowed(path)
    await createNote(did, path, text.startsWith('#+title:') ? text : `#+title: ${titleOf(path, undefined)}\n${text}`)
    const made = await readPlanNote(did, path)
    return { ok: true, text: made.text, sha: made.sha! }
  }
  return replaceNoteText(did, path, text, expectedSha, force)
}

// ── Experiments ──────────────────────────────────────────────────────────────

async function editExperiments(did: string, edit: (text: string) => string): Promise<void> {
  if (!(await noteAt(did, EXPERIMENTS))) await createNote(did, EXPERIMENTS, '#+title: experiments\n')
  await editText(did, EXPERIMENTS, (t) => {
    try { return edit(t) } catch (err) { throw new AppError((err as Error).message, 409) }
  })
}

/**
 * A new experiment, and its project in Next with the next action as the
 * first step, so the next action is on the Do list like any other.
 */
export async function startExperiment(did: string, date: string, e: { title: string; hypothesis: string; nextAction: string; days: number }): Promise<void> {
  const title = e.title.replace(/[\r\n]+/g, ' ').trim()
  if (!title) throw new AppError('An experiment needs a name')
  const days = Math.max(1, Math.min(365, Math.round(e.days) || EXPERIMENT_DAYS))
  let chain: string | null = null
  const action = e.nextAction.replace(/[\r\n]+/g, ' ').trim()
  if (action) {
    chain = await addHeading(did, LIFE, null, 'last', `Experiment: ${title}`, '')
    if (e.hypothesis.trim()) await setField(did, LIFE, chain, 'PURPOSE', e.hypothesis.replace(/[\r\n]+/g, ' ').trim())
    await addHeading(did, LIFE, chain, 'last', action, 'TODO')
  }
  const id = randomUUID()
  await editExperiments(did, (t) => newExperiment(t, { id, title, hypothesis: e.hypothesis, start: date, days, chain }))
}

export async function noteExperiment(did: string, date: string, id: string, note: string): Promise<void> {
  await editExperiments(did, (t) => logExperiment(t, id, date, note))
}

/** The verdict. Keep and drop park its project in Next, so its steps leave the Do list. */
export async function judge(did: string, date: string, id: string, verdict: Verdict, note: string, days: number): Promise<void> {
  const before = experimentsIn((await readPlanNote(did, EXPERIMENTS)).text).find((x) => x.id === id)
  await editExperiments(did, (t) => judgeExperiment(t, id, verdict, date, note, Math.max(1, Math.min(365, days || EXPERIMENT_DAYS))))
  if (before?.chain && verdict !== 'adjust') {
    await setField(did, LIFE, before.chain, 'parked', 't').catch(() => { /* the project was deleted in Next: nothing to park */ })
  }
}
