/** Reading's own table, in the `reading` schema (migrations/0001_reading.sql, 0002_filed.sql). */
import { customType, integer, pgSchema, real, text, timestamp } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

const reading = pgSchema('reading')

export const documents = reading.table('documents', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  title: text('title').notNull(),
  byline: text('byline').notNull().default(''),
  source: text('source').notNull(),
  sourceRef: text('source_ref'),
  kind: text('kind').notNull(),
  body: text('body').notNull().default(''),
  plain: text('plain').notNull().default(''),
  file: bytea('file'),
  words: integer('words').notNull().default(0),
  writtenAt: timestamp('written_at', { withTimezone: true }),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  openedAt: timestamp('opened_at', { withTimezone: true }),
  progress: real('progress').notNull().default(0),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  /** Filed away for reference, in this folder (Receipts, Reference…); null is not filed. */
  filedIn: text('filed_in'),
})

export type DocumentRow = typeof documents.$inferSelect
