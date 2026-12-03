/**
 * Imports what the Firebase dunderjeep project's exportForJanki.js wrote:
 * Leopardy games, Food Pairing Lab pairings, and NaNo books with their days.
 *
 *   DATABASE_URL=… npx tsx scripts/import-firebase.ts janki-export.json --map <firebaseUid>=<jankiUserId> [--map …] [--dry-run]
 *
 * Only owners named with --map are imported; everything else is listed and
 * skipped. Rows keep their Firestore ids, so running it again changes nothing
 * that is already here (it never overwrites).
 */
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { boardFrom, freshState, normalize } from '../src/leopardy/logic'

type Doc = Record<string, unknown> & { id: string }
type Export = { leopardy: Doc[]; foodPairings: Doc[]; nanoBooks: Array<Doc & { updates?: Doc[] }> }

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--map'))
if (!file) {
  console.error('Usage: import-firebase.ts <export.json> --map <firebaseUid>=<jankiUserId> [--dry-run]')
  process.exit(1)
}
const map = new Map<string, string>()
args.forEach((a, i) => {
  if (a === '--map') {
    const [from, to] = (args[i + 1] ?? '').split('=')
    if (from && to) map.set(from, to)
  }
})
const dry = args.includes('--dry-run')
const data = JSON.parse(readFileSync(file, 'utf8')) as Export

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const int = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : d)
/**
 * NaNo saved a start date as the writer's local midnight in UTC: 23:00Z the day
 * before in Norway, 04:00Z the same day in Toronto. The nearest midnight is the day.
 */
const localDay = (v: unknown) => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isNaN(t) ? '' : new Date(t + 12 * 3600_000).toISOString().slice(0, 10)
}
const when = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : new Date())

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
const skipped = new Map<string, number>()
const skip = (uid: unknown) => skipped.set(String(uid), (skipped.get(String(uid)) ?? 0) + 1)
const counts = { leopardy: 0, pairings: 0, books: 0, days: 0, bad: 0 }

try {
  await db.query('BEGIN')
  for (const g of data.leopardy ?? []) {
    const host = map.get(str(g.hostUid))
    if (!host) { skip(g.hostUid); continue }
    let board
    try { board = boardFrom(g.data) } catch (err) { console.warn(`Leopardy ${g.id}: ${(err as Error).message}; skipped`); counts.bad++; continue }
    const state = g.state && typeof g.state === 'object' && Object.keys(g.state).length ? normalize(g.state, board) : freshState(board)
    const r = await db.query(
      `INSERT INTO dunderjeep.leopardy_games (id, host_uid, host_name, title, data, state, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
      [g.id, host, str(g.hostDisplayName), str(g.title) || board.title, board, state, when(g.createdAt), when(g.updatedAt ?? g.createdAt)])
    counts.leopardy += r.rowCount ?? 0
  }
  for (const p of data.foodPairings ?? []) {
    const owner = map.get(str(p.ownerId))
    if (!owner) { skip(p.ownerId); continue }
    if (!str(p.base) || !str(p.partner)) { counts.bad++; continue }
    const r = await db.query(
      `INSERT INTO dunderjeep.food_pairings (id, owner_uid, base, partner, why, notes, tags, synergy, favorite, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (id) DO NOTHING`,
      [p.id, owner, str(p.base), str(p.partner), str(p.why), str(p.notes), (Array.isArray(p.tags) ? p.tags : []).map(String),
        Math.max(0, Math.min(10, int(p.synergy))), p.favorite === true, when(p.createdAt), when(p.updatedAt ?? p.createdAt)])
    counts.pairings += r.rowCount ?? 0
  }
  for (const b of data.nanoBooks ?? []) {
    const owner = map.get(str(b.ownerUid))
    if (!owner) { skip(b.ownerUid); continue }
    const total = Math.max(1, int(b.targetTotal, 50000))
    const days = Math.max(1, int(b.targetDays, 30))
    const start = localDay(b.startDate || b.monthStart) || new Date().toISOString().slice(0, 10)
    const r = await db.query(
      `INSERT INTO dunderjeep.nano_books (id, owner_uid, owner_name, title, current_count, target_total, target_days, daily_goal, start_date, public, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (id) DO NOTHING`,
      [b.id, owner, str(b.ownerName), str(b.title) || 'Untitled', int(b.currentCount), total, days, int(b.dailyGoal, Math.ceil(total / days)),
        start, b.public !== false, when(b.createdAt), when(b.updatedAt ?? b.createdAt)])
    counts.books += r.rowCount ?? 0
    for (const u of b.updates ?? []) {
      // The update's id is its day (YYYY-MM-DD), as NaNo wrote it.
      const day = /^\d{4}-\d{2}-\d{2}$/.test(u.id) ? u.id : str(u.at).slice(0, 10)
      if (!day) continue
      const d = await db.query(
        `INSERT INTO dunderjeep.nano_days (book_id, day, delta, count, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
        [b.id, day, int(u.delta), int(u.count), when(u.at)])
      counts.days += d.rowCount ?? 0
    }
  }
  await db.query(dry ? 'ROLLBACK' : 'COMMIT')
} catch (err) {
  await db.query('ROLLBACK')
  throw err
} finally {
  await db.end()
}

console.log(`${dry ? 'Would import' : 'Imported'}: ${counts.leopardy} Leopardy games, ${counts.pairings} pairings, ${counts.books} books with ${counts.days} days.`)
if (counts.bad) console.log(`${counts.bad} unusable record(s) skipped.`)
for (const [uid, n] of skipped) console.log(`Skipped ${n} record(s) of Firebase owner ${uid}: no --map for it.`)
