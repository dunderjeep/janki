/**
 * Sketch — freehand drawings (Excalidraw scenes), drawn with a pen on the
 * iPad or a mouse anywhere. Postgres schema "sketch".
 *
 *   drawings  one canvas: the editable scene as JSON, plus an SVG snapshot
 *             that the rest of janki can show without loading Excalidraw.
 *             `version` goes up on every save, so a save made from a stale
 *             copy (the same drawing open on two devices) is refused.
 *             `pin_id` is its Porcupin pin, if it has been put on a board.
 *   revisions  earlier states of a drawing, kept as it is saved (throttled).
 *   published  frozen copies of drawings published for websites: one row per
 *             revision of a slot or a gallery entry, never changed after insert
 *             except `withdrawn_at`. See lib/sketch/ART-MANIFEST.md.
 *   slots      placeholders a site asks for ("cc/hero", aspect "4:5").
 *   gallery    drawings marked public.
 */
import { pgSchema, text, integer, jsonb, timestamp, index, customType, uniqueIndex } from 'drizzle-orm/pg-core'
import { nanoid } from 'nanoid'
import { porcupinPins } from './porcupin'

export const sketch = pgSchema('sketch')

export const sketchDrawings = sketch.table(
  'drawings',
  {
    id: text('id').primaryKey().$defaultFn(() => nanoid()),
    ownerUid: text('owner_uid').notNull(),
    title: text('title').notNull(),
    scene: jsonb('scene').notNull(),
    svg: text('svg'),
    version: integer('version').notNull().default(1),
    /** The Porcupin pin showing this drawing, re-rendered on each save. */
    pinId: text('pin_id').references(() => porcupinPins.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sketch_drawings_owner_updated_idx').on(t.ownerUid, t.updatedAt)],
)

export type SketchDrawing = typeof sketchDrawings.$inferSelect

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

export const sketchRevisions = sketch.table(
  'revisions',
  {
    id: text('id').primaryKey().$defaultFn(() => nanoid()),
    drawingId: text('drawing_id').notNull().references(() => sketchDrawings.id, { onDelete: 'cascade' }),
    ownerUid: text('owner_uid').notNull(),
    /** The drawing's version this was. */
    version: integer('version').notNull(),
    title: text('title').notNull(),
    scene: jsonb('scene').notNull(),
    svg: text('svg'),
    elementCount: integer('element_count').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sketch_revisions_drawing_idx').on(t.drawingId, t.createdAt)],
)

export const sketchPublished = sketch.table(
  'published',
  {
    id: text('id').primaryKey().$defaultFn(() => nanoid()),
    ownerUid: text('owner_uid').notNull(),
    drawingId: text('drawing_id').references(() => sketchDrawings.id, { onDelete: 'set null' }),
    kind: text('kind').$type<'slot' | 'gallery'>().notNull(),
    /** A slot's key ("cc/hero") or a gallery entry's public id. */
    target: text('target').notNull(),
    rev: integer('rev').notNull(),
    scene: jsonb('scene').notNull(),
    svg: text('svg').notNull(),
    png: bytea('png').notNull(),
    line: text('line'),
    ink: text('ink').$type<'mono' | 'color'>().notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('published_owner_uid_kind_target_rev_key').on(t.ownerUid, t.kind, t.target, t.rev)],
)

export const sketchSlots = sketch.table(
  'slots',
  {
    id: text('id').primaryKey().$defaultFn(() => nanoid()),
    ownerUid: text('owner_uid').notNull(),
    key: text('key').notNull(),
    site: text('site').notNull(),
    label: text('label').notNull(),
    /** "W:H" in small integers. */
    aspect: text('aspect').notNull(),
    alt: text('alt').notNull().default(''),
    sort: integer('sort').notNull().default(0),
    drawingId: text('drawing_id').references(() => sketchDrawings.id, { onDelete: 'set null' }),
    publishedId: text('published_id').references(() => sketchPublished.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('slots_owner_uid_key_key').on(t.ownerUid, t.key), index('sketch_slots_owner_site_idx').on(t.ownerUid, t.site, t.sort)],
)

export const sketchGallery = sketch.table('gallery', {
  /** Public: it names the files on sites, so it is not the drawing's own id. */
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  drawingId: text('drawing_id').notNull().unique().references(() => sketchDrawings.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  caption: text('caption').notNull().default(''),
  alt: text('alt').notNull().default(''),
  publishedId: text('published_id').references(() => sketchPublished.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export type SketchRevision = typeof sketchRevisions.$inferSelect
export type SketchPublished = typeof sketchPublished.$inferSelect
export type SketchSlot = typeof sketchSlots.$inferSelect
export type SketchGalleryEntry = typeof sketchGallery.$inferSelect
