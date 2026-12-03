/**
 * The routine: habits defined once in routine.org, ticked day by day in the
 * dailies. See ./text for the formats.
 *
 * Before routine.org, the list lived in Templates/routine.org and was copied
 * into every new daily, so changing the routine meant editing a template and
 * the day already made. Now the habits are a note of their own, edited from
 * janki, and a day's checklist is made from them.
 */
import { AppError } from '@janki/app-kit/api'
import { createNote, editText, noteAt, orgText } from 'notes/server'
import { CHECKBOX } from '@/lib/orgChecklist'
import { createDaily, dailyPath, readDailies } from '@/lib/orgDailies'
import { editHabits, habitsOf, isOn, renameTick, routineFile, setTick, ticksIn, type Habit, type HabitEdit } from './text'

export const ROUTINE_PATH = 'routine.org'
const TEMPLATE_PATH = 'Templates/routine.org'

/**
 * The daily checklists: the routine (things to do) and "Vurder daglig"
 * (areas to consider each day). Same machinery, each its own note, each
 * ticking under its own heading in the daily.
 */
export type ListKey = 'routine' | 'consider'
export const LISTS: Record<ListKey, { path: string; title: string; section: string }> = {
  routine: { path: ROUTINE_PATH, title: 'Rutine', section: 'Rutine' },
  consider: { path: 'consider.org', title: 'Vurder daglig', section: 'Vurdert' },
}
export const isList = (v: unknown): v is ListKey => v === 'routine' || v === 'consider'
/** Days of history shown beside each habit. */
const RECENT = 14

/**
 * The habits, making routine.org from the template's Rutine checklist the
 * first time, so the routine you have is the routine you start with.
 */
export async function readHabits(did: string, list: ListKey = 'routine'): Promise<{ habits: Habit[]; text: string; title: string }> {
  const L = LISTS[list]
  const found = await noteAt(did, L.path)
  if (found) {
    const text = orgText(found.note)
    return { habits: habitsOf(text), text, title: found.note.title?.trim() || L.title }
  }
  if (list !== 'routine') {
    const text = routineFile(L.title, [])
    await createNote(did, L.path, text)
    return { habits: [], text, title: L.title }
  }
  const template = await noteAt(did, TEMPLATE_PATH)
  const t = template ? orgText(template.note).split('\n') : []
  const at = t.findIndex((l) => /^\*+ +(?:TODO\s+)?Rutine\b/.test(l))
  const raws: string[] = []
  for (let i = at + 1; at >= 0 && i < t.length && !/^\*+ /.test(t[i]); i++) {
    const m = CHECKBOX.exec(t[i])
    if (m) raws.push(m[2])
  }
  const text = routineFile('Rutine', raws.map((raw) => ({ raw, count: 1, days: null, pomodoro: false })))
  await createNote(did, ROUTINE_PATH, text)
  return { habits: habitsOf(text), text, title: L.title }
}

export type DayMark = 'done' | 'part' | 'missed' | 'off'

export type HabitDay = Habit & {
  /** On today's weekday. */
  on: boolean
  /** Times done today. */
  done: number
  /** Oldest first, ending yesterday. */
  recent: { date: string; mark: DayMark }[]
  /** Days in a row done, up to today (today counts once it is done). */
  streak: number
}

export type RoutineDay = {
  list: ListKey
  /** The list note's own title. */
  title: string
  date: string
  /** False until the day's daily exists; the first tick makes it. */
  hasDaily: boolean
  habits: HabitDay[]
  done: number
  total: number
}

const weekdayOf = (date: string) => new Date(`${date}T12:00:00`).getDay()
const shift = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`)
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE')
}

export async function routineDay(did: string, date: string, list: ListKey = 'routine'): Promise<RoutineDay> {
  const L = LISTS[list]
  const [{ habits, title }, dailies] = await Promise.all([readHabits(did, list), readDailies(did, RECENT + 40)])
  const byDate = new Map(dailies.map((d) => [d.date, d]))
  const today = byDate.get(date)
  const todayText = today ? (await noteAt(did, dailyPath(date))) : null
  const ticks = todayText ? ticksIn(orgText(todayText.note), L.section) : new Map()

  const markOn = (h: Habit, day: string): DayMark => {
    const d = byDate.get(day)
    const item = d?.items.find((i) => i.key === h.key)
    if (!item) return isOn(h, weekdayOf(day)) && d ? 'missed' : 'off'
    if (item.done) return 'done'
    return /\[[1-9]\d*\/\d+\]\s*$/.test(item.raw) ? 'part' : 'missed'
  }

  const out: HabitDay[] = habits.map((h) => {
    const done = ticks.get(h.key)?.done ?? 0
    const recent = Array.from({ length: RECENT }, (_, i) => {
      const day = shift(date, i - RECENT)
      return { date: day, mark: markOn(h, day) }
    })
    let streak = done >= h.count ? 1 : 0
    for (let i = recent.length - 1; i >= 0; i--) {
      if (recent[i].mark === 'done') streak++
      else if (recent[i].mark === 'off') continue
      else break
    }
    return { ...h, on: isOn(h, weekdayOf(date)), done, recent, streak }
  })
  const on = out.filter((h) => h.on)
  return { list, title, date, hasDaily: Boolean(today), habits: out, done: on.filter((h) => h.done >= h.count).length, total: on.length }
}

/** Sets a habit's count for a day, making the day's daily first if need be. */
export async function tickHabit(did: string, date: string, key: string, done: number, list: ListKey = 'routine'): Promise<void> {
  const { habits } = await readHabits(did, list)
  const h = habits.find((x) => x.key === key)
  if (!h) throw new AppError('That habit is no longer in the routine. Reload it.', 409)
  if (!(await noteAt(did, dailyPath(date)))) await createDaily(did, new Date(), date)
  await editText(did, dailyPath(date), (t) => setTick(t, h, done, LISTS[list].section))
}

/** Changes routine.org. A rename also renames today's line, so today's tick stays with it. */
export async function editRoutine(did: string, e: HabitEdit, date: string, list: ListKey = 'routine'): Promise<void> {
  const L = LISTS[list]
  await readHabits(did, list)
  let renamed: { before: string; after: Habit } | null = null
  await editText(did, L.path, (text) => {
    let next: string
    try { next = editHabits(text, e) } catch (err) { throw new AppError((err as Error).message, 409) }
    if (e.op === 'update') {
      const after = habitsOf(next).find((h, i) => habitsOf(text)[i]?.key === e.key)
      if (after && after.key !== e.key) renamed = { before: e.key, after }
    }
    return next
  })
  const r = renamed as { before: string; after: Habit } | null
  if (r && (await noteAt(did, dailyPath(date)))) {
    await editText(did, dailyPath(date), (t) => renameTick(t, r.before, r.after, L.section))
  }
}

/** A finished pomodoro: one more for the habit that takes them, if there is one. */
export async function countPomodoro(did: string, date: string): Promise<{ habit: string | null; done: number }> {
  const day = await routineDay(did, date)
  const h = day.habits.find((x) => x.pomodoro)
  if (!h) return { habit: null, done: 0 }
  const done = Math.min(h.count, h.done + 1)
  if (done !== h.done) await tickHabit(did, date, h.key, done)
  return { habit: h.raw, done }
}
