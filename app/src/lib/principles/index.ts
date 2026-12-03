/**
 * Principles: the self-help you collect as you go ("be cool", "change
 * something"), each made actionable by an if-then, one kept in mind each day,
 * and a log of practising it. See ./text for the format.
 */
import { randomUUID } from 'node:crypto'
import { AppError } from '@janki/app-kit/api'
import { createNote, editText, noteAt, orgText } from 'notes/server'
import { editPrinciples, principleFor, principlesIn, type Principle, type PrincipleEdit } from './text'

export const PRINCIPLES_PATH = 'principles.org'
const RECENT = 14

export type PrincipleView = Principle & {
  /** Oldest first, ending today: practised, missed, or nothing logged. */
  recent: { date: string; mark: 'practised' | 'missed' | null }[]
  practised: number
}

export type PrinciplesDay = { date: string; title: string; today: PrincipleView | null; chosen: boolean; all: PrincipleView[] }

const shift = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`)
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE')
}

export async function principlesDay(did: string, date: string): Promise<PrinciplesDay> {
  const n = await noteAt(did, PRINCIPLES_PATH)
  const list = n ? principlesIn(orgText(n.note)) : []
  const view = (p: Principle): PrincipleView => ({
    ...p,
    recent: Array.from({ length: RECENT }, (_, i) => {
      const day = shift(date, i - RECENT + 1)
      const logs = p.log.filter((l) => l.date === day)
      return { date: day, mark: logs.some((l) => l.ok) ? 'practised' : logs.length ? 'missed' : null }
    }),
    practised: new Set(p.log.filter((l) => l.ok).map((l) => l.date)).size,
  })
  const all = list.map(view)
  const t = principleFor(list, date)
  return {
    date,
    title: n?.note.title?.trim() || 'Principles',
    today: t ? all.find((p) => p.id === t.id)! : null,
    chosen: Boolean(t && t.today === date),
    all,
  }
}

type EditIn =
  | { op: 'add'; raw: string; when?: string; then?: string }
  | Exclude<PrincipleEdit, { op: 'add' }>

export async function editPrinciple(did: string, e: EditIn): Promise<void> {
  if (!(await noteAt(did, PRINCIPLES_PATH))) await createNote(did, PRINCIPLES_PATH, '#+title: Principles\n')
  const edit: PrincipleEdit = e.op === 'add' ? { ...e, id: randomUUID() } : e
  await editText(did, PRINCIPLES_PATH, (t) => {
    try { return editPrinciples(t, edit) } catch (err) { throw new AppError((err as Error).message, 409) }
  })
}
