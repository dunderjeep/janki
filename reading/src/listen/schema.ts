/** Tracks and playlists to listen to, in the `reading` schema (migrations/0005_listen.sql). */
import { bigint, customType, doublePrecision, integer, pgSchema, real, text, timestamp } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

const reading = pgSchema('reading')

export const listenTracks = reading.table('listen_tracks', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  title: text('title').notNull(),
  artist: text('artist').notNull().default(''),
  album: text('album').notNull().default(''),
  trackNo: integer('track_no'),
  year: integer('year'),
  kind: text('kind').notNull(),
  ref: text('ref').notNull().default(''),
  sourceUrl: text('source_url'),
  fileKey: text('file_key'),
  fileType: text('file_type'),
  fileSize: bigint('file_size', { mode: 'number' }),
  fileName: text('file_name'),
  duration: real('duration'),
  art: bytea('art'),
  artType: text('art_type'),
  artFrom: text('art_from'),
  tags: text('tags').array().notNull().default([]),
  plays: integer('plays').notNull().default(0),
  lastPlayedAt: timestamp('last_played_at', { withTimezone: true }),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const listenPlaylists = reading.table('listen_playlists', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  name: text('name').notNull(),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const listenPlaylistItems = reading.table('listen_playlist_items', {
  id: text('id').primaryKey(),
  playlistId: text('playlist_id').notNull(),
  trackId: text('track_id').notNull(),
  ownerUid: text('owner_uid').notNull(),
  position: doublePrecision('position').notNull(),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
})

export type TrackRow = typeof listenTracks.$inferSelect
