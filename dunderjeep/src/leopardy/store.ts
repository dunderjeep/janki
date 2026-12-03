/** Leopardy games in Postgres: a host's boards, and play applied one move at a time under a row lock. */
import { arrayContains, desc, eq, or, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { AppError } from '@janki/app-kit/api'
import { db, dunderjeepHost } from '../host'
import { publish } from '../bus'
import { leopardyGames, type LeopardyRow } from '../schema'
import {
  apply, BOARD_SCHEMA, BOARD_SYSTEM, boardFrom, freshState, LeopardyError, normalize, viewFor,
  type Action, type BoardData, type Role,
} from './logic'

export type LeopardySummary = {
  id: string; title: string; hostName: string; role: 'host' | 'player'; teams: number; updatedAt: string
}

const key = (id: string) => `leopardy:${id}`

const summary = (uid: string) => (g: LeopardyRow): LeopardySummary => ({
  id: g.id, title: g.title, hostName: g.hostName, role: g.hostUid === uid ? 'host' : 'player',
  teams: Array.isArray(g.state?.teams) ? g.state.teams.length : 0, updatedAt: g.updatedAt.toISOString(),
})

/** Games this person hosts or has asked to join, newest first. */
export async function listGames(uid: string): Promise<LeopardySummary[]> {
  const rows = await db.select().from(leopardyGames)
    .where(or(eq(leopardyGames.hostUid, uid), arrayContains(leopardyGames.playerUids, [uid])))
    .orderBy(desc(leopardyGames.updatedAt))
    .limit(200)
  return rows.map(summary(uid))
}

export async function createGame(uid: string, board: unknown): Promise<{ id: string }> {
  let data: BoardData
  try {
    data = boardFrom(board)
  } catch (err) {
    throw err instanceof LeopardyError ? new AppError(err.message) : err
  }
  const id = nanoid(12)
  const hostName = (await dunderjeepHost().displayName?.(uid)) ?? ''
  await db.insert(leopardyGames).values({ id, hostUid: uid, hostName, title: data.title, data, state: freshState(data) })
  return { id }
}

async function owned(uid: string, id: string): Promise<LeopardyRow> {
  const [g] = await db.select().from(leopardyGames).where(eq(leopardyGames.id, id))
  if (!g) throw new AppError('Game not found', 404)
  if (g.hostUid !== uid) throw new AppError('Only the host can do that', 403)
  return g
}

export async function deleteGame(uid: string, id: string) {
  await owned(uid, id)
  await db.delete(leopardyGames).where(eq(leopardyGames.id, id))
  publish(key(id))
  return { ok: true }
}

/** A clean board and no teams: the old "Refresh". */
export async function restartGame(uid: string, id: string) {
  const g = await owned(uid, id)
  await db.update(leopardyGames).set({ state: freshState(g.data), updatedAt: new Date() }).where(eq(leopardyGames.id, id))
  publish(key(id))
  return { ok: true }
}

/** One move by `uid`. */
export async function act(uid: string, id: string, action: Action) {
  await db.transaction(async (tx) => {
    const [g] = await tx.select().from(leopardyGames).where(eq(leopardyGames.id, id)).for('update')
    if (!g) throw new AppError('Game not found', 404)
    let next
    try {
      next = apply(g.data, normalize(g.state, g.data), action, uid, g.hostUid === uid, Date.now())
    } catch (err) {
      throw err instanceof LeopardyError ? new AppError(err.message, 403) : err
    }
    await tx.update(leopardyGames).set({
      state: next,
      updatedAt: new Date(),
      ...(action.type === 'join' ? { playerUids: sql`array_append(array_remove(${leopardyGames.playerUids}, ${uid}), ${uid})` } : {}),
    }).where(eq(leopardyGames.id, id))
  })
  publish(key(id))
  return { ok: true }
}

/**
 * The game as `uid` may see it. Asking for the host view without being the
 * host gives the player view; the class view ('viewer') never has answers.
 */
export async function gameView(uid: string | null, id: string, want: Role) {
  const [g] = await db.select().from(leopardyGames).where(eq(leopardyGames.id, id))
  if (!g) return null
  const role: Role = want === 'host' ? (uid && g.hostUid === uid ? 'host' : 'player') : want
  const state = normalize(g.state, g.data)
  return { id: g.id, title: g.title, role, you: uid, now: Date.now(), ...viewFor(g.data, state, role) }
}

export const liveKey = key

/** A board for `topic` from the host's model, or an error when the host offers none. */
export async function generateBoard(topic: string): Promise<BoardData> {
  const complete = dunderjeepHost().complete
  if (!complete) throw new AppError('Generating boards is not available here', 404)
  const t = topic.trim().slice(0, 500)
  if (!t) throw new AppError('Give a topic to generate a board from')
  const out = await complete({ system: BOARD_SYSTEM, prompt: `Topic: ${t}\nWrite the Leopardy board.`, schema: BOARD_SCHEMA as unknown as Record<string, unknown> })
  try {
    return boardFrom(out)
  } catch (err) {
    throw err instanceof LeopardyError ? new AppError(`The generated board was not usable: ${err.message}`, 502) : err
  }
}
