/** Lists, their collections, and the things on them, in the `wishlist` schema (migrations/0001_wishlist.sql). */
import { boolean, customType, date, integer, numeric, pgSchema, real, smallint, text, timestamp } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

const wishlist = pgSchema('wishlist')

export const lists = wishlist.table('lists', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  title: text('title').notNull(),
  notes: text('notes').notNull().default(''),
  contactIds: text('contact_ids').array().notNull().default([]),
  occasionOn: date('occasion_on'),
  sort: real('sort').notNull().default(0),
  archived: boolean('archived').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const collections = wishlist.table('collections', {
  id: text('id').primaryKey(),
  listId: text('list_id').notNull(),
  ownerUid: text('owner_uid').notNull(),
  title: text('title').notNull(),
  sort: real('sort').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const items = wishlist.table('items', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  listId: text('list_id').notNull(),
  collectionId: text('collection_id'),
  title: text('title').notNull(),
  url: text('url'),
  site: text('site').notNull().default(''),
  description: text('description').notNull().default(''),
  notes: text('notes').notNull().default(''),
  price: numeric('price', { precision: 12, scale: 2 }),
  currency: text('currency').notNull().default(''),
  quantity: integer('quantity').notNull().default(1),
  priority: smallint('priority').notNull().default(0),
  status: text('status').notNull().default('want'),
  contactId: text('contact_id'),
  image: bytea('image'),
  imageType: text('image_type'),
  imageFrom: text('image_from'),
  sort: real('sort').notNull().default(0),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export type ListRow = typeof lists.$inferSelect
export type CollectionRow = typeof collections.$inferSelect
export type ItemRow = typeof items.$inferSelect
