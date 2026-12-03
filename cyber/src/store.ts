/**
 * Grades for each story step, and check results. A result is only ever added;
 * the newest one per check is its status, and the rest are its history.
 */
import { and, desc, eq, sql } from 'drizzle-orm'
import { AppError } from '@janki/app-kit/api'
import { CHECK_BY } from './data/checks'
import { STORIES } from './data/story'
import { db } from './host'
import { grades, results, type Evidence } from './schema'

export type Status = 'ok' | 'warn' | 'fail' | 'na'
export const STATUSES: Status[] = ['ok', 'warn', 'fail', 'na']

export type ResultView = {
  checkId: string; status: Status; summary: string; evidence: Evidence[]
  source: string; ranWhere: string; checkedAt: string
}
export type GradeView = { grade: 0 | 1 | 2; tries: number; gradedAt: string }
export type Grades = Record<number, GradeView>

type ResultRow = typeof results.$inferSelect
const view = (r: ResultRow): ResultView => ({
  checkId: r.checkId, status: r.status as Status, summary: r.summary, evidence: r.evidence,
  source: r.source, ranWhere: r.ranWhere, checkedAt: r.checkedAt.toISOString(),
})

/** The newest result for each check. */
export async function latestResults(uid: string): Promise<Record<string, ResultView>> {
  const rows = await db.execute(sql`
    SELECT DISTINCT ON (check_id) check_id, status, summary, evidence, source, ran_where, checked_at
    FROM cyber.results WHERE owner_uid = ${uid}
    ORDER BY check_id, checked_at DESC`)
  const out: Record<string, ResultView> = {}
  for (const r of rows.rows as Record<string, unknown>[]) {
    out[r.check_id as string] = {
      checkId: r.check_id as string, status: r.status as Status, summary: r.summary as string,
      evidence: r.evidence as Evidence[], source: r.source as string, ranWhere: r.ran_where as string,
      checkedAt: new Date(r.checked_at as string).toISOString(),
    }
  }
  return out
}

export async function history(uid: string, checkId: string, limit = 12): Promise<ResultView[]> {
  const rows = await db.select().from(results)
    .where(and(eq(results.ownerUid, uid), eq(results.checkId, checkId)))
    .orderBy(desc(results.checkedAt)).limit(limit)
  return rows.map(view)
}

export type NewResult = { checkId: string; status: Status; summary: string; evidence?: Evidence[]; source: 'live' | 'manual' | 'scan'; ranWhere?: string }

export async function addResults(uid: string, rs: NewResult[]): Promise<void> {
  if (!rs.length) return
  for (const r of rs) {
    if (!CHECK_BY[r.checkId]) throw new AppError(`No check called ${r.checkId}`)
    if (!STATUSES.includes(r.status)) throw new AppError(`Status must be one of ${STATUSES.join(', ')}`)
  }
  await db.insert(results).values(rs.map((r) => ({
    ownerUid: uid, checkId: r.checkId, status: r.status, summary: r.summary.slice(0, 500),
    evidence: (r.evidence ?? []).slice(0, 40), source: r.source, ranWhere: r.ranWhere ?? '',
  })))
}

/** You looked at a manual check yourself: fine, an issue, or not something you use. */
export async function markManual(uid: string, checkId: string, body: Record<string, unknown>): Promise<ResultView> {
  const def = CHECK_BY[checkId]
  if (!def) throw new AppError(`No check called ${checkId}`, 404)
  if (def.how !== 'manual') throw new AppError('This check runs on its own. Press Run checks.')
  const status = body.status as Status
  if (!['ok', 'warn', 'fail', 'na'].includes(status)) throw new AppError('Mark it ok, warn, fail or na')
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
  const summary = note || (status === 'ok' ? 'Looked at it: fine.' : status === 'na' ? 'Does not apply.' : 'Looked at it: needs work.')
  await addResults(uid, [{ checkId, status, summary, source: 'manual', ranWhere: 'marked by you' }])
  return (await latestResults(uid))[checkId]
}

export async function gradesFor(uid: string, story: string): Promise<Grades> {
  const rows = await db.select().from(grades).where(and(eq(grades.ownerUid, uid), eq(grades.story, story)))
  return Object.fromEntries(rows.map((r) => [r.step, { grade: r.grade as 0 | 1 | 2, tries: r.tries, gradedAt: r.gradedAt.toISOString() }]))
}

export async function setGrade(uid: string, body: Record<string, unknown>): Promise<GradeView> {
  const storyId = String(body.story ?? '')
  const story = STORIES[storyId]
  if (!story) throw new AppError(`No story called ${storyId}`)
  const step = Number(body.step)
  const grade = Number(body.grade)
  if (!Number.isInteger(step) || step < 1 || step > story.steps.length) throw new AppError(`Step must be 1 to ${story.steps.length}`)
  if (![0, 1, 2].includes(grade)) throw new AppError('Grade must be 0, 1 or 2')
  const [row] = await db.insert(grades).values({ ownerUid: uid, story: storyId, step, grade })
    .onConflictDoUpdate({
      target: [grades.ownerUid, grades.story, grades.step],
      set: { grade, tries: sql`${grades.tries} + 1`, gradedAt: sql`now()` },
    }).returning()
  return { grade: row.grade as 0 | 1 | 2, tries: row.tries, gradedAt: row.gradedAt.toISOString() }
}

export async function resetGrades(uid: string, story: string): Promise<{ ok: true }> {
  await db.delete(grades).where(and(eq(grades.ownerUid, uid), eq(grades.story, story)))
  return { ok: true }
}
