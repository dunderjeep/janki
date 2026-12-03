/** DunderJeep's own tables, in the `dunderjeep` schema (migrations/0001_dunderjeep.sql). */
import { bigserial, boolean, date, integer, jsonb, pgSchema, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'
import type { BoardData, LeopardyState } from './leopardy/logic'
import type { Racks, Scores } from './babble/logic'

const dj = pgSchema('dunderjeep')

const stamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}

export const leopardyGames = dj.table('leopardy_games', {
  id: text('id').primaryKey(),
  hostUid: text('host_uid').notNull(),
  hostName: text('host_name').notNull().default(''),
  title: text('title').notNull(),
  data: jsonb('data').$type<BoardData>().notNull(),
  state: jsonb('state').$type<LeopardyState>().notNull(),
  playerUids: text('player_uids').array().notNull().default([]),
  ...stamps,
})
export type LeopardyRow = typeof leopardyGames.$inferSelect

export const babbleGames = dj.table('babble_games', {
  id: text('id').primaryKey(),
  title: text('title').notNull().default('Babble'),
  hostUid: text('host_uid').notNull(),
  guestUid: text('guest_uid'),
  currentTurnUid: text('current_turn_uid'),
  boardRows: text('board_rows').array().notNull(),
  bag: text('bag').notNull(),
  racks: jsonb('racks').$type<Racks>().notNull(),
  scores: jsonb('scores').$type<Scores>().notNull(),
  scorelessTurns: integer('scoreless_turns').notNull().default(0),
  status: text('status').$type<'waiting' | 'live' | 'finished'>().notNull().default('waiting'),
  winnerUid: text('winner_uid'),
  ...stamps,
})
export type BabbleRow = typeof babbleGames.$inferSelect

export const babbleChat = dj.table('babble_chat', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  gameId: text('game_id').notNull(),
  senderUid: text('sender_uid').notNull(),
  text: text('text').notNull(),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
})

export const foodPairings = dj.table('food_pairings', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  base: text('base').notNull(),
  partner: text('partner').notNull(),
  why: text('why').notNull().default(''),
  notes: text('notes').notNull().default(''),
  tags: text('tags').array().notNull().default([]),
  synergy: integer('synergy').notNull().default(0),
  favorite: boolean('favorite').notNull().default(false),
  ...stamps,
})
export type FoodPairingRow = typeof foodPairings.$inferSelect

export const nanoBooks = dj.table('nano_books', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  ownerName: text('owner_name').notNull().default(''),
  title: text('title').notNull(),
  currentCount: integer('current_count').notNull().default(0),
  targetTotal: integer('target_total').notNull().default(50000),
  targetDays: integer('target_days').notNull().default(30),
  dailyGoal: integer('daily_goal').notNull().default(1667),
  startDate: date('start_date').notNull(),
  public: boolean('public').notNull().default(true),
  ...stamps,
})
export type NanoBookRow = typeof nanoBooks.$inferSelect

export const nanoDays = dj.table('nano_days', {
  bookId: text('book_id').notNull(),
  day: date('day').notNull(),
  delta: integer('delta').notNull().default(0),
  count: integer('count').notNull().default(0),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.bookId, t.day] })])
