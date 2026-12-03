/**
 * End-to-end check of Sketch's history and published art (ART-MANIFEST.md),
 * against a throwaway user that is wiped before and after: slots, drawing
 * for a slot, publish, republish, edit-after-publish, mono vs colour ink, the
 * centre-line export, the manifest's shape, withdrawal, history and restore.
 *
 *   cd app && set -a && . ./.env.local && set +a && \
 *     SKETCH_ART_OWNER=sketch-art-check-user-0001 npx tsx scripts/check-sketch-art.ts
 *
 * SKETCH_ART_OWNER must be the throwaway id above (the check refuses anything
 * else). With CHECK_BASE_URL set (a running janki whose SKETCH_ART_OWNER is
 * the same), it also checks the HTTP side: the public endpoints and their
 * headers, path traversal, and that everything else still needs a sign-in.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { db } from '../src/db'
import { sketchDrawings, sketchPublished, sketchRevisions, sketchSlots, sketchGallery } from '../src/db/schema/sketch'
import { createDrawing, getDrawing, restoreRevision, saveDrawing } from '../src/lib/sketch/store'
import { keepRevision, listRevisions, MAX_REVISIONS } from '../src/lib/sketch/history'
import {
  artFile,
  clearSlot,
  drawForSlot,
  listGallery,
  listSlots,
  manifestFor,
  parseFilePath,
  publish,
  upsertSlot,
  withdrawDrawingGallery,
  type Manifest,
  type ManifestDrawing,
} from '../src/lib/sketch/art'
import { aspectOf, cleanArtSvg, lineSvg } from '../src/lib/sketch/svgArt'

const UID = 'sketch-art-check-user-0001'
const SITE = 'tst'
const BASE = process.env.CHECK_BASE_URL?.replace(/\/$/, '')

let passed = 0
async function step(name: string, run: () => Promise<void> | void) {
  await run()
  passed++
  console.log(`ok   ${name}`)
}

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex')

/** An SVG shaped like Excalidraw's export, plus things that must not survive publishing. */
function excalidrawSvg(w: number, h: number, colors: string[], opts: { image?: boolean } = {}) {
  const strokes = colors
    .map(
      (c, i) =>
        `<g stroke-linecap="round" transform="translate(${100 + i * 50} ${120 + i * 40}) rotate(0 20 20)" stroke="none"><path fill="${c}" d="M0 0 L40 40 L42 38 Z"/></g>`,
    )
    .join('')
  return (
    `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" onload="alert(1)">` +
    `<!-- svg-source:excalidraw --><metadata><!-- payload-type:application/vnd.excalidraw+json -->SECRETSCENE</metadata>` +
    `<defs><clipPath id="f1"><rect width="${w}" height="${h}"/></clipPath><style class="style-fonts">@font-face { font-family: Excalifont; src: url(data:font/woff2;base64,AAAA); }</style></defs>` +
    `<script>alert(2)</script>` +
    `<g clip-path="url(#f1)">${strokes}</g>` +
    `<a href="javascript:alert(3)"><text x="10" y="20" fill="${colors[0]}" onclick="alert(4)">hi</text></a>` +
    `<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>` +
    (opts.image ? `<image href="data:image/png;base64,iVBORw0KGgo=" width="10" height="10"/><image href="https://evil.example/x.png"/>` : '') +
    `</svg>`
  )
}

const freedraw = (id: string, x: number, y: number, color = '#1e1e1e') => ({
  id,
  type: 'freedraw',
  x,
  y,
  width: 40,
  height: 40,
  angle: 0,
  strokeColor: color,
  strokeWidth: 1,
  isDeleted: false,
  points: [[0, 0], [10, 12], [25, 30], [40, 40]],
})

