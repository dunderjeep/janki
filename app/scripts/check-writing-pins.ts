/**
 * End-to-end check of writing pages and gallery pins (lib/sites/WRITING-AND-PINS.md),
 * against a throwaway user that is wiped before and after: slugs (æøå,
 * uniqueness, kept across revs and renames), frozen revs (a trigger refuses
 * updates), images re-encoded without EXIF or GPS and at most 2000 px, GIFs
 * kept up to 8 MB, NSFW and non-http links refused, unpublish, other owners
 * invisible, the manifest's gallery with drawings and pins together.
 *
 *   cd app && set -a && . ./.env.local && set +a && \
 *     DATABASE_URL=postgresql://…/a_throwaway_db PORCUPIN_BUCKET=writingtest-something \
 *     SITES_OWNER=writing-pins-check-user-0001 SKETCH_ART_OWNER=writing-pins-check-user-0001 \
 *     npx tsx scripts/check-writing-pins.ts
 *
 * Both owners must be the throwaway id above, and PORCUPIN_BUCKET must be a
 * throwaway bucket whose name starts with "writingtest-" (the check refuses
 * anything else, and removes the bucket afterwards). With CHECK_BASE_URL set
 * (a running janki on the same database, bucket and owners) it also checks
 * the HTTP side: the public endpoints and their headers, the same 404 for
 * every failure, path traversal, and that every write needs a sign-in. With
 * AUTH_SECRET set as well (that server's), it publishes over HTTP too.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DeleteBucketCommand, DeleteObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3'
import { eq, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { db } from '../src/db'
import { porcupinBoards, porcupinPins } from '../src/db/schema/porcupin'
import { sbWorks } from '../src/db/schema/scatterbrain'
import { sitesPublishedPins, sitesPublishedWriting } from '../src/db/schema/sites'
import { sketchDrawings, sketchGallery, sketchPublished, sketchSlots } from '../src/db/schema/sketch'
import { createPin, deletePin, updatePin } from '../src/lib/porcupin/store'
import { attachPin, createItem, createWork, saveBody, updateItem } from '../src/lib/scatterbrain/store'
import { freezeImage, MAX_GIF_BYTES } from '../src/lib/sites/freeze'
import { galleryPinEntries, pinGallery, publishPin, sourceOf, unpublishPin, type GalleryPinEntry } from '../src/lib/sites/gallery'
import { freeSlug, slugify, validSlug } from '../src/lib/sites/slug'
import { publishWriting, unpublishWriting, writingFile, writingFor, writingOfItem, type WritingFeed } from '../src/lib/sites/writing'
import { artFile, manifestFor, parseFilePath, upsertSlot } from '../src/lib/sketch/art'
import { createDrawing } from '../src/lib/sketch/store'
import { s3 } from '../src/lib/storage'

const UID = 'writing-pins-check-user-0001'
const OTHER = 'writing-pins-check-user-0002'
const SITE = 'tst'
const BUCKET = process.env.PORCUPIN_BUCKET ?? ''
const BASE = process.env.CHECK_BASE_URL?.replace(/\/$/, '')

let passed = 0
async function step(name: string, run: () => Promise<void> | void) {
  await run()
  passed++
  console.log(`ok   ${name}`)
}

const sha = (b: Buffer | Uint8Array) => createHash('sha256').update(b).digest('hex')

// ── Pictures made here ─────────────────────────────────────────────────────

/** A 3000×2000 JPEG carrying a camera and a GPS position in its EXIF. */
async function gpsJpeg(color = '#7a9'): Promise<Buffer> {
  return sharp({ create: { width: 3000, height: 2000, channels: 3, background: color } })
    .jpeg()
    .withExif({
      IFD0: { Make: 'TestCam', Model: 'GPS-9000', Copyright: 'SECRET-OWNER' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '59/1 54/1 3000/100', GPSLongitudeRef: 'E', GPSLongitude: '10/1 45/1 0/1' },
    })
    .toBuffer()
}

/** A sideways photo: stored 1200×800 with EXIF orientation 6 (upright it is 800×1200). */
async function sidewaysJpeg(): Promise<Buffer> {
  return sharp({ create: { width: 1200, height: 800, channels: 3, background: '#a75' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer()
}

async function alphaPng(): Promise<Buffer> {
  return sharp({ create: { width: 300, height: 200, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.5 } } }).png().toBuffer()
}

/** A three-frame animated GIF. */
async function animatedGif(first = '#f00'): Promise<Buffer> {
  const frame = (c: string) => sharp({ create: { width: 40, height: 30, channels: 4, background: c } }).png().toBuffer()
  return sharp([await frame(first), await frame('#0f0'), await frame('#00f')], { join: { animated: true } }).gif({ delay: 100 }).toBuffer()
}

/** Starts like a GIF and is over the cap; the cap is checked before anything reads it. */
const hugeGif = () => Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(MAX_GIF_BYTES + 1024, 1)])

/** No EXIF, no GPS pointer, no camera strings, at most 2000 px. */
async function assertClean(bytes: Buffer, what: string) {
  const m = await sharp(bytes).metadata()
  assert.equal(m.exif, undefined, `${what}: no EXIF`)
  assert.equal(m.icc, undefined, `${what}: no ICC profile`)
  assert.equal(m.xmp, undefined, `${what}: no XMP`)
  for (const s of ['Exif\0', 'TestCam', 'GPS-9000', 'SECRET-OWNER']) assert.ok(!bytes.includes(Buffer.from(s, 'latin1')), `${what}: no ${JSON.stringify(s)}`)
  assert.ok(Math.max(m.width!, m.height!) <= 2000, `${what}: at most 2000 px`)
}

async function newPin(uid: string, bytes: Buffer, opts: { title?: string; sourceUrl?: string | null; name?: string } = {}) {
  const { pin } = await createPin(uid, {
    filename: opts.name ?? 'test.jpg',
    bytes,
    thumb: null,
    width: null,
    height: null,
    boardId: null,
    sourceUrl: opts.sourceUrl ?? null,
    title: opts.title ?? null,
  })
  return pin.id
}

// ── Shapes, exactly as the contract lays them out ──────────────────────────

