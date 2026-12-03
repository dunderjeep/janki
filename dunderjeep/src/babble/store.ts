/**
 * Babble games in Postgres. Moves are checked and scored here, under a row
 * lock, with the letters taken from the player's rack on the server, so a
 * browser cannot play tiles it does not hold. Each player is sent their own
 * rack only; the bag is sent as a count.
 */
import { and, asc, desc, eq, isNull, ne, or } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { AppError } from '@janki/app-kit/api'
import { db } from '../host'
import { publish } from '../bus'
import { babbleChat, babbleGames, type BabbleRow } from '../schema'
import { BAG, drawTiles, newBoardRows, rackPoints, rowsToMatrix, scoreMove, setCell, type Side } from './logic'

const key = (id: string) => `babble:${id}`
export const liveKey = key

const sideOf = (g: BabbleRow, uid: string): Side | null => (g.hostUid === uid ? 'host' : g.guestUid === uid ? 'guest' : null)
const other = (s: Side): Side => (s === 'host' ? 'guest' : 'host')

export type BabbleSummary = {
  id: string; title: string; role: Side; status: string; myScore: number; theirScore: number
  myTurn: boolean; joined: boolean; updatedAt: string
}

export async function listGames(uid: string): Promise<BabbleSummary[]> {
  const rows = await db.select().from(babbleGames)
    .where(or(eq(babbleGames.hostUid, uid), eq(babbleGames.guestUid, uid)))
    .orderBy(desc(babbleGames.updatedAt))
    .limit(200)
  return rows.map((g) => {
    const role = sideOf(g, uid)!
    return {
      id: g.id, title: g.title, role, status: g.status,
      myScore: g.scores[role] ?? 0, theirScore: g.scores[other(role)] ?? 0,
      myTurn: g.currentTurnUid === uid, joined: !!g.guestUid, updatedAt: g.updatedAt.toISOString(),
    }
  })
}

export async function createGame(uid: string): Promise<{ id: string }> {
  let { bag, rack: host } = drawTiles(BAG, [], 7)
  let guest: string[]
  ;({ bag, rack: guest } = drawTiles(bag, [], 7))
  const id = nanoid(12)
  await db.insert(babbleGames).values({
    id, hostUid: uid, currentTurnUid: uid, boardRows: newBoardRows(), bag, racks: { host, guest }, scores: { host: 0, guest: 0 },
  })
  return { id }
}

export async function deleteGame(uid: string, id: string) {
  const [g] = await db.select().from(babbleGames).where(eq(babbleGames.id, id))
  if (!g) throw new AppError('Game not found', 404)
  if (g.hostUid !== uid) throw new AppError('Only the player who dealt the game can delete it', 403)
  await db.delete(babbleGames).where(eq(babbleGames.id, id))
  publish(key(id))
  return { ok: true }
}

