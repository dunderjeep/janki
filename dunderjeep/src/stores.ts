/** Food Pairing Lab and NaNoKingORamaThon: one person's records, no live play. */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { AppError } from '@janki/app-kit/api'
import { db, dunderjeepHost } from './host'
import { foodPairings, nanoBooks, nanoDays } from './schema'

const text = (v: unknown, what: string, max: number, required = false) => {
  const t = typeof v === 'string' ? v.trim() : ''
  if (required && !t) throw new AppError(`${what} is missing`)
  if (t.length > max) throw new AppError(`${what} is too long`)
  return t
}

// ── Food Pairing Lab ─────────────────────────────────────────────────────────

export type Pairing = {
  id: string; base: string; partner: string; why: string; notes: string; tags: string[]
  synergy: number; favorite: boolean; createdAt: string
}

export async function listPairings(uid: string): Promise<Pairing[]> {
  const rows = await db.select().from(foodPairings).where(eq(foodPairings.ownerUid, uid)).orderBy(desc(foodPairings.createdAt))
  return rows.map((p) => ({
    id: p.id, base: p.base, partner: p.partner, why: p.why, notes: p.notes, tags: p.tags,
    synergy: p.synergy, favorite: p.favorite, createdAt: p.createdAt.toISOString(),
  }))
}

export async function addPairing(uid: string, b: Record<string, unknown>) {
  const tags = (Array.isArray(b.tags) ? b.tags : String(b.tags ?? '').split(','))
    .map((t) => String(t).trim()).filter(Boolean).slice(0, 20).map((t) => t.slice(0, 40))
  const synergy = Math.max(0, Math.min(10, Math.round(Number(b.synergy) || 0)))
  const id = nanoid(12)
  await db.insert(foodPairings).values({
    id, ownerUid: uid,
    base: text(b.base, 'The anchor ingredient', 120, true),
    partner: text(b.partner, 'The pairing', 200, true),
    why: text(b.why, 'Why it works', 4000), notes: text(b.notes, 'Notes', 4000), tags, synergy,
  })
  return { id }
}

export async function setFavorite(uid: string, id: string, favorite: boolean) {
  const res = await db.update(foodPairings).set({ favorite, updatedAt: new Date() })
    .where(and(eq(foodPairings.id, id), eq(foodPairings.ownerUid, uid))).returning({ id: foodPairings.id })
  if (!res.length) throw new AppError('Pairing not found', 404)
  return { ok: true }
}

export async function deletePairing(uid: string, id: string) {
  await db.delete(foodPairings).where(and(eq(foodPairings.id, id), eq(foodPairings.ownerUid, uid)))
  return { ok: true }
}

// ── NaNoKingORamaThon ────────────────────────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/

export type Book = {
  id: string; title: string; currentCount: number; targetTotal: number; targetDays: number; dailyGoal: number
  startDate: string; public: boolean; days: Array<{ day: string; delta: number; count: number }>
}

export async function listBooks(uid: string): Promise<Book[]> {
  const books = await db.select().from(nanoBooks).where(eq(nanoBooks.ownerUid, uid)).orderBy(asc(nanoBooks.createdAt))
  const days = books.length
    ? await db.select().from(nanoDays).where(inArray(nanoDays.bookId, books.map((b) => b.id))).orderBy(asc(nanoDays.day))
    : []
  return books.map((b) => ({
    id: b.id, title: b.title, currentCount: b.currentCount, targetTotal: b.targetTotal, targetDays: b.targetDays,
    dailyGoal: b.dailyGoal, startDate: b.startDate, public: b.public,
    days: days.filter((d) => d.bookId === b.id).map((d) => ({ day: d.day, delta: d.delta, count: d.count })),
  }))
}

export async function addBook(uid: string, b: Record<string, unknown>) {
  const title = text(b.title, 'The title', 200, true)
  const total = Math.max(1, Math.min(10_000_000, Math.round(Number(b.targetTotal) || 50000)))
  const days = Math.max(1, Math.min(3650, Math.round(Number(b.targetDays) || 30)))
  const startDate = typeof b.startDate === 'string' && DAY.test(b.startDate) ? b.startDate : new Date().toISOString().slice(0, 10)
  const ownerName = (await dunderjeepHost().displayName?.(uid)) ?? ''
  const id = nanoid(12)
  await db.insert(nanoBooks).values({
    id, ownerUid: uid, ownerName, title, targetTotal: total, targetDays: days, dailyGoal: Math.ceil(total / days),
    startDate, public: b.public !== false,
  })
  return { id }
}

/** Adds words written on `day` (the writer's own date, YYYY-MM-DD) to a book. */
export async function addWords(uid: string, id: string, b: Record<string, unknown>) {
  const delta = Math.round(Number(b.delta))
  if (!Number.isFinite(delta) || delta <= 0 || delta > 1_000_000) throw new AppError('Enter the words written, a positive number')
  const day = typeof b.day === 'string' && DAY.test(b.day) ? b.day : new Date().toISOString().slice(0, 10)
  return db.transaction(async (tx) => {
    const [book] = await tx.select().from(nanoBooks).where(and(eq(nanoBooks.id, id), eq(nanoBooks.ownerUid, uid))).for('update')
    if (!book) throw new AppError('Book not found', 404)
    const count = book.currentCount + delta
    await tx.update(nanoBooks).set({ currentCount: count, updatedAt: new Date() }).where(eq(nanoBooks.id, id))
    await tx.insert(nanoDays).values({ bookId: id, day, delta, count })
      .onConflictDoUpdate({ target: [nanoDays.bookId, nanoDays.day], set: { delta: sql`${nanoDays.delta} + ${delta}`, count, at: new Date() } })
    return { count, hitDailyGoal: delta >= book.dailyGoal }
  })
}

export async function deleteBook(uid: string, id: string) {
  await db.delete(nanoBooks).where(and(eq(nanoBooks.id, id), eq(nanoBooks.ownerUid, uid)))
  return { ok: true }
}

/** Writers by words in their public books. */
export async function leaderboard(): Promise<Array<{ name: string; total: number }>> {
  const rows = await db.select({
    name: sql<string>`max(${nanoBooks.ownerName})`,
    total: sql<number>`sum(${nanoBooks.currentCount})::int`,
  }).from(nanoBooks).where(eq(nanoBooks.public, true)).groupBy(nanoBooks.ownerUid)
    .orderBy(desc(sql`sum(${nanoBooks.currentCount})`)).limit(50)
  return rows.map((r) => ({ name: r.name || 'Anonymous', total: r.total }))
}
