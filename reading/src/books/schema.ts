/** Books and the times they were read, in the `reading` schema (migrations/0003_books.sql). */
import { customType, date, integer, pgSchema, real, text, timestamp } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

const reading = pgSchema('reading')

export const books = reading.table('books', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  authors: text('authors').array().notNull().default([]),
  year: integer('year'),
  isbn: text('isbn'),
  pages: integer('pages'),
  publisher: text('publisher').notNull().default(''),
  description: text('description').notNull().default(''),
  language: text('language').notNull().default(''),
  series: text('series').notNull().default(''),
  seriesNo: real('series_no'),
  subjects: text('subjects').array().notNull().default([]),
  source: text('source').notNull().default('manual'),
  sourceRef: text('source_ref'),
  cover: bytea('cover'),
  coverType: text('cover_type'),
  coverFrom: text('cover_from'),
  orgId: text('org_id'),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const bookReads = reading.table('book_reads', {
  id: text('id').primaryKey(),
  bookId: text('book_id').notNull(),
  ownerUid: text('owner_uid').notNull(),
  status: text('status').notNull(),
  format: text('format').notNull().default('book'),
  startedOn: date('started_on'),
  finishedOn: date('finished_on'),
  finishedPrecision: text('finished_precision').notNull().default('day'),
  rating: real('rating'),
  notes: text('notes').notNull().default(''),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
})

export type BookRow = typeof books.$inferSelect
export type ReadRow = typeof bookReads.$inferSelect
