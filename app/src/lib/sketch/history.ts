/**
 * Sketch history: earlier states of a drawing, kept as it is saved.
 *
 * A save replaces the drawing, so before it does, the state being replaced is
 * kept as a revision when the newest revision is more than five minutes old,
 * or when the save changes the number of strokes a lot (a wiped canvas counts).
 * Restoring is itself a save, and it always keeps the state it replaces, so a
 * restore can be undone from the same list. The newest MAX_REVISIONS stay.
 */
import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { sketchRevisions as revisions, type SketchDrawing } from '@/db/schema/sketch'

export const REVISION_EVERY_MS = 5 * 60 * 1000
export const MAX_REVISIONS = 50

export interface RevisionSummary {
  id: string
  version: number
  title: string
  elementCount: number
  hasSvg: boolean
  createdAt: string
}

/** The strokes, shapes and pictures a scene shows (deleted ones don't count). */
export function elementCount(scene: unknown): number {
  const els = (scene as { elements?: unknown })?.elements
  if (!Array.isArray(els)) return 0
  return els.filter((e) => e && typeof e === 'object' && !(e as { isDeleted?: boolean }).isDeleted).length
}

/** Whether going from `before` to `after` strokes is a big enough change to keep the old state at once. */
export function bigChange(before: number, after: number): boolean {
  if (before > 0 && after === 0) return true
  const d = Math.abs(after - before)
  return d >= 10 && d >= before * 0.25
}

/**
 * Called by a save that is about to replace `old` with `nextScene`. Keeps
 * `old` as a revision if the rules above say so (or `force`). Never throws:
 * a history hiccup must not stop the save itself.
 */
export async function keepRevision(old: SketchDrawing, nextScene: unknown, force = false, now = new Date()): Promise<boolean> {
  try {
    const before = elementCount(old.scene)
    if (before === 0 && !force) return false // nothing to protect
    const [last] = await db
      .select({ version: revisions.version, createdAt: revisions.createdAt })
      .from(revisions)
      .where(eq(revisions.drawingId, old.id))
      .orderBy(desc(revisions.createdAt))
      .limit(1)
    if (last?.version === old.version) return false // already kept
    const due = !last || now.getTime() - last.createdAt.getTime() > REVISION_EVERY_MS
    if (!force && !due && !(nextScene !== undefined && bigChange(before, elementCount(nextScene)))) return false
    await db.insert(revisions).values({
      drawingId: old.id,
      ownerUid: old.ownerUid,
      version: old.version,
      title: old.title,
      scene: old.scene,
      svg: old.svg,
      elementCount: before,
      createdAt: now,
    })
    const extra = await db
      .select({ id: revisions.id })
      .from(revisions)
      .where(eq(revisions.drawingId, old.id))
      .orderBy(desc(revisions.createdAt))
      .offset(MAX_REVISIONS)
    if (extra.length) await db.delete(revisions).where(inArray(revisions.id, extra.map((r) => r.id)))
    return true
  } catch (err) {
    console.error('[sketch] could not keep a revision of', old.id, err)
    return false
  }
}

export async function listRevisions(uid: string, drawingId: string): Promise<RevisionSummary[]> {
  const rows = await db
    .select({
      id: revisions.id,
      version: revisions.version,
      title: revisions.title,
      elementCount: revisions.elementCount,
      svg: revisions.svg,
      createdAt: revisions.createdAt,
    })
    .from(revisions)
    .where(and(eq(revisions.drawingId, drawingId), eq(revisions.ownerUid, uid)))
    .orderBy(desc(revisions.createdAt))
  return rows.map((r) => ({
    id: r.id,
    version: r.version,
    title: r.title,
    elementCount: r.elementCount,
    hasSvg: !!r.svg,
    createdAt: r.createdAt.toISOString(),
  }))
}

export async function getRevision(uid: string, drawingId: string, revisionId: string) {
  const [row] = await db
    .select()
    .from(revisions)
    .where(and(eq(revisions.id, revisionId), eq(revisions.drawingId, drawingId), eq(revisions.ownerUid, uid)))
  return row ?? null
}