/** The manifest's shape, exactly as ART-MANIFEST.md lays it out. */
function validateManifest(m: Manifest, site: string) {
  assert.deepEqual(Object.keys(m).sort(), ['gallery', 'generatedAt', 'site', 'slots', 'version'])
  assert.equal(m.version, 1)
  assert.equal(m.site, site)
  assert.ok(!Number.isNaN(Date.parse(m.generatedAt)) && m.generatedAt.endsWith('Z'))
  const aspect = /^[1-9]\d{0,2}:[1-9]\d{0,2}$/
  const files = (f: unknown, base: string) => {
    const o = f as Record<string, unknown>
    assert.deepEqual(Object.keys(o).sort(), ['line', 'png', 'svg'])
    assert.match(o.svg as string, new RegExp(`^${base}\\.r\\d+\\.svg$`))
    assert.match(o.png as string, new RegExp(`^${base}\\.r\\d+\\.png$`))
    assert.ok(o.line === null || new RegExp(`^${base}\\.r\\d+\\.line\\.svg$`).test(o.line as string))
    for (const p of [o.svg, o.png, o.line]) if (p) assert.ok(parseFilePath(p as string), `the manifest path ${p} is servable`)
  }
  for (const s of m.slots) {
    assert.ok(s.key.startsWith(`${site}/`))
    assert.match(s.aspect, aspect)
    if (s.status === 'empty') assert.deepEqual(Object.keys(s).sort(), ['aspect', 'key', 'label', 'status'])
    else {
      assert.equal(s.status, 'published')
      assert.deepEqual(Object.keys(s).sort(), ['alt', 'aspect', 'files', 'ink', 'key', 'label', 'publishedAt', 'rev', 'status'])
      assert.ok(Number.isInteger(s.rev) && s.rev >= 1)
      assert.ok(['mono', 'color'].includes(s.ink))
      assert.ok(s.alt.length > 0)
      files(s.files, s.key.replace('/', '\\/'))
    }
  }
  for (const g of m.gallery) {
    // Pins share the list (WRITING-AND-PINS.md); check-writing-pins checks those.
    if (g.kind !== 'drawing') continue
    assert.deepEqual(Object.keys(g).sort(), ['alt', 'aspect', 'caption', 'files', 'id', 'ink', 'kind', 'publishedAt', 'rev', 'title'])
    assert.match(g.aspect, aspect)
    files(g.files, `gallery\\/${g.id}`)
  }
}

async function wipe() {
  await db.delete(sketchGallery).where(eq(sketchGallery.ownerUid, UID))
  await db.delete(sketchSlots).where(eq(sketchSlots.ownerUid, UID))
  await db.delete(sketchPublished).where(eq(sketchPublished.ownerUid, UID))
  await db.delete(sketchRevisions).where(eq(sketchRevisions.ownerUid, UID))
  await db.delete(sketchDrawings).where(eq(sketchDrawings.ownerUid, UID))
}

