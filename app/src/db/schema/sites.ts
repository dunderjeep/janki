/**
 * Sites — words and pictures published for websites. Postgres schema "sites".
 *
 *   published_copy  frozen copies of a project doc's Markdown, one row per
 *                   revision of a site's copy, never changed after insert
 *                   except `withdrawn_at`. See lib/sites/SITE-COPY.md.
 *   published_writing, published_writing_files, published_pins
 *                   frozen writing pages (with their images) and gallery
 *                   pins, the same way; a trigger refuses any other update.
 *                   See lib/sites/WRITING-AND-PINS.md.
 *   layout_drafts, published_layouts
 *                   the front page as blocks: the owner's draft, and frozen
 *                   revisions whose pictures are frozen files in the storage
 *                   bucket. See lib/sites/web/blocks.ts.
 */
import { boolean, customType, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { nanoid } from 'nanoid'
import { porcupinPins } from './porcupin'
import { sbItems } from './scatterbrain'

const sites = pgSchema('sites')

export const sitesPublishedCopy = sites.table(
  'published_copy',
  {
    id: text('id').primaryKey().$defaultFn(() => nanoid()),
    ownerUid: text('owner_uid').notNull(),
    site: text('site').notNull(),
    rev: integer('rev').notNull(),
    /** The doc it was made from; kept (as null) when the doc is deleted, since the copy is frozen. */
    sourceItemId: text('source_item_id').references(() => sbItems.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    markdown: text('markdown').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('published_copy_owner_uid_site_rev_key').on(t.ownerUid, t.site, t.rev),
    index('sites_published_copy_source_idx').on(t.sourceItemId),
  ],
)

export type SitesPublishedCopy = typeof sitesPublishedCopy.$inferSelect

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

export type FrozenExt = 'jpg' | 'png' | 'gif' | 'webp'

/**
 * Writing pages: one row per published rev of a post, which is (owner, site,
 * slug). The slug is made at the first publish and kept for every rev.
 */
export const sitesPublishedWriting = sites.table(
  'published_writing',
  {
    id: text('id').primaryKey().$defaultFn(() => nanoid()),
    ownerUid: text('owner_uid').notNull(),
    site: text('site').notNull(),
    slug: text('slug').notNull(),
    rev: integer('rev').notNull(),
    /** The item it was made from; kept (as null) when the item is deleted. */
    sourceItemId: text('source_item_id').references(() => sbItems.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    markdown: text('markdown').notNull(),
    words: integer('words').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('published_writing_owner_uid_site_slug_rev_key').on(t.ownerUid, t.site, t.slug, t.rev),
    index('sites_published_writing_source_idx').on(t.ownerUid, t.sourceItemId),
  ],
)

/** The images frozen with a writing rev, in attachment order (n from 1). */
export const sitesPublishedWritingFiles = sites.table(
  'published_writing_files',
  {
    id: text('id').primaryKey().$defaultFn(() => nanoid()),
    writingId: text('writing_id').notNull().references(() => sitesPublishedWriting.id, { onDelete: 'cascade' }),
    n: integer('n').notNull(),
    ext: text('ext').$type<FrozenExt>().notNull(),
    bytes: bytea('bytes').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    alt: text('alt').notNull().default(''),
    caption: text('caption').notNull().default(''),
    sourcePinId: text('source_pin_id').references(() => porcupinPins.id, { onDelete: 'set null' }),
  },
  (t) => [uniqueIndex('published_writing_files_writing_id_n_key').on(t.writingId, t.n)],
)

export type GalleryPinKind = 'photo' | 'video' | 'link'

/** Porcupin pins published to the gallery: one row per rev, with the frozen image. */
export const sitesPublishedPins = sites.table(
  'published_pins',
  {
    id: text('id').primaryKey().$defaultFn(() => nanoid()),
    ownerUid: text('owner_uid').notNull(),
    /** Public ("p_" + 10): it names the files on sites, so it is not the pin's own id. */
    publicId: text('public_id').notNull(),
    pinId: text('pin_id').references(() => porcupinPins.id, { onDelete: 'set null' }),
    rev: integer('rev').notNull(),
    kind: text('kind').$type<GalleryPinKind>().notNull(),
    title: text('title').notNull().default(''),
    caption: text('caption').notNull().default(''),
    alt: text('alt').notNull().default(''),
    url: text('url'),
    youtubeId: text('youtube_id'),
    host: text('host'),
    animated: boolean('animated').notNull().default(false),
    width: integer('width'),
    height: integer('height'),
    image: bytea('image'),
    imageExt: text('image_ext').$type<FrozenExt>(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('published_pins_owner_uid_public_id_rev_key').on(t.ownerUid, t.publicId, t.rev),
    index('sites_published_pins_pin_idx').on(t.ownerUid, t.pinId),
  ],
)

export type SitesPublishedWriting = typeof sitesPublishedWriting.$inferSelect
export type SitesPublishedPin = typeof sitesPublishedPins.$inferSelect

/** The owner's draft of a site family's front page (cc, shared by cc and cc-no): blocks as lib/sites/web/blocks.ts checks them. */
export const sitesLayoutDrafts = sites.table(
  'layout_drafts',
  {
    ownerUid: text('owner_uid').notNull(),
    site: text('site').notNull(),
    blocks: jsonb('blocks').notNull(),
    /** Every save names the version it was made from; a stale one is refused. */
    version: integer('version').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ownerUid, t.site] })],
)

/** One frozen file of a published layout, in the storage bucket. */
export interface LayoutFile {
  /** The public name: `<32 hex of its sha256>.<ext>`. */
  name: string
  /** The bucket key: `sites/page/<sha256>.<ext>`, never overwritten. */
  key: string
  type: string
  size: number
}

/** Frozen revisions of a front page: one row per rev, never changed but for withdrawn_at. */
export const sitesPublishedLayouts = sites.table(
  'published_layouts',
  {
    id: text('id').primaryKey().$defaultFn(() => nanoid()),
    ownerUid: text('owner_uid').notNull(),
    site: text('site').notNull(),
    rev: integer('rev').notNull(),
    /** The draft's blocks as they were published. */
    source: jsonb('source').notNull(),
    /** The blocks resolved: pictures as frozen files, collections as the list they were. */
    blocks: jsonb('blocks').notNull(),
    files: jsonb('files').$type<LayoutFile[]>().notNull().default([]),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('published_layouts_owner_uid_site_rev_key').on(t.ownerUid, t.site, t.rev)],
)
