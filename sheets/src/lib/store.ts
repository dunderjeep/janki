/** Workbooks, for one owner. */
import { and, desc, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { AppError } from '@janki/app-kit/api'
import { db } from '../host'
import { workbooks, type WorkbookRow } from '../schema'
import { blankWorkbook, type UWorkbook } from './convert'

export type WorkbookSummary = {
  id: string; title: string; sheets: number; sourceName: string | null
  createdAt: string; updatedAt: string; openedAt: string | null
}

export type WorkbookView = WorkbookSummary & { version: number; data: UWorkbook }

/** The largest workbook kept, as JSON: a big table, not a database. */
export const MAX_DATA = 25 * 1024 * 1024
/** The largest file read in. */
export const MAX_FILE = 20 * 1024 * 1024

const cleanTitle = (s: unknown, fallback = 'Untitled') =>
  (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 200) : '') || fallback

const summaryCols = {
  id: workbooks.id, title: workbooks.title, sourceName: workbooks.sourceName,
  createdAt: workbooks.createdAt, updatedAt: workbooks.updatedAt, openedAt: workbooks.openedAt,
  sheets: sql<number>`coalesce(jsonb_array_length(${workbooks.data}->'sheetOrder'), 0)`.mapWith(Number),
}

type SummaryRow = Pick<WorkbookRow, 'id' | 'title' | 'sourceName' | 'createdAt' | 'updatedAt' | 'openedAt'> & { sheets: number }

const summary = (r: SummaryRow): WorkbookSummary => ({
  id: r.id, title: r.title, sheets: r.sheets, sourceName: r.sourceName,
  createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(), openedAt: r.openedAt?.toISOString() ?? null,
})

/** Every workbook, the most recently changed first; with `q`, those whose title or cells hold it. */
export async function listWorkbooks(uid: string, q?: string): Promise<WorkbookSummary[]> {
  const term = q?.trim()
  const where = term
    ? and(eq(workbooks.ownerUid, uid), sql`(${workbooks.title} ILIKE ${'%' + term + '%'} OR ${workbooks.data}::text ILIKE ${'%' + term + '%'})`)
    : eq(workbooks.ownerUid, uid)
  const rows = await db.select(summaryCols).from(workbooks).where(where).orderBy(desc(workbooks.updatedAt)).limit(500)
  return rows.map(summary)
}

function checkData(data: unknown): UWorkbook {
  const d = data as UWorkbook | null
  if (!d || typeof d !== 'object' || !Array.isArray(d.sheetOrder) || !d.sheets || typeof d.sheets !== 'object') {
    throw new AppError('That is not a workbook')
  }
  if (JSON.stringify(d).length > MAX_DATA) throw new AppError('That workbook is over 25 MB; split it up')
  return d
}

/** Makes a workbook: empty, or from data read out of a file. Returns its id. */
export async function createWorkbook(uid: string, w: { title?: unknown; data?: UWorkbook; sourceName?: string | null }): Promise<string> {
  const id = nanoid(12)
  const title = cleanTitle(w.title)
  const data = w.data ? checkData({ ...w.data, id, name: title }) : blankWorkbook(id, title)
  await db.insert(workbooks).values({ id, ownerUid: uid, title, data, sourceName: w.sourceName ?? null })
  return id
}

async function row(uid: string, id: string): Promise<WorkbookRow> {
  const [r] = await db.select().from(workbooks).where(and(eq(workbooks.ownerUid, uid), eq(workbooks.id, id)))
  if (!r) throw new AppError('That workbook is gone', 404)
  return r
}

/** A workbook whole, for the editor. Notes when it was opened. */
export async function getWorkbook(uid: string, id: string, opts: { touch?: boolean } = {}): Promise<WorkbookView> {
  const r = await row(uid, id)
  if (opts.touch !== false) {
    await db.update(workbooks).set({ openedAt: new Date() }).where(and(eq(workbooks.ownerUid, uid), eq(workbooks.id, id)))
  }
  const data = { ...(r.data as UWorkbook), id: r.id, name: r.title }
  return { ...summary({ ...r, sheets: data.sheetOrder?.length ?? 0 }), version: r.version, data }
}

/**
 * Saves the editor's snapshot. `version` is the one the editor loaded or last
 * saved; if the workbook has moved on since (another tab, another device), the
 * save is refused rather than overwrite it.
 */
export async function saveWorkbook(uid: string, id: string, b: Record<string, unknown>): Promise<{ version: number; updatedAt: string }> {
  const data = checkData(b.data)
  const version = Number(b.version)
  if (!Number.isInteger(version)) throw new AppError('Which version is this a change to?')
  const [r] = await db.update(workbooks)
    .set({ data: { ...data, id }, version: sql`${workbooks.version} + 1`, updatedAt: new Date() })
    .where(and(eq(workbooks.ownerUid, uid), eq(workbooks.id, id), eq(workbooks.version, version)))
    .returning({ version: workbooks.version, updatedAt: workbooks.updatedAt })
  if (r) return { version: r.version, updatedAt: r.updatedAt.toISOString() }
  await row(uid, id) // 404 if it was deleted
  throw new AppError('This workbook was changed somewhere else since you opened it', 409)
}

/** Renames a workbook. */
export async function renameWorkbook(uid: string, id: string, b: Record<string, unknown>): Promise<WorkbookSummary> {
  const title = cleanTitle(b.title)
  const [r] = await db.update(workbooks)
    .set({ title, data: sql`jsonb_set(${workbooks.data}, '{name}', to_jsonb(${title}::text))`, updatedAt: new Date() })
    .where(and(eq(workbooks.ownerUid, uid), eq(workbooks.id, id)))
    .returning(summaryCols)
  if (!r) throw new AppError('That workbook is gone', 404)
  return summary(r)
}

/** A copy, named "… copy". Returns the copy's id. */
export async function copyWorkbook(uid: string, id: string): Promise<string> {
  const r = await row(uid, id)
  return createWorkbook(uid, { title: `${r.title} copy`, data: r.data as UWorkbook, sourceName: r.sourceName })
}

export async function removeWorkbook(uid: string, id: string): Promise<{ ok: true }> {
  const gone = await db.delete(workbooks).where(and(eq(workbooks.ownerUid, uid), eq(workbooks.id, id))).returning({ id: workbooks.id })
  if (!gone.length) throw new AppError('That workbook is gone', 404)
  return { ok: true }
}
