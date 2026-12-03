import { and, desc, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/db'
import { auth } from '@/auth'
import { sketchDrawings as drawings, type SketchDrawing } from '@/db/schema/sketch'
import { porcupinPins } from '@/db/schema/porcupin'
import { PorcupinError } from '@/lib/porcupin/store'
import { getRevision, keepRevision } from './history'

/** A refusal whose message is meant for the person, with its HTTP status. */
export class SketchError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
}

/** A scene with pasted photos can be large; past this it belongs in Porcupin. */
export const MAX_SCENE_BYTES = 25 * 1024 * 1024

export interface DrawingSummary {
  id: string
  title: string
  version: number
  hasSvg: boolean
  /** Its Porcupin pin, if it has been put on a board or in Scatterbrain. */
  pinId: string | null
  updatedAt: string
}

export interface DrawingFull extends DrawingSummary {
  scene: unknown
}

const summary = (r: Pick<SketchDrawing, 'id' | 'title' | 'version' | 'updatedAt' | 'pinId'> & { hasSvg: boolean }): DrawingSummary => ({
  id: r.id,
  pinId: r.pinId,
  title: r.title,
  version: r.version,
  hasSvg: r.hasSvg,
  updatedAt: r.updatedAt.toISOString(),
})

const EMPTY_SCENE = { elements: [], appState: {}, files: {} }

function cleanTitle(title: unknown): string {
  const t = typeof title === 'string' ? title.trim().slice(0, 200) : ''
  if (!t) throw new SketchError('A drawing needs a title')
  return t
}

export async function listDrawings(uid: string): Promise<DrawingSummary[]> {
  const rows = await db
    .select({ id: drawings.id, title: drawings.title, version: drawings.version, updatedAt: drawings.updatedAt, pinId: drawings.pinId, svg: drawings.svg })
    .from(drawings)
    .where(eq(drawings.ownerUid, uid))
    .orderBy(desc(drawings.updatedAt))
  return rows.map((r) => summary({ ...r, hasSvg: !!r.svg }))
}

async function getRow(uid: string, id: string): Promise<SketchDrawing> {
  const [row] = await db.select().from(drawings).where(and(eq(drawings.id, id), eq(drawings.ownerUid, uid)))
  if (!row) throw new SketchError('Not found', 404)
  return row
}

export async function getDrawing(uid: string, id: string): Promise<DrawingFull> {
  const row = await getRow(uid, id)
  return { ...summary({ ...row, hasSvg: !!row.svg }), scene: row.scene }
}

export async function getSvg(uid: string, id: string): Promise<string | null> {
  const [row] = await db
    .select({ svg: drawings.svg })
    .from(drawings)
    .where(and(eq(drawings.id, id), eq(drawings.ownerUid, uid)))
  if (!row) throw new SketchError('Not found', 404)
  return row.svg
}

export async function createDrawing(uid: string, title: unknown, scene: unknown = EMPTY_SCENE): Promise<DrawingSummary> {
  const [row] = await db
    .insert(drawings)
    .values({ ownerUid: uid, title: cleanTitle(title ?? 'Untitled sketch'), scene })
    .returning()
  return summary({ ...row, hasSvg: false })
}

/**
 * Saves a scene made from `baseVersion`. If the drawing has been saved since
 * (from another device), nothing is written and the caller gets a 409.
 */
export async function saveDrawing(
  uid: string,
  id: string,
  body: { baseVersion?: unknown; scene?: unknown; svg?: unknown; title?: unknown },
  opts: { forceRevision?: boolean } = {},
): Promise<DrawingSummary> {
  const row = await getRow(uid, id)
  if (body.baseVersion !== row.version) {
    throw new SketchError('This drawing was saved from somewhere else since you opened it', 409)
  }
  const patch: Partial<SketchDrawing> = { version: row.version + 1, updatedAt: new Date() }
  if (body.title !== undefined) patch.title = cleanTitle(body.title)
  if (body.scene !== undefined) {
    const s = body.scene as { elements?: unknown }
    if (!s || typeof s !== 'object' || !Array.isArray(s.elements)) throw new SketchError('Not a drawing')
    patch.scene = body.scene
  }
  if (body.svg === null) patch.svg = null
  else if (body.svg !== undefined) {
    if (typeof body.svg !== 'string' || !body.svg.trimStart().startsWith('<svg')) throw new SketchError('Not an SVG')
    patch.svg = body.svg
  }
  // History: maybe keep the state this save replaces (see history.ts).
  if (patch.scene !== undefined || opts.forceRevision) await keepRevision(row, patch.scene, opts.forceRevision)
  const [saved] = await db
    .update(drawings)
    .set(patch)
    .where(and(eq(drawings.id, id), eq(drawings.ownerUid, uid), eq(drawings.version, row.version)))
    .returning()
  if (!saved) throw new SketchError('This drawing was saved from somewhere else since you opened it', 409)
  if (saved.pinId && patch.svg !== undefined) {
    const { syncSketchPin } = await import('./pin')
    await syncSketchPin(uid, saved.id, saved.pinId, saved.svg)
  }
  return summary({ ...saved, hasSvg: !!saved.svg })
}

/**
 * Puts an earlier state back. It is an ordinary save made from `baseVersion`
 * (so a stale editor elsewhere gets its 409), and it always keeps the state it
 * replaces, so the restore itself can be undone from the history.
 */
export async function restoreRevision(uid: string, id: string, revisionId: string, baseVersion: unknown): Promise<DrawingSummary> {
  const rev = await getRevision(uid, id, revisionId)
  if (!rev) throw new SketchError('That revision is gone', 404)
  return saveDrawing(uid, id, { baseVersion, scene: rev.scene, svg: rev.svg }, { forceRevision: true })
}

/**
 * Its Porcupin pin, if any, stays as a plain picture without the link back.
 * If it was public, its gallery art stops being served. Art it published to
 * slots stays published: that is a frozen copy, and the slot keeps it.
 */
export async function deleteDrawing(uid: string, id: string): Promise<void> {
  await getRow(uid, id)
  const { withdrawDrawingGallery } = await import('./art')
  await withdrawDrawingGallery(uid, id)
  const gone = await db
    .delete(drawings)
    .where(and(eq(drawings.id, id), eq(drawings.ownerUid, uid)))
    .returning({ id: drawings.id, pinId: drawings.pinId })
  if (gone.length === 0) throw new SketchError('Not found', 404)
  if (gone[0].pinId) {
    await db.update(porcupinPins).set({ sourceUrl: null }).where(and(eq(porcupinPins.id, gone[0].pinId), eq(porcupinPins.ownerUid, uid)))
  }
}

/** Runs a route as its signed-in user, turning refusals into their HTTP status. */
export async function asUser(run: (uid: string) => Promise<Response | object>): Promise<Response> {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const result = await run(session.user.id)
    return result instanceof Response ? result : NextResponse.json(result)
  } catch (err) {
    if (err instanceof SketchError || err instanceof PorcupinError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[sketch]', err)
    return NextResponse.json({ error: 'Something went wrong on the server' }, { status: 500 })
  }
}