function validateFeed(f: WritingFeed, site: string) {
  assert.deepEqual(Object.keys(f), ['version', 'site', 'generatedAt', 'posts'])
  assert.equal(f.version, 1)
  assert.equal(f.site, site)
  assert.ok(f.generatedAt.endsWith('Z') && !Number.isNaN(Date.parse(f.generatedAt)))
  for (const p of f.posts) {
    assert.deepEqual(Object.keys(p), ['slug', 'title', 'summary', 'rev', 'firstPublishedAt', 'publishedAt', 'markdown', 'words', 'images'])
    assert.ok(validSlug(p.slug))
    assert.ok(Number.isInteger(p.rev) && p.rev >= 1 && Number.isInteger(p.words))
    assert.ok(p.firstPublishedAt <= p.publishedAt)
    p.images.forEach((im, i) => {
      assert.deepEqual(Object.keys(im), ['n', 'file', 'width', 'height', 'alt', 'caption'])
      assert.equal(im.n, i + 1)
      assert.match(im.file, new RegExp(`^writing/${p.slug}\\.r${p.rev}\\.${im.n}\\.(jpg|png|gif|webp)$`))
    })
  }
  const firsts = f.posts.map((p) => p.firstPublishedAt)
  assert.deepEqual(firsts, [...firsts].sort().reverse(), 'newest firstPublishedAt first')
}

const PIN_KEYS: Record<string, string[]> = {
  photo: ['kind', 'id', 'rev', 'publishedAt', 'title', 'caption', 'alt', 'width', 'height', 'animated', 'files'],
  video: ['kind', 'id', 'rev', 'publishedAt', 'title', 'caption', 'alt', 'youtubeId', 'url', 'width', 'height', 'files'],
  link: ['kind', 'id', 'rev', 'publishedAt', 'title', 'caption', 'alt', 'url', 'host', 'width', 'height', 'files'],
}

function validatePin(e: GalleryPinEntry) {
  const keys = Object.keys(e)
  if (e.kind === 'link' && e.files.image === null) assert.deepEqual(keys, PIN_KEYS.link.filter((k) => k !== 'width' && k !== 'height'))
  else assert.deepEqual(keys, PIN_KEYS[e.kind], e.kind)
  assert.match(e.id, /^p_[0-9a-z]{10}$/)
  if (e.files.image) {
    assert.match(e.files.image, new RegExp(`^gallery/${e.id}\\.r${e.rev}\\.(jpg|png|gif|webp)$`))
    assert.ok(parseFilePath(e.files.image), 'servable path')
  }
  if ('url' in e) assert.match(e.url, /^https?:\/\//)
}

// ── Throwaway state ────────────────────────────────────────────────────────

async function wipe() {
  for (const uid of [UID, OTHER]) {
    await db.delete(sitesPublishedWriting).where(eq(sitesPublishedWriting.ownerUid, uid))
    await db.delete(sitesPublishedPins).where(eq(sitesPublishedPins.ownerUid, uid))
    await db.delete(sketchGallery).where(eq(sketchGallery.ownerUid, uid))
    await db.delete(sketchSlots).where(eq(sketchSlots.ownerUid, uid))
    await db.delete(sketchPublished).where(eq(sketchPublished.ownerUid, uid))
    await db.delete(sketchDrawings).where(eq(sketchDrawings.ownerUid, uid))
    await db.delete(sbWorks).where(eq(sbWorks.ownerUid, uid))
    for (const p of await db.select({ id: porcupinPins.id }).from(porcupinPins).where(eq(porcupinPins.ownerUid, uid))) await deletePin(uid, p.id)
    await db.delete(porcupinBoards).where(eq(porcupinBoards.ownerUid, uid))
  }
}

async function dropBucket() {
  for (;;) {
    const list = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET })).catch(() => null)
    if (!list?.Contents?.length) break
    await Promise.all(list.Contents.map((o) => s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: o.Key! }))))
  }
  await s3.send(new DeleteBucketCommand({ Bucket: BUCKET })).catch(() => {})
}

/** A raw UPDATE that the frozen-rows trigger must refuse. */
async function refused(query: ReturnType<typeof sql>, what: string) {
  await assert.rejects(db.execute(query), (err: Error & { cause?: Error }) => /rows are frozen/.test((err.cause ?? err).message), what)
}

