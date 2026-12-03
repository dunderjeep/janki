/** Titles to watch and the times they were watched, in the `reading` schema (migrations/0004_watch.sql). */
import { customType, date, integer, pgSchema, real, text, timestamp } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

const reading = pgSchema('reading')

export const watchTitles = reading.table('watch_titles', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  title: text('title').notNull(),
  kind: text('kind').notNull().default('movie'),
  year: integer('year'),
  endYear: integer('end_year'),
  people: text('people').array().notNull().default([]),
  runtime: integer('runtime'),
  seasons: integer('seasons'),
  genres: text('genres').array().notNull().default([]),
  description: text('description').notNull().default(''),
  imdbId: text('imdb_id'),
  source: text('source').notNull().default('manual'),
  sourceRef: text('source_ref'),
  link: text('link'),
  recommendedBy: text('recommended_by').notNull().default(''),
  tags: text('tags').array().notNull().default([]),
  poster: bytea('poster'),
  posterType: text('poster_type'),
  posterFrom: text('poster_from'),
  orgId: text('org_id'),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const watches = reading.table('watches', {
  id: text('id').primaryKey(),
  titleId: text('title_id').notNull(),
  ownerUid: text('owner_uid').notNull(),
  status: text('status').notNull(),
  season: integer('season'),
  venue: text('venue').notNull().default(''),
  startedOn: date('started_on'),
  finishedOn: date('finished_on'),
  finishedPrecision: text('finished_precision').notNull().default('day'),
  rating: real('rating'),
  notes: text('notes').notNull().default(''),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
})

export type TitleRow = typeof watchTitles.$inferSelect
export type WatchRow = typeof watches.$inferSelect
