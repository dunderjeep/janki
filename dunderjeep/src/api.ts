/**
 * DunderJeep's HTTP API. A host mounts it at /api/dunderjeep/[...path]:
 *
 *   export { GET, POST, PUT, PATCH, DELETE } from 'dunderjeep/api'
 *
 * Leopardy and Babble routes are open: a guest plays under the id in their
 * cookie (./guest). Food Pairing and NaNo need a signed-in user. The
 * `…/live` routes are server-sent event streams of one game.
 */
import { createApi, AppError, type Route } from '@janki/app-kit/api'
import { dunderjeepHost } from './host'
import { guestUid } from './guest'
import { liveStream } from './bus'
import * as leopardy from './leopardy/store'
import * as babble from './babble/store'
import { actionFrom, LeopardyError, type Role } from './leopardy/logic'
import * as s from './stores'

const open = { open: true }
const ROLES: Role[] = ['host', 'player', 'viewer']

function leopardyAction(v: unknown) {
  try {
    return actionFrom(v)
  } catch (err) {
    throw err instanceof LeopardyError ? new AppError(err.message) : err
  }
}

const routes: Route[] = [
  ['GET', 'me', async ({ uid }) => ({ uid, guest: uid.startsWith('g_'), canGenerate: !!dunderjeepHost().complete }), open],

  // Leopardy
  ['GET', 'leopardy', async ({ uid }) => ({ games: await leopardy.listGames(uid) }), open],
  ['POST', 'leopardy', async ({ uid, body }) => {
    if (uid.startsWith('g_')) throw new AppError('Sign in to make a game', 401)
    return leopardy.createGame(uid, (await body()).board)
  }],
  ['POST', 'leopardy/generate', async ({ body }) => ({ board: await leopardy.generateBoard(String((await body()).topic ?? '')) })],
  ['GET', 'leopardy/:id', async ({ uid, p, q }) => {
    const role = ROLES.find((r) => r === q.get('role')) ?? 'viewer'
    const view = await leopardy.gameView(uid, p.id, role)
    if (!view) throw new AppError('Game not found', 404)
    return view
  }, open],
  ['GET', 'leopardy/:id/live', async ({ uid, p, q, req }) => {
    const role = ROLES.find((r) => r === q.get('role')) ?? 'viewer'
    return liveStream(leopardy.liveKey(p.id), req.signal, () => leopardy.gameView(uid, p.id, role))
  }, open],
  ['POST', 'leopardy/:id/act', async ({ uid, p, body }) => leopardy.act(uid, p.id, leopardyAction(await body())), open],
  ['POST', 'leopardy/:id/restart', async ({ uid, p }) => leopardy.restartGame(uid, p.id)],
  ['DELETE', 'leopardy/:id', async ({ uid, p }) => leopardy.deleteGame(uid, p.id)],

  // Babble
  ['GET', 'babble', async ({ uid }) => ({ games: await babble.listGames(uid) }), open],
  ['POST', 'babble', async ({ uid }) => babble.createGame(uid), open],
  ['GET', 'babble/:id', async ({ uid, p }) => {
    const view = await babble.gameView(uid, p.id)
    if (!view) throw new AppError('Game not found', 404)
    return view
  }, open],
  ['GET', 'babble/:id/live', async ({ uid, p, req }) => liveStream(babble.liveKey(p.id), req.signal, () => babble.gameView(uid, p.id)), open],
  ['POST', 'babble/:id/join', async ({ uid, p }) => babble.joinGame(uid, p.id), open],
  ['POST', 'babble/:id/move', async ({ uid, p, body }) => babble.move(uid, p.id, (await body()).placements), open],
  ['POST', 'babble/:id/pass', async ({ uid, p }) => babble.pass(uid, p.id), open],
  ['POST', 'babble/:id/chat', async ({ uid, p, body }) => babble.chat(uid, p.id, (await body()).text), open],
  ['DELETE', 'babble/:id', async ({ uid, p }) => babble.deleteGame(uid, p.id), open],

  // Food Pairing Lab
  ['GET', 'pairings', async ({ uid }) => ({ pairings: await s.listPairings(uid) })],
  ['POST', 'pairings', async ({ uid, body }) => s.addPairing(uid, await body())],
  ['PATCH', 'pairings/:id', async ({ uid, p, body }) => s.setFavorite(uid, p.id, (await body()).favorite === true)],
  ['DELETE', 'pairings/:id', async ({ uid, p }) => s.deletePairing(uid, p.id)],

  // NaNoKingORamaThon
  ['GET', 'nano', async ({ uid }) => ({ books: await s.listBooks(uid), leaderboard: await s.leaderboard() })],
  ['POST', 'nano', async ({ uid, body }) => s.addBook(uid, await body())],
  ['POST', 'nano/:id/words', async ({ uid, p, body }) => s.addWords(uid, p.id, await body())],
  ['DELETE', 'nano/:id', async ({ uid, p }) => s.deleteBook(uid, p.id)],
]

// Routes not marked open (Food Pairing, NaNo, making Leopardy games) refuse guests with a 401.
export const { GET, POST, PUT, PATCH, DELETE } = createApi('dunderjeep', dunderjeepHost, routes, { guest: guestUid })