async function main() {
  assert.equal(process.env.SITES_OWNER, UID, `run with SITES_OWNER=${UID}`)
  assert.equal(process.env.SKETCH_ART_OWNER, UID, `run with SKETCH_ART_OWNER=${UID}`)
  assert.ok(BUCKET.startsWith('writingtest-'), 'run with PORCUPIN_BUCKET=writingtest-<something>, a throwaway bucket')
  assert.ok(!/\/forestry(\?|$)/.test(process.env.DATABASE_URL ?? ''), 'run against a throwaway database, not forestry')
  await wipe()
  try {
    // ── Pure pieces ──
    await step('slugs: æøå, accents, punctuation, at most 60, never empty', () => {
      assert.equal(slugify('Blåbærsyltetøy på Ørland'), 'blabaersyltetoy-pa-orland')
      assert.equal(slugify('ÆØÅ æøå'), 'aeoa-aeoa')
      assert.equal(slugify('Café déjà vu — naïve!'), 'cafe-deja-vu-naive')
      assert.equal(slugify('  Code   gardening?! '), 'code-gardening')
      assert.equal(slugify('!!!'), 'post')
      assert.equal(slugify('日本語'), 'post')
      const long = slugify('word '.repeat(40))
      assert.ok(long.length <= 60 && validSlug(long) && !long.endsWith('-'), long)
      const taken = new Set(['a', 'a-2', 'x'.repeat(60)])
      assert.equal(freeSlug('a', (s) => taken.has(s)), 'a-3')
      assert.equal(freeSlug('b', (s) => taken.has(s)), 'b')
      const s = freeSlug('x'.repeat(60), (v) => taken.has(v))
      assert.equal(s, `${'x'.repeat(58)}-2`)
      for (const bad of ['', 'A', 'a--b', '-a', 'a-', 'a_b', 'æ', 'a/b', '..', 'x'.repeat(61), null]) assert.ok(!validSlug(bad), String(bad))
    })

    await step('photos: EXIF and GPS stripped, upright, at most 2000 px; alpha kept as PNG', async () => {
      const raw = await gpsJpeg()
      const m = await sharp(raw).metadata()
      assert.ok(m.exif && m.exif.includes(Buffer.from('TestCam')) && m.exif.includes(Buffer.from([0x25, 0x88])), 'the test photo has EXIF with a GPS pointer')
      const f = await freezeImage(raw)
      assert.equal(f.ext, 'jpg')
      assert.deepEqual([f.width, f.height], [2000, 1333])
      await assertClean(f.bytes, 'jpeg')
      const side = await freezeImage(await sidewaysJpeg())
      assert.deepEqual([side.width, side.height], [800, 1200], 'turned upright')
      assert.equal((await sharp(side.bytes).metadata()).orientation ?? 1, 1)
      const png = await freezeImage(await alphaPng())
      assert.equal(png.ext, 'png')
      assert.ok((await sharp(png.bytes).metadata()).hasAlpha)
    })

    await step('GIFs: kept byte for byte up to 8 MB, refused past it; not images refused', async () => {
      const gif = await animatedGif()
      const f = await freezeImage(gif)
      assert.equal(f.ext, 'gif')
      assert.equal(sha(f.bytes), sha(gif))
      assert.ok(f.animated)
      assert.deepEqual([f.width, f.height], [40, 30])
      await assert.rejects(freezeImage(hugeGif()), /8 MB/)
      await assert.rejects(freezeImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), /not a JPEG/)
    })

    await step('pin sources: YouTube is a video, pages are links, files and no source are photos, only http(s)', () => {
      assert.deepEqual(sourceOf('https://youtu.be/dQw4w9WgXcQ'), { kinds: ['video'], url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', youtubeId: 'dQw4w9WgXcQ', host: 'youtube.com' })
      assert.deepEqual(sourceOf('https://www.example.com/a/page').kinds, ['link', 'photo'])
      assert.equal(sourceOf('https://www.example.com/a/page').host, 'example.com')
      assert.deepEqual(sourceOf('https://cdn.example.com/x.JPG').kinds, ['photo', 'link'])
      assert.deepEqual(sourceOf(null).kinds, ['photo'])
      assert.deepEqual(sourceOf('/sketch/abc').kinds, ['photo'])
      for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'ftp://example.com/x', 'file:///etc/passwd', '//evil.example/x', 'not a url', 'mailto:a@b.c']) {
        assert.throws(() => sourceOf(bad), /http or https|not a web address/, bad)
      }
    })

    // ── Writing ──
    const work = (await createWork(UID, { title: 'Essays' })).id
    const post = (await createItem(UID, work, { kind: 'scene', title: 'Blåbær på Ørland' })).id
    const twin = (await createItem(UID, work, { kind: 'scene', title: 'Blåbær på Ørland' })).id
    const TEXT = '# Blåbær\n<!--org :PROPERTIES: -->\nFirst paragraph with ![Raised beds](image:1) in it.\n\nSecond paragraph.\n'
    await saveBody(UID, post, { markdown: TEXT })
    await saveBody(UID, twin, { markdown: 'The twin.\n' })
    const gpsPin = await newPin(UID, await gpsJpeg(), { title: 'Raised beds in the snow' })
    const gifPin = await newPin(UID, await animatedGif(), { name: 'dance.gif' })
    await attachPin(UID, { workId: work, itemId: post, pinId: gpsPin, caption: 'Grimstad, March' })
    await attachPin(UID, { workId: work, itemId: post, pinId: gifPin })

    let first: Awaited<ReturnType<typeof publishWriting>>
    let rev1File = ''
    let rev1Sha = ''
    await step('publish: rev 1 at the slug its title makes, Org lines out, images frozen in order', async () => {
      assert.deepEqual((await writingFor(SITE))!.posts, [], 'a valid key with nothing published is an empty list')
      const info = await writingOfItem(UID, post)
      assert.equal(info.suggested, 'blabaer-pa-orland')
      assert.ok(info.sites.includes('cc') && info.sites.includes('cc-no'))
      first = await publishWriting(UID, SITE, { item: post, summary: '  Berries,\n by the sea. ' })
      assert.equal(first.slug, 'blabaer-pa-orland')
      assert.equal(first.rev, 1)
      assert.equal(first.summary, 'Berries, by the sea.')
      assert.ok(first.live)
      const feed = (await writingFor(SITE))!
      validateFeed(feed, SITE)
      const [p] = feed.posts
      assert.equal(p.title, 'Blåbær på Ørland')
      assert.equal(p.markdown, '# Blåbær\nFirst paragraph with ![Raised beds](image:1) in it.\n\nSecond paragraph.\n')
      assert.equal(p.words, 8, 'image marks are not words')
      assert.equal(p.images.length, 2)
      const [a, b] = p.images
      assert.deepEqual(a, { n: 1, file: 'writing/blabaer-pa-orland.r1.1.jpg', width: 2000, height: 1333, alt: 'Raised beds in the snow', caption: 'Grimstad, March' })
      assert.equal(b.file, 'writing/blabaer-pa-orland.r1.2.gif')
      assert.equal(b.alt, 'Blåbær på Ørland', 'a pin with no title took the item title when attached')
      const jpg = (await writingFile(SITE, a.file.split('/')))!
      await assertClean(jpg.bytes, 'writing jpeg')
      rev1File = a.file
      rev1Sha = sha(jpg.bytes)
      const gif = (await writingFile(SITE, b.file.split('/')))!
      assert.equal(gif.ext, 'gif')
      assert.ok((await sharp(gif.bytes, { animated: true }).metadata()).pages === 3, 'the GIF still moves')
    })

    await step('a second item with the same title gets its own slug', async () => {
      const t = await publishWriting(UID, SITE, { item: twin })
      assert.equal(t.slug, 'blabaer-pa-orland-2')
      assert.equal((await writingFor(SITE))!.posts.length, 2)
      validateFeed((await writingFor(SITE))!, SITE)
    })

    await step('editing, renaming and re-attaching after publishing change nothing served', async () => {
      await saveBody(UID, post, { markdown: 'Rewritten entirely.\n' })
      await updateItem(UID, post, { title: 'Something else' })
      await updatePin(UID, gpsPin, { title: 'Renamed pin' })
      const p = (await writingFor(SITE))!.posts.find((x) => x.slug === 'blabaer-pa-orland')!
      assert.equal(p.rev, 1)
      assert.equal(p.title, 'Blåbær på Ørland')
      assert.ok(p.markdown.startsWith('# Blåbær'))
      assert.equal(p.images[0].alt, 'Raised beds in the snow')
    })

    await step('republish: rev 2 keeps the slug through a rename; asking for another slug is refused', async () => {
      await assert.rejects(publishWriting(UID, SITE, { item: post, slug: 'a-new-address' }), /kept once published/)
      const r2 = await publishWriting(UID, SITE, { item: post, summary: 'Second go.' })
      assert.equal(r2.slug, 'blabaer-pa-orland')
      assert.equal(r2.rev, 2)
      assert.equal(r2.firstPublishedAt, first.firstPublishedAt)
      const same = await publishWriting(UID, SITE, { item: post, slug: 'blabaer-pa-orland' })
      assert.equal(same.rev, 3, 'giving the kept slug is fine')
      const p = (await writingFor(SITE))!.posts.find((x) => x.slug === 'blabaer-pa-orland')!
      assert.equal(p.title, 'Something else')
      assert.equal(p.markdown, 'Rewritten entirely.\n')
      assert.equal(p.images[0].file, 'writing/blabaer-pa-orland.r3.1.jpg')
      assert.equal(p.images[0].alt, 'Renamed pin')
      const old = (await writingFile(SITE, rev1File.split('/')))!
      assert.equal(sha(old.bytes), rev1Sha, 'rev 1 files stay, unchanged (they are immutable)')
    })

    await step('frozen: the trigger refuses every update but withdrawing once', async () => {
      await refused(sql`UPDATE sites.published_writing SET markdown = 'x' WHERE owner_uid = ${UID}`, 'markdown')
      await refused(sql`UPDATE sites.published_writing SET slug = 'other' WHERE owner_uid = ${UID}`, 'slug')
      await refused(sql`UPDATE sites.published_writing SET source_item_id = ${twin} WHERE owner_uid = ${UID} AND source_item_id = ${post}`, 'moving a rev to another item')
      await refused(sql`UPDATE sites.published_writing_files SET bytes = '\\x00'::bytea`, 'file bytes')
      await refused(sql`UPDATE sites.published_writing_files SET alt = 'x'`, 'file alt')
      const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM sites.published_writing WHERE owner_uid = ${UID} AND rev = 1 AND slug = 'blabaer-pa-orland' AND markdown LIKE '# Blåbær%'`)).rows as { n: number }[]
      assert.equal(n, 1, 'rev 1 is still there, unchanged')
    })

    await step('refusals: NSFW images, GIFs over 8 MB, bad slugs and site keys, taken slugs, empty text, other people', async () => {
      const nsfw = await newPin(UID, await gpsJpeg('#123'), { title: 'Not for work' })
      const item = (await createItem(UID, work, { kind: 'scene', title: 'Risky' })).id
      await saveBody(UID, item, { markdown: 'Words.\n' })
      await attachPin(UID, { workId: work, itemId: item, pinId: nsfw })
      await updatePin(UID, nsfw, { nsfw: true })
      await assert.rejects(publishWriting(UID, SITE, { item }), /NSFW/)
      await updatePin(UID, nsfw, { nsfw: false })
      const big = await newPin(UID, hugeGif(), { name: 'huge.gif' })
      await attachPin(UID, { workId: work, itemId: item, pinId: big })
      await assert.rejects(publishWriting(UID, SITE, { item }), /8 MB/)
      const plain = (await createItem(UID, work, { kind: 'scene', title: 'Plain' })).id
      await saveBody(UID, plain, { markdown: 'Plain words.\n' })
      for (const bad of ['A-B', 'a--b', 'a/b', '../x', 'x'.repeat(61), 'æ']) await assert.rejects(publishWriting(UID, SITE, { item: plain, slug: bad }), /address is lower-case/, bad)
      await assert.rejects(publishWriting(UID, SITE, { item: plain, slug: 'blabaer-pa-orland-2' }), /already another post/)
      for (const bad of ['', 'TST', '../tst', 'tst/x', 'x'.repeat(33), undefined]) await assert.rejects(publishWriting(UID, bad, { item: plain }), /site key/, String(bad))
      await assert.rejects(publishWriting(UID, SITE, { item: plain, summary: 'x'.repeat(301) }), /summary/)
      const empty = (await createItem(UID, work, { kind: 'scene', title: 'Empty' })).id
      await saveBody(UID, empty, { markdown: ' \n\n' })
      await assert.rejects(publishWriting(UID, SITE, { item: empty }), /nothing written/)
      await assert.rejects(publishWriting(OTHER, SITE, { item: post }), /No such item/)
      await assert.rejects(writingOfItem(OTHER, post), /No such item/)
      await assert.rejects(publishWriting(UID, SITE, {}), /Which item/)
      const slugs = (await writingFor(SITE))!.posts.map((p) => p.slug).sort()
      assert.deepEqual(slugs, ['blabaer-pa-orland', 'blabaer-pa-orland-2'], 'nothing refused was published')
      const chosen = await publishWriting(UID, SITE, { item: plain, slug: 'my-own-address' })
      assert.equal(chosen.slug, 'my-own-address', 'a slug of your own at the first publish')
      await unpublishWriting(UID, SITE, 'my-own-address')
    })

    await step('unpublish: gone from the feed and its files, nothing older comes back; publishing again goes on', async () => {
      const r = await unpublishWriting(UID, SITE, 'blabaer-pa-orland')
      assert.equal(r.withdrawn, 3)
      const feed = (await writingFor(SITE))!
      assert.deepEqual(feed.posts.map((p) => p.slug), ['blabaer-pa-orland-2'])
      assert.equal(await writingFile(SITE, rev1File.split('/')), null)
      assert.equal((await unpublishWriting(UID, SITE, 'blabaer-pa-orland')).withdrawn, 0, 'twice is fine')
      await refused(sql`UPDATE sites.published_writing SET withdrawn_at = now() + interval '1 day' WHERE owner_uid = ${UID} AND slug = 'blabaer-pa-orland'`, 'withdrawn_at changes once')
      await refused(sql`UPDATE sites.published_writing SET withdrawn_at = NULL WHERE owner_uid = ${UID} AND slug = 'blabaer-pa-orland'`, 'un-withdrawing')
      const info = await writingOfItem(UID, post)
      assert.deepEqual(info.posts.map((p) => [p.site, p.slug, p.rev, p.live]), [[SITE, 'blabaer-pa-orland', 3, false]])
      const back = await publishWriting(UID, SITE, { item: post })
      assert.deepEqual([back.slug, back.rev, back.live, back.firstPublishedAt], ['blabaer-pa-orland', 4, true, first.firstPublishedAt])
      validateFeed((await writingFor(SITE))!, SITE)
    })

    await step('sites are separate; other owners, bad keys and no owner see nothing', async () => {
      const no = await publishWriting(UID, 'tst-no', { item: post })
      assert.equal(no.slug, 'something-else', "a site's first publish makes the slug from the title as it is now")
      assert.equal(no.rev, 1)
      assert.deepEqual((await writingOfItem(UID, post)).posts.map((p) => p.site), [SITE, 'tst-no'])
      assert.deepEqual((await writingFor(SITE, OTHER))!.posts, [])
      assert.equal(await writingFile(SITE, ['writing', 'blabaer-pa-orland.r4.1.jpg'], OTHER), null)
      assert.ok(await writingFile(SITE, ['writing', 'blabaer-pa-orland.r4.1.jpg']))
      assert.equal(await writingFile('tst-no', ['writing', 'blabaer-pa-orland.r4.1.jpg']), null, 'files belong to their site')
      assert.equal(await writingFor('TST'), null)
      assert.equal(await writingFor('../tst'), null)
      const keep = [process.env.SITES_OWNER, process.env.SKETCH_ART_OWNER]
      process.env.SITES_OWNER = ''
      process.env.SKETCH_ART_OWNER = ''
      assert.equal(await writingFor(SITE), null)
      assert.equal(await writingFile(SITE, ['writing', 'blabaer-pa-orland.r4.1.jpg']), null)
      process.env.SKETCH_ART_OWNER = UID
      assert.equal((await writingFor(SITE))!.posts.length, 2, 'SKETCH_ART_OWNER is the fallback')
      ;[process.env.SITES_OWNER, process.env.SKETCH_ART_OWNER] = keep
      await unpublishWriting(UID, 'tst-no', 'something-else')
    })

    await step('file names: anything but an exact name is nothing', async () => {
      for (const segs of [
        ['writing', 'blabaer-pa-orland.r4.1.JPG'],
        ['writing', 'blabaer-pa-orland.r4.1.png'],
        ['writing', 'blabaer-pa-orland.r4.3.jpg'],
        ['writing', 'blabaer-pa-orland.r0.1.jpg'],
        ['writing', 'blabaer-pa-orland.r04.1.jpg'],
        ['writing', '../blabaer-pa-orland.r4.1.jpg'],
        ['writing/blabaer-pa-orland.r4.1.jpg'],
        ['writing', 'x', 'blabaer-pa-orland.r4.1.jpg'],
        ['writing', 'blabaer-pa-orland.r4.1.jpg/'],
        ['writing\\', 'blabaer-pa-orland.r4.1.jpg'],
        ['gallery', 'blabaer-pa-orland.r4.1.jpg'],
        ['writing', 'blabaer-pa-orland.r4.1.jpg\0'],
      ]) assert.equal(await writingFile(SITE, segs), null, segs.join(' | '))
      assert.equal(await writingFile(SITE, undefined), null)
    })

    // ── Gallery pins ──
    await upsertSlot(UID, { key: `${SITE}/hero`, label: 'Hero', aspect: '4:5' })
    const photo = await newPin(UID, await gpsJpeg('#246'), { title: 'Harbour' })
    const video = await newPin(UID, await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#900' } }).jpeg().toBuffer(), { sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'A video' })
    const link = await newPin(UID, await sharp({ create: { width: 1200, height: 630, channels: 3, background: '#090' } }).jpeg().toBuffer(), { sourceUrl: 'https://www.example.com/post?id=1', title: 'An article' })
    const gif = await newPin(UID, await animatedGif('#ff0'), { name: 'loop.gif', title: 'Loop' })
    let photoEntry: GalleryPinEntry
    let photoFile = ''
    let photoSha = ''

    await step('publish a photo: frozen, stripped, in the manifest with kind photo', async () => {
      const before = (await manifestFor(SITE))!
      assert.deepEqual(before.gallery, [])
      const st = await publishPin(UID, photo, { caption: 'Grimstad' })
      assert.equal(st.published!.rev, 1)
      assert.equal(st.published!.kind, 'photo')
      const m = (await manifestFor(SITE))!
      assert.equal(m.version, 1)
      assert.equal(m.gallery.length, 1)
      photoEntry = m.gallery[0] as GalleryPinEntry
      validatePin(photoEntry)
      assert.equal(photoEntry.kind, 'photo')
      assert.deepEqual([photoEntry.title, photoEntry.caption, photoEntry.alt, photoEntry.rev], ['Harbour', 'Grimstad', 'Harbour', 1])
      if (photoEntry.kind !== 'photo') throw new Error('photo')
      assert.deepEqual([photoEntry.width, photoEntry.height, photoEntry.animated], [2000, 1333, false])
      photoFile = photoEntry.files.image
      const f = (await artFile(photoFile))!
      assert.equal(f.type, 'jpg')
      await assertClean(f.body as Buffer, 'gallery jpeg')
      photoSha = sha(f.body as Buffer)
      assert.ok(!JSON.stringify(m).includes(photo), "the pin's own id is not public")
    })

    await step('editing the pin changes nothing; republish makes rev 2 with the same id, rev 1 files stay', async () => {
      await updatePin(UID, photo, { title: 'Harbour at night', description: 'changed' })
      assert.equal(((await manifestFor(SITE))!.gallery[0] as GalleryPinEntry).title, 'Harbour')
      const st = await pinGallery(UID, photo)
      assert.deepEqual([st.title, st.caption], ['Harbour', 'Grimstad'], 'the form starts from the last published text')
      const r2 = await publishPin(UID, photo, { title: 'Harbour at night' })
      assert.equal(r2.published!.rev, 2)
      assert.equal(r2.published!.publicId, photoEntry.id)
      const e = (await manifestFor(SITE))!.gallery[0] as GalleryPinEntry
      assert.deepEqual([e.id, e.rev, e.title, e.caption], [photoEntry.id, 2, 'Harbour at night', 'Grimstad'])
      assert.equal(sha((await artFile(photoFile))!.body as Buffer), photoSha, 'rev 1 is still served, unchanged')
      await refused(sql`UPDATE sites.published_pins SET title = 'x' WHERE owner_uid = ${UID}`, 'pin title')
      await refused(sql`UPDATE sites.published_pins SET image = NULL, image_ext = NULL WHERE owner_uid = ${UID}`, 'pin image')
    })

    let drawnAt = new Date()
    await step('video, link, a page shown as a photo, and an animated GIF: their kinds and fields', async () => {
      await publishPin(UID, video, {})
      await new Promise((r) => setTimeout(r, 30))
      drawnAt = new Date()
      await new Promise((r) => setTimeout(r, 30))
      await publishPin(UID, link, { caption: 'Worth reading' })
      await publishPin(UID, gif, {})
      const pins = await galleryPinEntries(UID)
      pins.forEach(validatePin)
      const v = pins.find((p) => p.kind === 'video')!
      if (v.kind !== 'video') throw new Error('video')
      assert.deepEqual([v.youtubeId, v.url, v.width, v.height], ['dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 1280, 720])
      assert.match(v.files.image, /\.jpg$/)
      const l = pins.find((p) => p.kind === 'link')!
      if (l.kind !== 'link') throw new Error('link')
      assert.deepEqual([l.url, l.host, l.caption, l.width, l.height], ['https://www.example.com/post?id=1', 'example.com', 'Worth reading', 1200, 630])
      const g = pins.find((p) => p.kind === 'photo' && p.title === 'Loop')!
      if (g.kind !== 'photo') throw new Error('gif')
      assert.ok(g.animated)
      assert.match(g.files.image, /\.gif$/)
      const served = (await artFile(g.files.image))!
      assert.equal(served.type, 'gif')
      assert.equal((await sharp(served.body as Buffer, { animated: true }).metadata()).pages, 3)
      await assert.rejects(publishPin(UID, link, { as: 'video' }), /can be shown as link or photo/)
      const asPhoto = await publishPin(UID, link, { as: 'photo' })
      assert.equal(asPhoto.published!.kind, 'photo')
      const lp = (await galleryPinEntries(UID)).find((p) => p.id === asPhoto.published!.publicId)!
      assert.equal(lp.kind, 'photo')
      assert.ok(!('url' in lp), 'a photo has no url')
      await publishPin(UID, link, { as: 'link' })
    })

    await step('drawings and pins together in the gallery, newest publishedAt first, each with a kind', async () => {
      const d = await createDrawing(UID, 'Boats', { elements: [], appState: {}, files: {} })
      const [pub] = await db
        .insert(sketchPublished)
        .values({ ownerUid: UID, drawingId: d.id, kind: 'gallery', target: 'abcdefghij', rev: 1, scene: {}, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', png: await sharp({ create: { width: 4, height: 3, channels: 3, background: '#fff' } }).png().toBuffer(), ink: 'mono', width: 400, height: 300, publishedAt: drawnAt })
        .returning()
      await db.insert(sketchGallery).values({ id: 'abcdefghij', ownerUid: UID, drawingId: d.id, title: 'Boats', publishedId: pub.id })
      const m = (await manifestFor(SITE))!
      const times = m.gallery.map((g) => g.publishedAt)
      assert.deepEqual(times, [...times].sort().reverse(), 'newest first')
      assert.ok(m.gallery.every((g) => typeof g.kind === 'string'), 'every entry has a kind')
      const at = m.gallery.findIndex((g) => g.kind === 'drawing')
      assert.ok(at > 0 && at < m.gallery.length - 1, 'the drawing sits between pins published before and after it')
      assert.equal(m.gallery[at].id, 'abcdefghij')
      assert.equal(m.gallery[at + 1].kind, 'video')
    })

    await step('refusals: NSFW, non-http links, other owners; a deleted pin leaves the gallery', async () => {
      const bad = await newPin(UID, await gpsJpeg('#333'), { title: 'Private' })
      await updatePin(UID, bad, { nsfw: true })
      const st = await pinGallery(UID, bad)
      assert.match(st.refusal!, /NSFW/)
      await assert.rejects(publishPin(UID, bad, {}), /NSFW pins are never published/)
      for (const [i, src] of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com/a'].entries()) {
        const p = await newPin(UID, await gpsJpeg(`#b0${i}`), { sourceUrl: src })
        assert.match((await pinGallery(UID, p)).refusal!, /http or https|web address/)
        await assert.rejects(publishPin(UID, p, {}), /http or https|web address/, src)
      }
      await assert.rejects(publishPin(OTHER, photo, {}), /Not found/)
      await assert.rejects(pinGallery(OTHER, photo), /Not found/)
      await assert.rejects(unpublishPin(OTHER, photo), /Not found/)
      assert.deepEqual(await galleryPinEntries(OTHER), [])
      assert.equal(await artFile(photoFile, OTHER), null)
      const urls = JSON.stringify(await galleryPinEntries(UID))
      assert.ok(!/javascript:|data:|ftp:/.test(urls))
      const gone = await newPin(UID, await gpsJpeg('#555'), { title: 'Short-lived' })
      const pub = (await publishPin(UID, gone, {})).published!
      await deletePin(UID, gone)
      assert.ok(!(await galleryPinEntries(UID)).some((e) => e.id === pub.publicId))
      assert.equal(await artFile(`gallery/${pub.publicId}.r1.jpg`), null)
    })

    await step('unpublish a pin: out of the manifest, files not served; publishing again is the next rev', async () => {
      const st = await unpublishPin(UID, photo)
      assert.equal(st.published, null)
      assert.ok(!(await manifestFor(SITE))!.gallery.some((g) => g.id === photoEntry.id))
      assert.equal(await artFile(photoFile), null)
      const back = await publishPin(UID, photo, {})
      assert.deepEqual([back.published!.publicId, back.published!.rev], [photoEntry.id, 3])
    })

    // ── Over HTTP ──
    if (BASE) {
      const feedUrl = `${BASE}/api/sites/${SITE}/writing.json`
      const imgName = (await writingFor(SITE))!.posts.find((p) => p.slug === 'blabaer-pa-orland')!.images[0].file

      await step(`HTTP: ${feedUrl}, no sign-in, with its headers; a valid key with nothing is []`, async () => {
        const r = await fetch(feedUrl)
        assert.equal(r.status, 200)
        assert.match(r.headers.get('content-type')!, /^application\/json/)
        assert.match(r.headers.get('cache-control')!, /max-age=60/)
        assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
        const f = (await r.json()) as WritingFeed
        validateFeed(f, SITE)
        const here = (await writingFor(SITE))!
        assert.deepEqual({ ...f, generatedAt: '' }, { ...here, generatedAt: '' })
        const empty = await fetch(`${BASE}/api/sites/tst-empty/writing.json`)
        assert.equal(empty.status, 200)
        assert.deepEqual(((await empty.json()) as WritingFeed).posts, [])
      })

      await step('HTTP: a writing image, immutable, stripped, the same bytes', async () => {
        const r = await fetch(`${BASE}/api/sites/${SITE}/files/${imgName}`)
        assert.equal(r.status, 200)
        assert.equal(r.headers.get('content-type'), 'image/jpeg')
        assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable')
        assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
        const body = Buffer.from(await r.arrayBuffer())
        await assertClean(body, 'served writing jpeg')
        assert.equal(sha(body), sha((await writingFile(SITE, imgName.split('/')))!.bytes))
      })

      const ref = await fetch(`${BASE}/api/sites/nosuchsite!/writing.json`)
      const refBody = await ref.text()
      const refHeaders = [ref.headers.get('content-type'), ref.headers.get('cache-control'), ref.headers.get('x-content-type-options')]
      const same404 = async (p: string) => {
        const r: Response = await fetch(`${BASE}${p}`, { redirect: 'manual' })
        assert.equal(r.status, 404, `${p} → ${r.status}`)
        const text = await r.text()
        assert.equal(text, refBody, p)
        assert.deepEqual([r.headers.get('content-type'), r.headers.get('cache-control'), r.headers.get('x-content-type-options')], refHeaders, p)
      }
      const name = imgName.split('/')[1]
      await step('HTTP: every failure is the same 404, traversal and encoded slashes included', async () => {
        assert.equal(ref.status, 404)
        assert.equal(refHeaders[2], 'nosniff')
        for (const t of ['TST', 'x'.repeat(33), 'tst%2f..', 'tst%00', 'tst.json', 'tst%20', 'tst%2fx']) await same404(`/api/sites/${t}/writing.json`)
        for (const p of [
          `writing/${name.replace('.jpg', '.JPG')}`,
          `writing/${name.replace('.r4.', '.r3.')}`,
          `writing/${name.replace('.r4.', '.r1.')}`,
          `writing/${name.replace('.1.jpg', '.9.jpg')}`,
          `writing%2f${name}`,
          `writing%2F${name}`,
          `writing%5c${name}`,
          `writing/..%2f${name}`,
          `writing/${name}%00`,
          `writing/${name}/x`,
          `writing/x/${name}`,
          `..%2f..%2fpackage.json`,
          `writing/..%2f..%2f..%2fetc%2fpasswd`,
          `writing/%2e%2e%2f${name}`,
          `gallery/${name}`,
          name,
        ]) await same404(`/api/sites/${SITE}/files/${p}`)
        await same404(`/api/sites/tst-no/files/${imgName}`)
        await same404(`/api/sites/TST/files/${imgName}`)
        for (const t of ['../../etc/passwd', '%2e%2e/%2e%2e/package.json', `${SITE}/files/..%2f..%2f..%2fpackage.json`, `${SITE}/files/writing/%2e%2e%2f%2e%2e%2fpackage.json`]) {
          const r = await fetch(`${BASE}/api/sites/${t}`, { redirect: 'manual' })
          assert.notEqual(r.status, 200, t)
          const text = await r.text()
          assert.ok(!text.includes('root:x:') && !text.includes('"dependencies"'), `${t} leaked something`)
        }
        assert.ok([404, 405].includes((await fetch(feedUrl, { method: 'POST' })).status), 'read only')
      })

      await step('HTTP: the manifest has pins with a kind; pin files where drawings are, nothing else', async () => {
        const m = (await (await fetch(`${BASE}/api/sketch/art/${SITE}/manifest.json`)).json()) as { gallery: GalleryPinEntry[] }
        assert.ok(m.gallery.every((g) => typeof g.kind === 'string'))
        const p = m.gallery.find((g) => g.kind === 'photo' && g.files.image?.endsWith('.jpg'))!
        for (const prefix of ['/api/sketch/art/files/']) {
          const r: Response = await fetch(`${BASE}${prefix}${p.files.image}`)
          assert.equal(r.status, 200, prefix)
          assert.equal(r.headers.get('content-type'), 'image/jpeg')
          assert.match(r.headers.get('cache-control')!, /immutable/)
          assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
          await assertClean(Buffer.from(await r.arrayBuffer()), `served ${prefix}`)
        }
        const g = m.gallery.find((x) => x.kind === 'photo' && x.files.image?.endsWith('.gif'))!
        const gr = await fetch(`${BASE}/api/sketch/art/files/${g.files.image}`)
        assert.equal(gr.headers.get('content-type'), 'image/gif')
        const file = p.files.image!.split('/')[1]
        for (const bad of [
          `/api/sketch/art/files/gallery%2f${file}`,
          `/api/sketch/art/files/gallery/${file.replace('.jpg', '.png')}`,
          `/api/sketch/art/files/gallery/${file.replace('p_', 'q_')}`,
          `/api/sketch/art/files/gallery/..%2f${file}`,
          `/api/sketch/art/${SITE}/files/gallery/${file}`,
          `/api/sketch/art/files/gallery/${photoFile.split('/')[1]}`,
        ]) {
          const r: Response = await fetch(`${BASE}${bad}`, { redirect: 'manual' })
          assert.equal(r.status, 404, bad)
        }
      })

      await step('HTTP: every write and every owner view needs a sign-in', async () => {
        for (const [method, p, body] of [
          ['POST', `/api/sites/${SITE}/writing`, JSON.stringify({ item: post })],
          ['DELETE', `/api/sites/${SITE}/writing`, JSON.stringify({ slug: 'blabaer-pa-orland' })],
          ['GET', `/api/scatterbrain/items/${post}/writing`, undefined],
          ['GET', `/api/porcupin/pins/${photo}/gallery`, undefined],
          ['POST', `/api/porcupin/pins/${photo}/gallery`, '{}'],
          ['DELETE', `/api/porcupin/pins/${photo}/gallery`, undefined],
        ] as const) {
          const r: Response = await fetch(`${BASE}${p}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body })
          assert.equal(r.status, 401, `${method} ${p}`)
        }
        assert.ok((await writingFor(SITE))!.posts.some((p) => p.slug === 'blabaer-pa-orland'), 'still there')
      })

      if (process.env.AUTH_SECRET) {
        const { encode } = await import('../../node_modules/next-auth/node_modules/@auth/core/jwt.js' as string)
        const cookie = async (sub: string) =>
          `authjs.session-token=${await encode({ token: { sub, name: 'Writing Tester', email: 'writing-tester@example.invalid' }, secret: process.env.AUTH_SECRET, salt: 'authjs.session-token' })}`
        const me = await cookie(UID)
        const other = await cookie(OTHER)
        const as = (c: string, method: string, p: string, body?: unknown) =>
          fetch(`${BASE}${p}`, { method, headers: { Cookie: c, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })

        await step('HTTP signed in: publish writing → next rev, refusals are 4xx with a message, unpublish', async () => {
          const info = (await (await as(me, 'GET', `/api/scatterbrain/items/${post}/writing`)).json()) as { posts: { site: string; rev: number }[] }
          const rev = info.posts.find((p) => p.site === SITE)!.rev
          const r = await as(me, 'POST', `/api/sites/${SITE}/writing`, { item: post, summary: 'Over HTTP.' })
          assert.equal(r.status, 200)
          assert.deepEqual(((await r.json()) as { rev: number; slug: string }).rev, rev + 1)
          const bad = await as(me, 'POST', `/api/sites/${SITE}/writing`, { item: post, slug: 'Bad Slug' })
          assert.equal(bad.status, 400)
          assert.match(((await bad.json()) as { error: string }).error, /address/)
          const theirs = await as(other, 'POST', `/api/sites/${SITE}/writing`, { item: post })
          assert.equal(theirs.status, 404)
          assert.equal((await as(other, 'GET', `/api/scatterbrain/items/${post}/writing`)).status, 404)
          assert.equal((await as(me, 'DELETE', `/api/sites/${SITE}/writing`, { slug: 'blabaer-pa-orland-2' })).status, 200)
          const f = (await (await fetch(feedUrl)).json()) as WritingFeed
          assert.deepEqual(f.posts.map((p) => p.slug), ['blabaer-pa-orland'])
          assert.equal(f.posts[0].summary, 'Over HTTP.')
        })

        await step('HTTP signed in: pins to the gallery, NSFW refused with its message, others get a 404', async () => {
          const st = await as(me, 'GET', `/api/porcupin/pins/${video}/gallery`)
          assert.equal(st.status, 200)
          const r = await as(me, 'POST', `/api/porcupin/pins/${video}/gallery`, { title: 'Retitled' })
          assert.equal(r.status, 200)
          assert.equal(((await r.json()) as { published: { rev: number } }).published.rev, 2)
          const nsfw = await newPin(UID, await gpsJpeg('#777'), { title: 'Nope' })
          await updatePin(UID, nsfw, { nsfw: true })
          const refusedPin = await as(me, 'POST', `/api/porcupin/pins/${nsfw}/gallery`, {})
          assert.equal(refusedPin.status, 422)
          assert.match(((await refusedPin.json()) as { error: string }).error, /NSFW/)
          assert.equal((await as(other, 'POST', `/api/porcupin/pins/${video}/gallery`, {})).status, 404)
          assert.equal((await as(other, 'DELETE', `/api/porcupin/pins/${video}/gallery`)).status, 404)
          const off = await as(me, 'DELETE', `/api/porcupin/pins/${video}/gallery`)
          assert.equal(((await off.json()) as { published: unknown }).published, null)
          const m = (await (await fetch(`${BASE}/api/sketch/art/${SITE}/manifest.json`)).json()) as { gallery: GalleryPinEntry[] }
          assert.ok(!m.gallery.some((g) => g.kind === 'video'))
        })
      } else console.log("--   signed-in HTTP checks skipped (set AUTH_SECRET to the server's)")
    } else console.log('--   HTTP checks skipped (set CHECK_BASE_URL to run them)')

    console.log(`\n${passed} checks passed.`)
  } finally {
    if (!process.env.CHECK_KEEP) {
      await wipe()
      await dropBucket()
      const [{ n }] = (await db.execute(sql`SELECT (SELECT count(*) FROM sites.published_writing WHERE owner_uid IN (${UID}, ${OTHER})) + (SELECT count(*) FROM sites.published_pins WHERE owner_uid IN (${UID}, ${OTHER}))::int AS n`)).rows as { n: number }[]
      assert.equal(Number(n), 0)
    } else console.log('--   CHECK_KEEP set: the throwaway rows and bucket are left for a browser check')
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