async function main() {
  assert.equal(process.env.SKETCH_ART_OWNER, UID, `run with SKETCH_ART_OWNER=${UID}`)
  await wipe()
  try {
    // ── Pure pieces ──
    await step('aspect of a size', () => {
      assert.equal(aspectOf(960, 1200), '4:5')
      assert.equal(aspectOf(1200, 675), '16:9')
      assert.equal(aspectOf(1200, 800), '3:2')
      assert.equal(aspectOf(500, 500), '1:1')
    })

    await step('publishing cleans the SVG: no script, handlers, links, metadata, outside images', () => {
      const a = cleanArtSvg(excalidrawSvg(400, 300, ['#1e1e1e', '#1E1E1E', '#1e1e1e'], { image: false }))
      for (const bad of ['<script', 'onload', 'onclick', 'javascript:', 'SECRETSCENE', '<metadata', 'foreignObject', '<a ', 'svg-source']) {
        assert.ok(!a.svg.includes(bad), `no ${bad}`)
      }
      assert.ok(a.svg.includes('@font-face'), 'inline fonts kept')
      assert.ok(a.svg.includes('clip-path="url(#f1)"'), 'local references kept')
      const img = cleanArtSvg(excalidrawSvg(400, 300, ['#1e1e1e'], { image: true }))
      assert.ok(img.svg.includes('data:image/png;base64'), 'embedded picture kept')
      assert.ok(!img.svg.includes('evil.example'), 'outside picture dropped')
      assert.throws(() => cleanArtSvg('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>'), /Not an SVG/)
      assert.throws(() => cleanArtSvg('<html/>'), /Not an SVG/)
    })

    await step('mono vs colour ink', () => {
      const mono = cleanArtSvg(excalidrawSvg(400, 300, ['#1e1e1e', '#1E1E1E']))
      assert.equal(mono.ink, 'mono')
      assert.equal(mono.inkColor, '#1e1e1e')
      assert.ok(!/#1e1e1e/i.test(mono.svg), 'the ink colour is gone')
      assert.ok(mono.svg.includes('fill="currentColor"'))
      assert.ok(/#1e1e1e/i.test(mono.colored), 'the PNG source keeps it')
      const color = cleanArtSvg(excalidrawSvg(400, 300, ['#1e1e1e', '#e03131']))
      assert.equal(color.ink, 'color')
      assert.ok(!color.svg.includes('currentColor') && color.svg.includes('#e03131'))
      const pic = cleanArtSvg(excalidrawSvg(400, 300, ['#1e1e1e'], { image: true }))
      assert.equal(pic.ink, 'color', 'a pasted picture makes it colour')
    })

    await step('centre lines from freehand strokes', () => {
      const els = [freedraw('a', 110, 220), freedraw('b', 5000, 5000), { id: 'r', type: 'rectangle', x: 0, y: 0 }, { ...freedraw('c', 120, 230), isDeleted: true }]
      const line = lineSvg(els, { x: 100, y: 200 }, 960, 1200, { x: 100, y: 200, width: 960, height: 1200 })!
      assert.equal((line.match(/<path /g) ?? []).length, 1, 'outside-the-frame and deleted strokes left out')
      assert.ok(line.includes('pathLength="1"') && line.includes('fill="none"') && line.includes('stroke="currentColor"'))
      assert.ok(line.includes('translate(10 20)'), 'in the export\'s coordinates')
      assert.ok(line.includes('viewBox="0 0 960 1200"'))
      assert.equal(lineSvg([{ id: 'r', type: 'rectangle' }], { x: 0, y: 0 }, 10, 10), null, 'no freehand, no line')
    })

    await step('file paths: only exact manifest paths parse', () => {
      assert.deepEqual(parseFilePath('cc/hero.r3.svg'), { kind: 'slot', target: 'cc/hero', rev: 3, file: 'svg' })
      assert.deepEqual(parseFilePath('cc/hero.r3.line.svg'), { kind: 'slot', target: 'cc/hero', rev: 3, file: 'line' })
      assert.deepEqual(parseFilePath('gallery/k3j2abcd12.r1.png'), { kind: 'gallery', target: 'k3j2abcd12', rev: 1, file: 'png' })
      for (const bad of ['../etc/passwd', 'cc/../hero.r1.svg', 'cc/hero.r1.svg/..', '/cc/hero.r1.svg', 'cc//hero.r1.svg', 'cc/hero.r0.svg',
        'cc/hero.r1.svg%00', 'cc/hero.r1.SVG', 'cc/Hero.r1.svg', 'files/x.r1.svg', 'gallery/x.r1.svg', 'cc/hero.r1.line.png', 'cc/hero.svg',
        'cc\\hero.r1.svg', 'cc/hero.r1.svg?x', '%2e%2e/x.r1.svg', 'cc/sub/hero.r1.svg', 'gallery/../../k3j2abcd12.r1.png']) {
        assert.equal(parseFilePath(bad), null, bad)
      }
    })

    // ── Slots and publishing ──
    let heroId = '', emptyId = ''
    await step('slots: add, idempotent, grouped by site', async () => {
      heroId = (await upsertSlot(UID, { key: `${SITE}/hero`, label: 'Me at a desk', aspect: '4:5', sort: 0 })).id
      emptyId = (await upsertSlot(UID, { key: `${SITE}/404`, label: 'Lost page doodle', aspect: '3:2', sort: 1 })).id
      assert.equal((await upsertSlot(UID, { key: `${SITE}/hero`, label: 'Me at a desk', aspect: '4:5' })).id, heroId)
      await assert.rejects(upsertSlot(UID, { key: 'gallery/x', label: 'x', aspect: '1:1' }), /slot key/)
      await assert.rejects(upsertSlot(UID, { key: `${SITE}/x`, label: 'x', aspect: '4/5' }), /aspect/)
      assert.deepEqual((await listSlots(UID, SITE)).map((s) => s.key), [`${SITE}/hero`, `${SITE}/404`])
    })

    let drawingId = '', frameId = ''
    await step('"Draw this" makes a drawing with a frame at the slot\'s aspect, named after it', async () => {
      drawingId = (await drawForSlot(UID, heroId)).drawingId
      assert.equal((await drawForSlot(UID, heroId)).drawingId, drawingId, 'the same drawing the second time')
      const d = await getDrawing(UID, drawingId)
      assert.equal(d.title, 'Me at a desk')
      const els = (d.scene as { elements: { id: string; type: string; width: number; height: number; name: string }[] }).elements
      assert.equal(els.length, 1)
      assert.equal(els[0].type, 'frame')
      assert.equal(els[0].name, `${SITE}/hero`)
      assert.equal(els[0].width / els[0].height, 4 / 5)
      frameId = els[0].id
    })

    const scene1 = () => ({ elements: [{ id: frameId, type: 'frame', x: 0, y: 0, width: 960, height: 1200, name: `${SITE}/hero` }, freedraw('s1', 100, 120), freedraw('s2', 150, 160)], appState: {}, files: {} })
    let v = 0
    let rev1: { svg: string; png: string; line: string | null } | null = null
    let rev1Hashes: string[] = []
    await step('publish to a slot: rev 1, mono, PNG at 2x, line', async () => {
      const saved = await saveDrawing(UID, drawingId, { baseVersion: 1, scene: scene1(), svg: excalidrawSvg(960, 1200, ['#1e1e1e', '#1e1e1e']) })
      v = saved.version
      await assert.rejects(publish(UID, drawingId, { version: v - 1, svg: excalidrawSvg(960, 1200, ['#1e1e1e']), origin: { x: 0, y: 0 }, frameId }, { slotId: heroId }), /save it/)
      const r = await publish(UID, drawingId, { version: v, svg: excalidrawSvg(960, 1200, ['#1e1e1e', '#1e1e1e']), origin: { x: -999, y: -999 }, frameId, alt: 'A sketch at a desk' }, { slotId: heroId })
      assert.equal(r.rev, 1)
      assert.equal(r.ink, 'mono')
      assert.equal(r.warning, undefined)
      assert.deepEqual(r.files, { svg: `${SITE}/hero.r1.svg`, png: `${SITE}/hero.r1.png`, line: `${SITE}/hero.r1.line.svg` })
      rev1 = r.files
      const svg = (await artFile(r.files.svg))!
      assert.equal(svg.type, 'svg')
      assert.ok(String(svg.body).includes('currentColor'))
      const png = (await artFile(r.files.png))!
      const meta = await sharp(png.body as Buffer).metadata()
      assert.equal(meta.format, 'png')
      assert.deepEqual([meta.width, meta.height], [1920, 2400])
      const line = String((await artFile(r.files.line!))!.body)
      assert.equal((line.match(/pathLength="1"/g) ?? []).length, 2)
      assert.ok(line.includes('translate(100 120)'), 'the frame is the origin, whatever the client said')
      rev1Hashes = await Promise.all([r.files.svg, r.files.png, r.files.line!].map(async (p) => sha((await artFile(p))!.body)))
    })

    await step('editing after publishing changes nothing published', async () => {
      const s = scene1()
      s.elements.push(freedraw('s3', 300, 300, '#e03131'))
      v = (await saveDrawing(UID, drawingId, { baseVersion: v, scene: s, svg: excalidrawSvg(960, 1200, ['#1e1e1e', '#e03131']) })).version
      const now = await Promise.all([rev1!.svg, rev1!.png, rev1!.line!].map(async (p) => sha((await artFile(p))!.body)))
      assert.deepEqual(now, rev1Hashes)
      const m = (await manifestFor(SITE))!
      const hero = m.slots.find((x) => x.key === `${SITE}/hero`)!
      assert.equal(hero.status === 'published' && hero.rev, 1)
    })

    await step('republish: rev 2 with new paths and colour ink; rev 1 still served', async () => {
      const r = await publish(UID, drawingId, { version: v, svg: excalidrawSvg(960, 1200, ['#1e1e1e', '#e03131']), origin: { x: 0, y: 0 }, frameId }, { slotId: heroId })
      assert.equal(r.rev, 2)
      assert.equal(r.ink, 'color')
      assert.equal(r.files.svg, `${SITE}/hero.r2.svg`)
      assert.ok(await artFile(rev1!.svg), 'old revisions stay (they are immutable)')
      const m = (await manifestFor(SITE))!
      validateManifest(m, SITE)
      const hero = m.slots.find((x) => x.key === `${SITE}/hero`)!
      assert.ok(hero.status === 'published' && hero.rev === 2 && hero.ink === 'color' && hero.alt === 'A sketch at a desk')
      assert.deepEqual(m.slots.find((x) => x.key === `${SITE}/404`), { key: `${SITE}/404`, label: 'Lost page doodle', aspect: '3:2', status: 'empty' })
    })

    await step('a published slot keeps its art when the drawing is deleted', async () => {
      const other = await createDrawing(UID, 'Throwaway')
      const sv = (await saveDrawing(UID, other.id, { baseVersion: 1, scene: { elements: [freedraw('x', 0, 0)], appState: {}, files: {} }, svg: excalidrawSvg(300, 300, ['#1e1e1e']) })).version
      const r = await publish(UID, other.id, { version: sv, svg: excalidrawSvg(300, 300, ['#1e1e1e']), origin: { x: -16, y: -16 } }, { slotId: emptyId })
      assert.ok(r.warning?.includes('not the slot'), 'warns when the shape is not the slot\'s')
      const { deleteDrawing } = await import('../src/lib/sketch/store')
      await deleteDrawing(UID, other.id)
      const s = (await listSlots(UID, SITE)).find((x) => x.id === emptyId)!
      assert.equal(s.drawingId, null)
      assert.equal(s.published?.rev, 1)
      assert.ok(await artFile(r.files.svg))
    })

    let galleryPath = ''
    await step('public drawing: gallery entry, colour, no line without freehand', async () => {
      const g = await createDrawing(UID, 'Harbour')
      const gv = (await saveDrawing(UID, g.id, { baseVersion: 1, scene: { elements: [{ id: 'r', type: 'rectangle', x: 0, y: 0 }], appState: {}, files: {} }, svg: excalidrawSvg(400, 300, ['#1971c2', '#e03131']) })).version
      const r = await publish(UID, g.id, { version: gv, svg: excalidrawSvg(400, 300, ['#1971c2', '#e03131']), origin: { x: -16, y: -16 } }, { gallery: { title: 'Harbour, Tuesday', caption: 'Ten minutes on the bus.', alt: 'Boats' } })
      assert.equal(r.ink, 'color')
      assert.equal(r.files.line, null)
      assert.match(r.files.svg, /^gallery\/[0-9a-z]{10}\.r1\.svg$/)
      galleryPath = r.files.svg
      const m = (await manifestFor(SITE))!
      validateManifest(m, SITE)
      assert.equal(m.gallery.length, 1)
      assert.equal(m.gallery[0].title, 'Harbour, Tuesday')
      assert.equal((m.gallery[0] as ManifestDrawing).aspect, '4:3')
      assert.ok(!JSON.stringify(m).includes(g.id), 'the drawing\'s own id is not public')
      assert.equal((await listGallery(UID)).length, 1)
      const r2 = await publish(UID, g.id, { version: gv, svg: excalidrawSvg(400, 300, ['#1971c2']), origin: { x: -16, y: -16 } }, { gallery: {} })
      assert.equal(r2.rev, 2)
      assert.equal(r2.ink, 'mono')
      assert.equal((await manifestFor(SITE))!.gallery[0].caption, 'Ten minutes on the bus.', 'republishing keeps the text')

      await withdrawDrawingGallery(UID, g.id)
      assert.equal(await artFile(galleryPath), null, 'private again: not served')
      assert.equal((await manifestFor(SITE))!.gallery.length, 0)
    })

    await step('clearing a slot empties it and withdraws its files', async () => {
      await clearSlot(UID, heroId)
      assert.equal(await artFile(rev1!.svg), null)
      assert.equal(await artFile(`${SITE}/hero.r2.svg`), null)
      const hero = (await manifestFor(SITE))!.slots.find((x) => x.key === `${SITE}/hero`)!
      assert.equal(hero.status, 'empty')
      validateManifest((await manifestFor(SITE))!, SITE)
    })

    await step('nothing for other owners, unknown sites, or with no art owner', async () => {
      const r = await publish(UID, drawingId, { version: v, svg: excalidrawSvg(960, 1200, ['#1e1e1e']), origin: { x: 0, y: 0 }, frameId }, { slotId: heroId })
      assert.ok(await artFile(r.files.svg))
      assert.equal(await artFile(r.files.svg, 'someone-else'), null)
      assert.equal(await manifestFor('nosuchsite'), null)
      assert.equal(await manifestFor('../tst'), null)
      process.env.SKETCH_ART_OWNER = ''
      assert.equal(await manifestFor(SITE), null)
      assert.equal(await artFile(r.files.svg), null)
      process.env.SKETCH_ART_OWNER = UID
    })

    // ── History ──
    await step('history: kept every five minutes or on a big change; restore is undoable', async () => {
      const d = await createDrawing(UID, 'History')
      const many = (n: number) => ({ elements: Array.from({ length: n }, (_, i) => freedraw(`h${i}`, i, i)), appState: {}, files: {} })
      let hv = (await saveDrawing(UID, d.id, { baseVersion: 1, scene: many(20), svg: excalidrawSvg(100, 100, ['#1e1e1e']) })).version
      assert.equal((await listRevisions(UID, d.id)).length, 0, 'an empty canvas is not worth keeping')
      hv = (await saveDrawing(UID, d.id, { baseVersion: hv, scene: many(21) })).version
      assert.equal((await listRevisions(UID, d.id)).length, 1, 'the first real state is kept')
      hv = (await saveDrawing(UID, d.id, { baseVersion: hv, scene: many(22) })).version
      assert.equal((await listRevisions(UID, d.id)).length, 1, 'a small change within five minutes is not')
      hv = (await saveDrawing(UID, d.id, { baseVersion: hv, scene: many(0), svg: null })).version
      const revs = await listRevisions(UID, d.id)
      assert.equal(revs.length, 2, 'wiping the canvas keeps what was there')
      assert.equal(revs[0].elementCount, 22)

      const restored = await restoreRevision(UID, d.id, revs[0].id, hv)
      assert.equal(restored.version, hv + 1)
      assert.equal(((await getDrawing(UID, d.id)).scene as { elements: unknown[] }).elements.length, 22)
      assert.ok(restored.hasSvg, 'the picture comes back too')
      const after = await listRevisions(UID, d.id)
      assert.equal(after.length, 3, 'the restore kept the state it replaced')
      assert.equal(after[0].elementCount, 0)
      await assert.rejects(restoreRevision(UID, d.id, revs[0].id, hv), /saved from somewhere else/, 'a stale restore is a 409')
      await assert.rejects(restoreRevision('someone-else', d.id, revs[0].id, hv + 1), /gone|Not found/)

      const [row] = await db.select().from(sketchDrawings).where(eq(sketchDrawings.id, d.id))
      const t0 = Date.now() + 60_000
      for (let i = 0; i < MAX_REVISIONS + 5; i++) await keepRevision({ ...row, version: 1000 + i }, undefined, true, new Date(t0 + i * 1000))
      assert.equal((await listRevisions(UID, d.id)).length, MAX_REVISIONS, 'capped')
    })

    // ── Over HTTP ──
    if (BASE) {
      const pub = await publish(UID, drawingId, { version: v, svg: excalidrawSvg(960, 1200, ['#1e1e1e']), origin: { x: 0, y: 0 }, frameId }, { slotId: heroId })
      await step(`HTTP: manifest and files at ${BASE}, no sign-in, with their headers`, async () => {
        const m = await fetch(`${BASE}/api/sketch/art/${SITE}/manifest.json`)
        assert.equal(m.status, 200)
        assert.match(m.headers.get('cache-control')!, /max-age=60/)
        assert.equal(m.headers.get('x-content-type-options'), 'nosniff')
        const manifest = (await m.json()) as Manifest
        validateManifest(manifest, SITE)
        const hero = manifest.slots.find((x) => x.key === `${SITE}/hero`)!
        assert.ok(hero.status === 'published' && hero.rev === pub.rev)
        for (const p of [hero.files.svg, hero.files.png, hero.files.line!]) {
          const f: Response = await fetch(`${BASE}/api/sketch/art/files/${p}`)
          assert.equal(f.status, 200, p)
          assert.equal(f.headers.get('cache-control'), 'public, max-age=31536000, immutable')
          assert.equal(f.headers.get('x-content-type-options'), 'nosniff')
          if (p.endsWith('.svg')) {
            assert.match(f.headers.get('content-type')!, /^image\/svg\+xml/)
            assert.match(f.headers.get('content-security-policy')!, /default-src 'none'/)
          } else assert.equal(f.headers.get('content-type'), 'image/png')
          const body = Buffer.from(await f.arrayBuffer())
          assert.equal(sha(body), sha((await artFile(p))!.body))
        }
      })
      await step('HTTP: traversal and guessing get the same 404', async () => {
        const tries = [
          '../../../etc/passwd', '..%2f..%2f..%2fetc%2fpasswd', '%2e%2e/%2e%2e/etc/passwd', `${SITE}/hero.r1.svg/../../../../package.json`,
          `${SITE}%2fhero.r${pub.rev}.svg`, `${SITE}/hero.r${pub.rev}.svg%00.png`, `${SITE}/hero.r999.svg`, `${SITE}/hero.r1.svg`,
          'gallery/0000000000.r1.svg', `${SITE}/hero.r${pub.rev}.json`, '....//....//etc/passwd', '%252e%252e/etc/passwd', `${SITE}%5chero.r${pub.rev}.svg`, `${SITE}%5Chero.r${pub.rev}.svg`,
        ]
        for (const t of tries) {
          const r = await fetch(`${BASE}/api/sketch/art/files/${t}`, { redirect: 'manual' })
          assert.ok(r.status === 404 || r.status === 400 || r.status === 308, `${t} → ${r.status}`)
          const text = await r.text()
          assert.ok(!text.includes('root:x:') && !text.includes('"dependencies"') && !text.includes('pathLength') && !text.includes('class="style-fonts'), `${t} leaked something`)
        }
        assert.equal((await fetch(`${BASE}/api/sketch/art/nosuchsite/manifest.json`)).status, 404)
        assert.equal((await fetch(`${BASE}/api/sketch/art/gallery/manifest.json`)).status, 404)
      })
      await step('HTTP: everything else in Sketch still needs a sign-in', async () => {
        for (const p of [
          '/api/sketch/drawings', `/api/sketch/drawings/${drawingId}`, `/api/sketch/drawings/${drawingId}/svg`, `/api/sketch/drawings/${drawingId}/revisions`,
          `/api/sketch/drawings/${drawingId}/publish`, '/api/sketch/slots', '/api/sketch/gallery', `/api/sketch/mine/${pub.files.svg}`,
        ]) {
          const r: Response = await fetch(`${BASE}${p}`)
          assert.equal(r.status, 401, p)
        }
        for (const [method, p] of [['POST', `/api/sketch/drawings/${drawingId}/publish`], ['POST', `/api/sketch/slots/${heroId}/draw`], ['POST', `/api/sketch/slots/${heroId}/clear`], ['DELETE', `/api/sketch/drawings/${drawingId}/public`], ['PATCH', `/api/sketch/drawings/${drawingId}`]]) {
          const r: Response = await fetch(`${BASE}${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: '{}' })
          assert.equal(r.status, 401, `${method} ${p}`)
        }
        for (const p of ['/sketch', '/sketch/slots', '/sketch/gallery', `/sketch/${drawingId}`]) {
          const r = await fetch(`${BASE}${p}`, { redirect: 'manual' })
          assert.ok(r.status >= 300 && r.status < 400 && /\/login/.test(r.headers.get('location') ?? ''), `${p} → ${r.status}`)
        }
      })
    } else console.log('--   HTTP checks skipped (set CHECK_BASE_URL to run them)')

    console.log(`\n${passed} checks passed.`)
  } finally {
    await wipe()
    const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM sketch.published WHERE owner_uid = ${UID}`)).rows as { n: number }[]
    assert.equal(n, 0)
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
