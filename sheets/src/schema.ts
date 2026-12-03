/** Sheets' own table, in the `sheets` schema (migrations/0001_sheets.sql). */
import { integer, jsonb, pgSchema, text, timestamp } from 'drizzle-orm/pg-core'

const sheets = pgSchema('sheets')

export const workbooks = sheets.table('workbooks', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  title: text('title').notNull(),
  data: jsonb('data').notNull(),
  version: integer('version').notNull().default(1),
  sourceName: text('source_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  openedAt: timestamp('opened_at', { withTimezone: true }),
})

export type WorkbookRow = typeof workbooks.$inferSelect