/** Takes the free seat, if there is one and `uid` is not the player who dealt. */
export async function joinGame(uid: string, id: string) {
  const res = await db.update(babbleGames)
    .set({ guestUid: uid, status: 'live', updatedAt: new Date() })
    .where(and(eq(babbleGames.id, id), isNull(babbleGames.guestUid), ne(babbleGames.hostUid, uid)))
    .returning({ id: babbleGames.id })
  if (res.length) publish(key(id))
  return { joined: res.length > 0 }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Runs a move by `uid` with the game locked, after the checks every move shares. */
async function locked<T>(uid: string, id: string, run: (tx: Tx, g: BabbleRow, side: Side) => Promise<T>): Promise<T> {
  const result = await db.transaction(async (tx) => {
    const [g] = await tx.select().from(babbleGames).where(eq(babbleGames.id, id)).for('update')
    if (!g) throw new AppError('Game not found', 404)
    const side = sideOf(g, uid)
    if (!side) throw new AppError('Only players in this game can make moves', 403)
    if (g.status === 'finished') throw new AppError('This game is finished')
    if (g.currentTurnUid !== uid) throw new AppError("It's not your turn")
    return run(tx, g, side)
  })
  publish(key(id))
  return result
}

/** Ends the game on six scoreless turns in a row: what is left in each rack counts against it. */
function endOnScoreless(g: BabbleRow, scores: Record<Side, number>, racks: Record<Side, string[]>) {
  scores.host -= rackPoints(racks.host)
  scores.guest -= rackPoints(racks.guest)
  if (!g.guestUid) return g.hostUid
  return scores.host > scores.guest ? g.hostUid : scores.guest > scores.host ? g.guestUid : null
}

/** Plays tiles from the rack (by their place in it) onto the board. */
export async function move(uid: string, id: string, raw: unknown) {
  const list = Array.isArray(raw) ? raw : []
  if (list.length === 0 || list.length > 7) throw new AppError('Place between one and seven tiles')
  return locked(uid, id, async (tx, g, side) => {
    const rack = g.racks[side] ?? []
    const seen = new Set<number>()
    const placements = list.map((p: Record<string, unknown>) => {
      const r = Number(p?.r), c = Number(p?.c), rackIndex = Number(p?.rackIndex)
      if (![r, c, rackIndex].every(Number.isInteger)) throw new AppError('Bad placement')
      if (rackIndex < 0 || rackIndex >= rack.length || seen.has(rackIndex)) throw new AppError('That tile is not in your rack')
      seen.add(rackIndex)
      return { r, c, rackIndex, letter: rack[rackIndex] }
    })
    const check = scoreMove(rowsToMatrix(g.boardRows), placements)
    if (!check.ok) throw new AppError(check.reason)

    let boardRows = g.boardRows
    for (const p of placements) boardRows = setCell(boardRows, p.r, p.c, p.letter)
    const left = rack.filter((_, i) => !seen.has(i))
    const drawn = drawTiles(g.bag, left, 7 - left.length)
    const racks = { ...g.racks, [side]: drawn.rack }
    const scores = { ...g.scores, [side]: (g.scores[side] ?? 0) + check.score }
    let scorelessTurns = check.score > 0 ? 0 : g.scorelessTurns + 1
    let status = g.status === 'waiting' && g.guestUid ? 'live' as const : g.status
    let winnerUid: string | null = null
    let finished = false
    if (drawn.bag.length === 0 && drawn.rack.length === 0) {
      finished = true
      winnerUid = uid
      const leftovers = rackPoints(racks[other(side)])
      scores[side] += leftovers
      scores[other(side)] -= leftovers
      scorelessTurns = 0
    } else if (scorelessTurns >= 6) {
      finished = true
      winnerUid = endOnScoreless(g, scores, racks)
    }
    if (finished) status = 'finished'
    const otherUid = side === 'host' ? g.guestUid : g.hostUid
    await tx.update(babbleGames).set({
      boardRows, bag: drawn.bag, racks, scores, scorelessTurns, status, winnerUid,
      currentTurnUid: finished ? null : (otherUid || uid), updatedAt: new Date(),
    }).where(eq(babbleGames.id, id))
    return { score: check.score, bingo: placements.length === 7, finished, winnerUid }
  })
}

export async function pass(uid: string, id: string) {
  return locked(uid, id, async (tx, g, side) => {
    const scorelessTurns = g.scorelessTurns + 1
    const scores = { ...g.scores }
    let winnerUid: string | null = null
    const finished = scorelessTurns >= 6
    if (finished) winnerUid = endOnScoreless(g, scores, g.racks)
    const otherUid = side === 'host' ? g.guestUid : g.hostUid
    await tx.update(babbleGames).set({
      scorelessTurns, scores, winnerUid, status: finished ? 'finished' : g.status,
      currentTurnUid: finished ? null : (otherUid || uid), updatedAt: new Date(),
    }).where(eq(babbleGames.id, id))
    return { finished }
  })
}

export async function chat(uid: string, id: string, text: unknown) {
  const t = typeof text === 'string' ? text.trim() : ''
  if (!t) throw new AppError('Type a message')
  if (t.length > 500) throw new AppError('Keep a message under 500 characters')
  const [g] = await db.select().from(babbleGames).where(eq(babbleGames.id, id))
  if (!g) throw new AppError('Game not found', 404)
  if (!sideOf(g, uid)) throw new AppError('Only the two players can chat', 403)
  await db.insert(babbleChat).values({ gameId: id, senderUid: uid, text: t })
  publish(key(id))
  return { ok: true }
}

/** The game as `uid` sees it: their own rack, counts for the rest, and the chat if they play in it. */
export async function gameView(uid: string, id: string) {
  const [g] = await db.select().from(babbleGames).where(eq(babbleGames.id, id))
  if (!g) return null
  const me = sideOf(g, uid)
  const messages = me
    ? await db.select().from(babbleChat).where(eq(babbleChat.gameId, id)).orderBy(asc(babbleChat.at)).limit(500)
    : []
  return {
    id: g.id, title: g.title, status: g.status, me: me ?? 'spectator' as const, you: uid,
    hostUid: g.hostUid, guestUid: g.guestUid, currentTurnUid: g.currentTurnUid, winnerUid: g.winnerUid,
    boardRows: g.boardRows, scores: g.scores, scorelessTurns: g.scorelessTurns,
    myRack: me ? g.racks[me] : [], theirRackCount: me ? (g.racks[other(me)] ?? []).length : 0, bagCount: g.bag.length,
    chat: messages.map((m) => ({ id: m.id, mine: m.senderUid === uid, text: m.text, at: m.at.toISOString() })),
  }
}

export type BabbleView = NonNullable<Awaited<ReturnType<typeof gameView>>>
