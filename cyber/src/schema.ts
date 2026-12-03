/** Grades and check results, in the `cyber` schema (migrations/0001_cyber.sql). */
import { bigserial, integer, jsonb, pgSchema, primaryKey, smallint, text, timestamp } from 'drizzle-orm/pg-core'

const cyber = pgSchema('cyber')

export const grades = cyber.table('grades', {
  ownerUid: text('owner_uid').notNull(),
  story: text('story').notNull(),
  step: integer('step').notNull(),
  grade: smallint('grade').notNull(),
  tries: integer('tries').notNull().default(1),
  gradedAt: timestamp('graded_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.ownerUid, t.story, t.step] })])

export type Evidence = { label: string; value: string; ok?: boolean }

export const results = cyber.table('results', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  checkId: text('check_id').notNull(),
  status: text('status').notNull(),
  summary: text('summary').notNull().default(''),
  evidence: jsonb('evidence').$type<Evidence[]>().notNull().default([]),
  source: text('source').notNull().default('live'),
  ranWhere: text('ran_where').notNull().default(''),
  checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
})
