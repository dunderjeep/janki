/**
 * Check of the front page as blocks (lib/sites/web/blocks.ts, lib/sites/layout.ts):
 * the layout's checks; that no layout, and the default layout, render the
 * page exactly as before; reordering; side pictures left and right; image,
 * drawing and collection blocks; the draft's stale saves refused; publishing
 * freezing pictures into the bucket (upright, no metadata, PNG kept, GIF byte
 * for byte, NSFW never) so that deleting the source pin or board changes
 * nothing; the public file route's traversal and 404 uniformity; and, over
 * HTTP, the visitor's page (no owner markup, no draft) at /site/cc and on the
 * site domain, the owner's draft preview and the editor.
 *
 *   cd app && DATABASE_URL=postgresql://…/a_throwaway_test_db \
 *     SITES_OWNER=site-blocks-check-user-0001 SKETCH_ART_OWNER=site-blocks-check-user-0001 \
 *     MINIO_BUCKET=blocktest-… PORCUPIN_BUCKET=blocktest-… \
 *     npx tsx scripts/check-site-blocks.ts
 *
 * Both owners must be the throwaway id above, the database's name must have
 * "test" in it and both buckets' names must start with "blocktest-" (the
 * check refuses anything else; it makes the buckets and empties and removes
 * them afterwards). With CHECK_BASE_URL set (a janki on the same database,
 * owners and buckets, with SITE_HOSTS naming cliffordcoulter.com) it checks
 * over HTTP too, and with that server's AUTH_SECRET, the owner's side.
 */
import assert from 'node:assert/strict'
import { CreateBucketCommand, DeleteBucketCommand, DeleteObjectsCommand, HeadBucketCommand, HeadObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3'
import { and, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { db } from '../src/db'
import { porcupinBoards, porcupinPinBoards, porcupinPins } from '../src/db/schema/porcupin'
import { sitesLayoutDrafts, sitesPublishedLayouts } from '../src/db/schema/sites'
import { sketchDrawings, sketchGallery, sketchPublished, sketchRevisions, sketchSlots } from '../src/db/schema/sketch'
import { isOpen } from '../src/lib/lockdown'
import { putImage } from '../src/lib/porcupin/images'
import { createBoard, createPin, deleteBoard, deletePin, updatePin } from '../src/lib/porcupin/store'
import { draftShown, layoutSources, layoutState, pageFile, publishedLayout, publishLayout, saveLayout, unpublishLayout } from '../src/lib/sites/layout'
import { DEFAULT_LAYOUT, DEFAULT_SHOWN, filesOf, LayoutError, mapFiles, parseLayout, sameLayout, type Block, type ShownBlock } from '../src/lib/sites/web/blocks'
import { previewOf } from '../src/lib/sites/linkPreview'
import { pageCopy } from '../src/lib/sites/web/content'
import { Home, type HomeData } from '../src/lib/sites/web/Home'
import { siteRewrite } from '../src/lib/sites/web/hosts'
import { render } from '../src/lib/sites/web/html/jsx-runtime'
import { pageFileUrl, WEB_SITES, type Where } from '../src/lib/sites/web/where'
import { publish } from '../src/lib/sketch/art'
import { createDrawing, getDrawing, saveDrawing } from '../src/lib/sketch/store'
import { MEDIA_BUCKET, s3 } from '../src/lib/storage'

const UID = 'site-blocks-check-user-0001'
const OTHER = 'site-blocks-check-user-0002'
const BASE = process.env.CHECK_BASE_URL?.replace(/\/$/, '')
const PIN_BUCKET = process.env.PORCUPIN_BUCKET ?? ''

let passed = 0
async function step(name: string, run: () => Promise<void> | void) {
  await run()
  passed++
  console.log(`ok   ${name}`)
}

const W: Where = { site: WEB_SITES.cc, base: '/site/cc', onDomain: false }
const D: Where = { site: WEB_SITES.cc, base: '', onDomain: true }
const slot = (key: string) => ({ key, label: key, aspect: '1:1', published: false })
const page = (d: Partial<HomeData> = {}) => render(Home({ d: { w: W, lang: 'en', copy: pageCopy('en', {}), slot, gallery: [], posts: [], year: 2026, ...d } }))
const POSTS = [{ slug: 'p', title: 'P', summary: '', rev: 1, firstPublishedAt: '2026-11-20T09:00:00.000Z', publishedAt: '2026-11-20T09:00:00.000Z', markdown: '', words: 1, images: [] }]

/** Where each section's mark is on the page, in order. */
const order = (html: string, marks: string[]) => marks.map((m) => html.indexOf(m))
const increasing = (xs: number[]) => xs.every((x, i) => x >= 0 && (i === 0 || x > xs[i - 1]))
const MARKS = ['class="hero"', 'class="about"', 'class="skills"', 'id="projects"', 'id="writing"', 'id="sketches"', 'id="freelance"', 'id="contact"']

// ── Pure ────────────────────────────────────────────────────────────────────

async function pureTests() {
  const photo = { kind: 'photo' as const, src: '/x/a.jpg', width: 800, height: 600, animated: false, alt: 'A corridor' }
  const drawing = { kind: 'drawing' as const, svg: '/x/d.svg', line: '/x/l.svg', ink: 'mono' as const, aspect: '4:5', alt: 'A desk doodle' }
  await step('layouts: the default parses; duplicates, a side on Hero, unknown types and bad refs are refused; words are tidied', () => {
    assert.deepEqual(parseLayout([...DEFAULT_LAYOUT]), DEFAULT_LAYOUT)
    assert.throws(() => parseLayout([...DEFAULT_LAYOUT, { id: 'x', type: 'section', section: 'about' }]), /twice/)
    assert.throws(() => parseLayout([{ id: 'a', type: 'section', section: 'about' }, { id: 'a', type: 'section', section: 'hero' }]), /Two blocks/)
    assert.throws(() => parseLayout([{ id: 'hero', type: 'section', section: 'hero', side: { at: 'left', media: { kind: 'pin', pinId: 'x' } } }]), /own drawing/)
    assert.throws(() => parseLayout([{ id: 'x', type: 'video' }]), /no block type/)
    assert.throws(() => parseLayout([{ id: 'X Y', type: 'section', section: 'about' }]), /block id/)
    assert.throws(() => parseLayout([{ id: 'd', type: 'drawing', drawing: { from: 'slot', key: '../etc' } }]), LayoutError)
    assert.throws(() => parseLayout([{ id: 'i', type: 'image', pinId: 'a/b' }]), /Which pin/)
    assert.throws(() => parseLayout({}), /list/)
    assert.throws(() => parseLayout(Array.from({ length: 101 }, (_, i) => ({ id: `c${i}`, type: 'collection', boardId: 'b' }))), /at most/)
    const [img] = parseLayout([{ id: 'i', type: 'image', pinId: 'p1', caption: '  two   words ', captionNo: '', alt: 'A', width: 'huge', junk: 1 }])
    assert.deepEqual(img, { id: 'i', type: 'image', pinId: 'p1', caption: 'two words', alt: 'A', width: 'normal' })
    assert.ok(sameLayout([{ id: 'a', type: 'section', section: 'about' }], [JSON.parse('{"section":"about","type":"section","id":"a"}')]))
  })

  await step('rows of columns: sections and blocks go in a column, a row never in a row; ids and sections are unique across them; spans 1 to 3', () => {
    const row = (columns: unknown[], extra: object = {}) => ({ id: 'r', type: 'columns', columns, ...extra })
    const [r] = parseLayout([row([{ id: 'c1', span: 2, items: [{ id: 'about', type: 'section', section: 'about' }] }, { id: 'c2', span: 9, items: [{ id: 't', type: 'text', heading: ' A  head ', body: 'Line one  \r\nline two\n\n\n\nPara two\n' }] }])])
    assert.deepEqual(r, {
      id: 'r',
      type: 'columns',
      align: 'top',
      columns: [
        { id: 'c1', span: 2, items: [{ id: 'about', type: 'section', section: 'about' }] },
        { id: 'c2', span: 1, items: [{ id: 't', type: 'text', heading: 'A head', body: 'Line one\nline two\n\nPara two' }] },
      ],
    })
    assert.throws(() => parseLayout([row([{ id: 'c1', items: [row([{ id: 'c9' }], { id: 'r2' })] }])]), /another row/)
    assert.throws(() => parseLayout([row([])]), /at least one/)
    assert.throws(() => parseLayout([row(Array.from({ length: 5 }, (_, i) => ({ id: `c${i}` })))]), /at most 4/)
    assert.throws(() => parseLayout([{ id: 'about', type: 'section', section: 'about' }, row([{ id: 'c1', items: [{ id: 'about-2', type: 'section', section: 'about' }] }])]), /twice/)
    assert.throws(() => parseLayout([{ id: 'x', type: 'text' }, row([{ id: 'c1', items: [{ id: 'x', type: 'text' }] }])]), /Two blocks/)
    assert.throws(() => parseLayout([row([{ id: 'r' }])]), /Two blocks/)
    assert.throws(() => parseLayout([row([{ id: 'c1', items: Array.from({ length: 100 }, (_, i) => ({ id: `t${i}`, type: 'text' })) }])]), /columns included/)
    assert.throws(() => parseLayout([{ id: 't', type: 'text', body: 'x'.repeat(8001) }]), /longer/)
  })

  await step('cards: links only to http(s), mailto or a site post; a project card with a link, or coming soon; a plain one as What I do', () => {
    const card = (extra: object) => parseLayout([{ id: 'k', type: 'card', title: 'T', ...extra }])[0]
    assert.deepEqual(card({}), { id: 'k', type: 'card', style: 'project', alt: '', title: 'T', body: '', meta: '', soon: true })
    assert.throws(() => card({ link: { href: 'javascript:alert(1)' } }), /A link goes to/)
    assert.throws(() => card({ link: { href: '/admin' } }), /A link goes to/)
    assert.deepEqual((card({ link: { href: '/no/writing/x-1', text: '' } }) as { link: unknown }).link, { href: '/no/writing/x-1', text: 'Read more' })
    assert.equal((card({ link: { href: '' } }) as { link?: unknown }).link, undefined)
    assert.throws(() => card({ media: { kind: 'pin', pinId: '../x' } }), /Which pin/)
    const shown: ShownBlock[] = [
      { id: 'a', type: 'card', style: 'project', media: photo, title: 'Joblowski', body: 'Job **search**.', meta: 'Next.js', link: { href: '/writing/joblowski', text: 'Read', textNo: 'Les' }, soon: true },
      { id: 'b', type: 'card', style: 'project', title: 'NutriLabel', body: '', meta: '', soon: true },
      { id: 'c', type: 'card', style: 'project', title: 'Quiet', body: '', meta: '', soon: false },
      { id: 'p', type: 'card', style: 'plain', title: 'Data platforms', titleNo: 'Dataplattformer', body: 'Postgres.', meta: '', soon: true },
    ]
    const en = page({ blocks: shown })
    assert.match(en, /<section class="blk blk-card"><article class="card"><img class="pin-img" src="\/x\/a\.jpg"[^>]*><div class="card-body"><h3>Joblowski<\/h3><div class="card-words"><p>Job <strong>search<\/strong>\.<\/p><\/div><p class="stack">Next\.js<\/p><a class="card-link" href="\/site\/cc\/writing\/joblowski">Read →<\/a>/)
    assert.match(en, /<h3>NutriLabel<\/h3><span class="hand soon">/)
    assert.match(en, /<h3>Quiet<\/h3><\/div><\/article>/)
    assert.match(en, /<section class="blk blk-card skill"><h3>Data platforms<\/h3><div class="card-words"><p>Postgres\.<\/p><\/div><\/section>/)
    const no = render(Home({ d: { w: D, lang: 'no', copy: pageCopy('no', {}), slot, gallery: [], posts: [], year: 2026, blocks: shown } }))
    assert.match(no, /<a class="card-link" href="\/writing\/joblowski">Les →<\/a>/)
    assert.match(no, /<h3>Dataplattformer<\/h3>/)
  })

  await step('links: icons, words (the icon’s name if none), addresses checked, empty ones left out; only Hero and Contact take links', () => {
    const [l] = parseLayout([
      { id: 'l', type: 'links', style: 'icons', items: [{ icon: 'linkedin', href: 'https://www.linkedin.com/in/x', label: '' }, { icon: 'nope', href: 'https://itch.io', label: 'itch' }, { href: '', label: 'later' }, { icon: 'mail', href: 'mailto:a@b.c', label: 'Mail', solid: true }] },
    ])
    assert.deepEqual(l, {
      id: 'l',
      type: 'links',
      style: 'icons',
      items: [
        { icon: 'linkedin', href: 'https://www.linkedin.com/in/x', label: 'LinkedIn' },
        { href: 'https://itch.io', label: 'itch' },
        { icon: 'mail', href: 'mailto:a@b.c', label: 'Mail', solid: true },
      ],
    })
    assert.throws(() => parseLayout([{ id: 'l', type: 'links', items: [{ href: 'javascript:alert(1)', label: 'x' }] }]), /A link goes to/)
    assert.throws(() => parseLayout([{ id: 'l', type: 'links', items: [{ href: 'https://x.org' }] }]), /words or an icon/)
    assert.throws(() => parseLayout([{ id: 'l', type: 'links', items: Array.from({ length: 13 }, () => ({ href: 'https://x.org', label: 'x' })) }]), /at most 12/)
    assert.throws(() => parseLayout([{ id: 'about', type: 'section', section: 'about', links: { items: [] } }]), /no links of its own/)
    const [hero] = parseLayout([{ id: 'hero', type: 'section', section: 'hero', links: { style: 'buttons', items: [{ icon: 'github', href: 'https://github.com/x' }] } }])
    assert.deepEqual(hero, { id: 'hero', type: 'section', section: 'hero', links: { style: 'buttons', items: [{ icon: 'github', href: 'https://github.com/x', label: 'GitHub' }] } })
  })

  await step('Hero and Contact with links of your own: icons only for the hero (no CV), buttons for contact; the built-in ones without', () => {
    const icons = { style: 'icons' as const, items: [{ icon: 'mail' as const, href: 'mailto:hello@example.org', label: 'Email me', labelNo: 'Send e-post' }, { icon: 'bluesky' as const, href: 'https://bsky.app/profile/x', label: 'Bluesky' }] }
    const buttons = { style: 'buttons' as const, items: [{ icon: 'itchio' as const, href: 'https://x.itch.io', label: 'Games', solid: true }, { href: '/writing/post-1', label: 'A post' }] }
    const blocks: ShownBlock[] = [
      { id: 'hero', type: 'section', section: 'hero', links: icons },
      { id: 'contact', type: 'section', section: 'contact', links: buttons },
      { id: 'l', type: 'links', ...icons },
    ]
    const en = page({ blocks })
    assert.match(en, /<p class="links links-icons hero-links"><a class="icon-link" href="mailto:hello@example\.org" aria-label="Email me" title="Email me"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 4H4/)
    assert.match(en, /<a class="icon-link" href="https:\/\/bsky\.app\/profile\/x" aria-label="Bluesky" title="Bluesky" rel="me noopener">/)
    assert.match(en, /<p class="links links-buttons contact-links"><a class="btn has-icon" href="https:\/\/x\.itch\.io" rel="me noopener"><svg class="icon"[^>]*><path d="[^"]+"><\/path><\/svg>Games<\/a><a class="btn ghost" href="\/site\/cc\/writing\/post-1">A post<\/a><\/p>/)
    assert.match(en, /<section class="blk blk-links"><p class="links links-icons">/)
    const hero = en.slice(en.indexOf('class="hero"'), en.indexOf('</section>', en.indexOf('class="hero"')))
    assert.doesNotMatch(hero, /CV|cv|hello@cliffordcoulter|class="btn/)
    assert.doesNotMatch(en.slice(en.indexOf('class="contact"')), /contact-email/)
    const no = render(Home({ d: { w: D, lang: 'no', copy: pageCopy('no', {}), slot, gallery: [], posts: [], year: 2026, blocks } }))
    assert.match(no, /aria-label="Send e-post"/)
    assert.match(no, /href="\/writing\/post-1"/)
    const plain = page({})
    assert.match(plain, /<p class="hero-links"><a class="btn" href="mailto:hello@cliffordcoulter\.com">/)
  })

  await step('looks: a section’s own heading and note (the Norwegian page its own or the built-in), a style band; plain and empty words left out', () => {
    const parsed = parseLayout([
      { id: 'about', type: 'section', section: 'about', heading: '  Who   I am ', note: '', style: 'soft' },
      { id: 'projects', type: 'section', section: 'projects', style: 'plain', headingNo: 'Ting' },
      { id: 'r', type: 'columns', heading: 'Mine', style: 'orange', columns: [{ id: 'c', span: 1, items: [] }] },
    ])
    assert.deepEqual(parsed[0], { id: 'about', type: 'section', section: 'about', heading: 'Who I am', style: 'soft' })
    assert.deepEqual(parsed[1], { id: 'projects', type: 'section', section: 'projects', headingNo: 'Ting' })
    assert.equal((parsed[2] as { style?: string }).style, 'orange')
    assert.equal((parseLayout([{ id: 'a', type: 'section', section: 'about', style: 'neon' }])[0] as { style?: string }).style, undefined)
    const blocks: ShownBlock[] = [
      { id: 'about', type: 'section', section: 'about', heading: 'Who I am', note: 'briefly', style: 'inverse' },
      { id: 'projects', type: 'section', section: 'projects', headingNo: 'Ting' },
      { id: 'contact', type: 'section', section: 'contact', style: 'orange' },
    ]
    const en = page({ blocks })
    assert.match(en, /<div class="band band-inverse"><section class="about"><div class="heading"><h2>Who I am<\/h2><span class="hand note">briefly<\/span>/)
    assert.match(en, /<div class="heading" id="projects"><h2>Projects<\/h2><span class="hand note">things I built and use<\/span>/)
    assert.match(en, /<div class="band band-orange"><section class="contact"><div class="heading" id="contact"><h2>Contact<\/h2>/)
    const no = render(Home({ d: { w: W, lang: 'no', copy: pageCopy('no', {}), slot, gallery: [], posts: [], year: 2026, blocks } }))
    assert.match(no, /<section class="about"><div class="heading"><h2>Om meg<\/h2><span class="hand note">kortversjonen<\/span>/, 'English words never on the Norwegian page')
    assert.match(no, /<div class="heading" id="projects"><h2>Ting<\/h2>/)
    assert.doesNotMatch(page({}), /class="band/)
  })

  await step('a section of your own: a row with a heading, note and style; without a heading a row is as it was', () => {
    const blocks: ShownBlock[] = [
      { id: 'mine', type: 'columns', heading: 'Games', headingNo: 'Spill', note: 'for the family', style: 'soft', align: 'top', columns: [{ id: 'c', span: 1, items: [{ id: 't', type: 'text', heading: '', body: 'Hello.' }] }] },
      { id: 'bare', type: 'columns', align: 'top', columns: [{ id: 'c2', span: 1, items: [] }] },
    ]
    const en = page({ blocks })
    assert.match(en, /<div class="band band-soft"><section class="blk blk-columns cols-top" id="mine"><div class="heading"><h2>Games<\/h2><span class="hand note">for the family<\/span><div class="rule"><\/div><\/div><div class="cols"/)
    assert.match(en, /<section class="blk blk-columns cols-top"><div class="cols"/)
    assert.match(render(Home({ d: { w: W, lang: 'no', copy: pageCopy('no', {}), slot, gallery: [], posts: [], year: 2026, blocks } })), /<h2>Spill<\/h2>/)
  })

  await step('Projects of your own: cards in place of the copy’s, in order, always the project look; only Projects takes them; ids unique', () => {
    const card = (id: string, title: string, extra: object = {}) => ({ id, type: 'card', title, body: `About ${title}.`, ...extra })
    const parsed = parseLayout([{ id: 'projects', type: 'section', section: 'projects', projects: [card('p1', 'STARCADE', { style: 'feature', link: { href: '/starcade/', text: 'Play' } }), card('p2', 'Other', { soon: false })] }])
    const pj = (parsed[0] as Extract<Block, { type: 'section' }>).projects!
    assert.deepEqual(pj.map((c) => [c.id, c.style, c.title]), [['p1', 'project', 'STARCADE'], ['p2', 'project', 'Other']])
    assert.throws(() => parseLayout([{ id: 'about', type: 'section', section: 'about', projects: [] }]), /no projects of its own/)
    assert.throws(() => parseLayout([{ id: 'projects', type: 'section', section: 'projects', projects: [card('about', 'x')] }, { id: 'about', type: 'section', section: 'about' }]), /Two blocks have the id about/)
    assert.throws(() => parseLayout([{ id: 'projects', type: 'section', section: 'projects', projects: [{ id: 'x', type: 'text' }] }]), /is a card/)
    assert.throws(() => parseLayout([{ id: 'projects', type: 'section', section: 'projects', projects: Array.from({ length: 25 }, (_, i) => card(`c${i}`, 'x')) }]), /at most 24/)
    const shown: ShownBlock[] = [
      { id: 'projects', type: 'section', section: 'projects', projects: [{ id: 'p1', type: 'card', style: 'project', title: 'STARCADE', body: 'Games.', meta: 'Godot', soon: true, link: { href: '/starcade/', text: 'Play' }, media: photo }, { id: 'p2', type: 'card', style: 'project', title: 'Next one', body: '', meta: '', soon: true }] },
    ]
    const en = page({ blocks: shown })
    const cards = [...en.matchAll(/<article class="card">.*?<h3>(.*?)<\/h3>/g)].map((m) => m[1])
    assert.deepEqual(cards, ['STARCADE', 'Next one'], 'the own list, not the copy’s')
    assert.match(en, /<div class="cards"><article class="card"><img class="pin-img" src="\/x\/a\.jpg"/)
    assert.match(en, /<a class="card-link" href="\/site\/cc\/starcade\/">Play →<\/a>/)
    assert.match(en, /<h3>Next one<\/h3><span class="hand soon">coming soon<\/span>/)
    const frozen = mapFiles([{ ...shown[0], projects: [{ ...(shown[0] as { projects: object[] }).projects[0], media: { ...photo, src: `${'d'.repeat(32)}.jpg` } }] } as ShownBlock], (f) => `/p/${f}`)
    assert.deepEqual(filesOf(frozen), [`/p/${'d'.repeat(32)}.jpg`])
  })

  await step('What I do and Freelance with cards of their own: plain always, in the skills grid; Freelance keeps its headline; only those two take them', () => {
    const parsed = parseLayout([
      { id: 'what-i-do', type: 'section', section: 'what-i-do', cards: [{ id: 'k1', type: 'card', style: 'feature', at: 'right', title: 'Data', body: 'Pipelines.' }] },
      { id: 'freelance', type: 'section', section: 'freelance', cards: [] },
    ])
    const k1 = (parsed[0] as Extract<Block, { type: 'section' }>).cards![0]
    assert.deepEqual([k1.style, k1.at], ['plain', undefined])
    assert.throws(() => parseLayout([{ id: 'about', type: 'section', section: 'about', cards: [] }]), /no cards of its own/)
    assert.throws(() => parseLayout([{ id: 'what-i-do', type: 'section', section: 'what-i-do', cards: [{ id: 'about', type: 'card' }] }, { id: 'about', type: 'section', section: 'about' }]), /Two blocks have the id about/)
    const shown: ShownBlock[] = [
      { id: 'what-i-do', type: 'section', section: 'what-i-do', cards: [{ id: 'k1', type: 'card', style: 'plain', title: 'Data engineering', titleNo: 'Data', body: 'Input to **output**.', meta: '', soon: false, media: photo }] },
      { id: 'freelance', type: 'section', section: 'freelance', cards: [{ id: 'f1', type: 'card', style: 'plain', title: 'Pricing', body: '- Small: $100\n- Large: [email](mailto:hello@cliffordcoulter.com)', meta: '', soon: false }] },
    ]
    const en = page({ blocks: shown })
    assert.match(en, /<div class="skills"><div class="skill"><div class="card-media"><img class="pin-img" src="\/x\/a\.jpg"[^>]*><\/div><h3>Data engineering<\/h3><div class="card-words"><p>Input to <strong>output<\/strong>\.<\/p><\/div><\/div><\/div>/)
    assert.match(en, /<h3 class="pitch-head">[^<]+<\/h3><div class="skills"><div class="skill"><h3>Pricing<\/h3><div class="card-words"><ul><li>Small: \$100<\/li><li>Large: <a href="mailto:hello@cliffordcoulter\.com">email<\/a><\/li><\/ul>/)
    assert.doesNotMatch(en, /class="offers"/)
    assert.match(render(Home({ d: { w: W, lang: 'no', copy: pageCopy('no', {}), slot, gallery: [], posts: [], year: 2026, blocks: shown } })), /<h3>Data<\/h3>/)
  })

  await step('link previews: Open Graph first, then Twitter’s, then <title> and description; entities decoded; the image made absolute, never a data: or javascript: one', () => {
    const og = previewOf(
      `<html><head><title>Plain</title><meta name="description" content="Desc"><meta content='OG &amp; title' property='og:title'/><meta property="og:description" content="Fresh food &#8211; near you"><meta property="og:image" content="/card.png"><meta property="og:site_name" content="Site"></head><body><meta property="og:title" content="not the body"></body></html>`,
      'https://www.example.org/a/b',
    )
    assert.deepEqual(og, { url: 'https://www.example.org/a/b', host: 'example.org', title: 'OG & title', description: 'Fresh food – near you', image: 'https://www.example.org/card.png', siteName: 'Site' })
    const plain = previewOf('<head><title> Locazoa\n</title><meta name="description" content="Reserve food."><meta name="twitter:image" content="javascript:alert(1)"></head>', 'https://locazoa.com')
    assert.deepEqual([plain.title, plain.description, plain.image], ['Locazoa', 'Reserve food.', null])
    assert.equal(previewOf('<meta property="og:image" content="data:image/png;base64,AAAA">', 'https://x.org').image, null)
    assert.equal(previewOf('<meta name="twitter:image" content="//cdn.x.org/i.jpg">', 'https://x.org').image, 'https://cdn.x.org/i.jpg')
  })

  await step('a featured project: the picture left or right of the story, the link a button; without a picture, the words alone', () => {
    const parsed = parseLayout([{ id: 'f', type: 'card', style: 'feature', title: 'STARCADE', at: 'sideways' }])[0] as { style: string; at: string }
    assert.deepEqual([parsed.style, parsed.at], ['feature', 'left'])
    assert.equal((parseLayout([{ id: 'f', type: 'card', style: 'project', at: 'right' }])[0] as { at?: string }).at, undefined)
    const f = { id: 'f', type: 'card' as const, style: 'feature' as const, title: 'STARCADE', body: 'A family arcade.\n\nPlays in the browser.', meta: 'Godot 4', soon: false, link: { href: '/starcade/', text: 'Play', textNo: 'Spill' } }
    const right = page({ blocks: [{ ...f, at: 'right', media: photo }] })
    assert.match(right, /<section class="blk blk-card blk-feature feature-right"><div class="feature-media"><img class="pin-img"[^>]*><\/div><div class="feature-words"><h3 class="feature-title">STARCADE<\/h3><div class="card-words prose"><p>A family arcade\.<\/p><p>Plays in the browser\.<\/p><\/div><p class="stack">Godot 4<\/p><p><a class="btn" href="\/site\/cc\/starcade\/">Play →<\/a><\/p>/)
    assert.match(page({ blocks: [{ ...f, at: 'left' }] }), /<section class="blk blk-card blk-feature feature-none"><div class="feature-words">/)
    assert.match(render(Home({ d: { w: D, lang: 'no', copy: pageCopy('no', {}), slot, gallery: [], posts: [], year: 2026, blocks: [{ ...f, at: 'left', media: photo }] } })), /<a class="btn" href="\/starcade\/">Spill →<\/a>/)
  })

  await step('a row renders its columns in their shares, in order; text is Markdown and never HTML; Norwegian words on the Norwegian page', () => {
    const blocks: ShownBlock[] = [
      {
        id: 'r',
        type: 'columns',
        align: 'center',
        columns: [
          { id: 'c1', span: 2, items: [{ id: 'about', type: 'section', section: 'about' }, { id: 't', type: 'text', heading: 'Hello', headingNo: 'Hei', body: 'Some **bold** <script>x</script> words.', bodyNo: 'Noen ord.' }] },
          { id: 'c2', span: 1, items: [{ id: 'i', type: 'image', media: photo, caption: 'Beside', width: 'normal' }] },
          { id: 'c3', span: 1, items: [] },
        ],
      },
    ]
    const en = page({ blocks })
    assert.match(en, /<section class="blk blk-columns cols-center"><div class="cols" style="--cols:minmax\(0, 2fr\) minmax\(0, 1fr\) minmax\(0, 1fr\)"><div class="col"><section class="about">/)
    assert.ok(increasing(order(en, ['class="about"', '<h2>Hello</h2>', 'class="blk blk-image', '<div class="col"></div>'])))
    assert.match(en, /<div class="prose post-body"><p>Some <strong>bold<\/strong> &lt;script&gt;x&lt;\/script&gt; words\.<\/p><\/div>/)
    assert.doesNotMatch(en, /<script>x/)
    assert.doesNotMatch(en, /An empty column|own-block/, 'no owner markup for visitors')
    const no = render(Home({ d: { w: W, lang: 'no', copy: pageCopy('no', {}), slot, gallery: [], posts: [], year: 2026, blocks } }))
    assert.match(no, /<h2>Hei<\/h2>/)
    assert.match(no, /<p>Noen ord\.<\/p>/)
    const frozen = mapFiles([{ ...blocks[0], columns: [{ id: 'c', span: 1, items: [{ id: 'i', type: 'image', media: { ...photo, src: `${'c'.repeat(32)}.jpg` }, caption: '', width: 'normal' }] }] } as ShownBlock], (f) => `/p/${f}`)
    assert.deepEqual(filesOf(frozen), [`/p/${'c'.repeat(32)}.jpg`])
  })

  await step('no layout, the default layout and the default shown blocks render the very same page, in the old order', () => {
    for (const lang of ['en', 'no'] as const)
      for (const w of [W, D]) {
        const d = { w, lang, copy: pageCopy(lang, {}), posts: lang === 'en' ? POSTS : [] }
        const none = page(d)
        assert.equal(page({ ...d, blocks: DEFAULT_SHOWN }), none)
        assert.equal(page({ ...d, blocks: parseLayout([...DEFAULT_LAYOUT]).map((b) => ({ ...b })) as ShownBlock[] }), none)
        assert.doesNotMatch(none, /has-side|side-grid|blk-|own-block|data-own/)
      }
    assert.ok(increasing(order(page({ posts: POSTS }), MARKS)), 'hero, about, what I do, projects, writing, sketches, freelance, contact')
  })

  await step('reordering moves whole sections; a section left out is not on the page', () => {
    const blocks = [DEFAULT_SHOWN[7], ...DEFAULT_SHOWN.slice(0, 7)].filter((b) => b.type !== 'section' || b.section !== 'freelance')
    const out = page({ posts: POSTS, blocks })
    assert.ok(increasing(order(out, ['id="contact"', 'class="hero"', 'class="about"', 'id="sketches"'])))
    assert.equal(out.indexOf('id="freelance"'), -1)
  })


  await step('side pictures: left before the text, right after it, a mono drawing as a mask with its line file', () => {
    const left = page({ blocks: [{ id: 'about', type: 'section', section: 'about', side: { media: drawing, at: 'left' } }] })
    assert.match(left, /<section class="about has-side side-left"><div class="side-grid"><div class="side-media"><div class="art art-mono is-wait " style="aspect-ratio:4 \/ 5" data-line="\/x\/l\.svg"><div class="art-fill art-mask" role="img" aria-label="A desk doodle" style="mask-image:url\(&quot;\/x\/d\.svg&quot;\)/)
    assert.ok(left.indexOf('side-media') < left.indexOf('side-main'))
    const right = page({ blocks: [{ id: 'what-i-do', type: 'section', section: 'what-i-do', side: { media: photo, at: 'right' } }] })
    assert.match(right, /<section class="has-side side-right"><div class="side-grid"><div class="side-main">/)
    assert.ok(right.indexOf('side-main') < right.indexOf('side-media'))
    assert.match(right, /<img class="pin-img" src="\/x\/a\.jpg" width="800" height="600" style="aspect-ratio:800 \/ 600" alt="A corridor" loading="lazy" decoding="async">/)
  })

  await step('image, drawing and collection blocks; Norwegian words on the Norwegian page; a missing source only for the owner', () => {
    const blocks: ShownBlock[] = [
      { id: 'i', type: 'image', media: photo, caption: 'In English', captionNo: 'På norsk', width: 'narrow' },
      { id: 'd', type: 'drawing', media: drawing, caption: '', width: 'full' },
      {
        id: 'c',
        type: 'collection',
        title: 'Corridors <b>',
        titleNo: 'Korridorer',
        intro: 'Sci-fi corridors.',
        items: [
          { kind: 'photo', src: '/x/c1.jpg', width: 10, height: 5, animated: false, title: 'Alien', caption: '', alt: 'Alien' },
          { kind: 'video', src: '/x/v.jpg', width: 10, height: 5, youtubeId: 'dQw4w9WgXcQ', title: 'V', caption: '', alt: 'V' },
          { kind: 'link', src: null, width: null, height: null, url: 'https://example.org/a', host: 'example.org', title: 'L', caption: '', alt: 'L' },
        ],
      },
      { id: 'm', type: 'image', media: { kind: 'missing', label: 'GONE-PIN' }, caption: '', width: 'normal' },
    ]
    const en = page({ blocks })
    assert.match(en, /<section class="blk blk-image blk-narrow"><figure><img class="pin-img" src="\/x\/a\.jpg"[^>]*><figcaption>In English<\/figcaption><\/figure><\/section>/)
    assert.match(en, /<section class="blk blk-drawing blk-full"><figure><div class="art art-mono/)
    assert.match(en, /<section class="blk blk-collection"><div class="heading"><h2>Corridors &lt;b&gt;<\/h2>/)
    assert.match(en, /<p class="collection-intro">Sci-fi corridors\.<\/p><div class="gallery">/)
    assert.match(en, /src="\/x\/c1\.jpg"/)
    assert.match(en, /href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ"/)
    assert.match(en, /<a class="link-card" href="https:\/\/example\.org\/a" target="_blank" rel="noopener noreferrer">/)
    assert.doesNotMatch(en, /GONE-PIN/, 'a visitor never sees a missing source')
    const no = render(Home({ d: { w: W, lang: 'no', copy: pageCopy('no', {}), slot, gallery: [], posts: [], year: 2026, blocks } }))
    assert.match(no, /<figcaption>På norsk<\/figcaption>/)
    assert.match(no, /<h2>Korridorer<\/h2>/)
  })

  await step('blocks name their files, and those map to the page-file route in janki and on the domain', () => {
    const frozen: ShownBlock[] = [
      { id: 'about', type: 'section', section: 'about', side: { media: { ...drawing, svg: `${'a'.repeat(32)}.svg`, line: null }, at: 'left' } },
      { id: 'c', type: 'collection', title: '', intro: '', items: [{ kind: 'photo', src: `${'b'.repeat(32)}.jpg`, width: 1, height: 1, animated: false, title: '', caption: '', alt: '' }] },
    ]
    assert.deepEqual(filesOf(frozen).sort(), [`${'a'.repeat(32)}.svg`, `${'b'.repeat(32)}.jpg`])
    assert.equal(pageFileUrl(W, 'x.jpg'), '/api/sites/cc/page-files/x.jpg')
    assert.equal(pageFileUrl(D, 'x.jpg'), '/page-files/x.jpg')
    const mapped = mapFiles(frozen, (f) => pageFileUrl(D, f))
    assert.deepEqual(filesOf(mapped).sort(), [`/page-files/${'a'.repeat(32)}.svg`, `/page-files/${'b'.repeat(32)}.jpg`])
  })

  await step('the domain rewrites /page-files/<name> to the public route, and nothing else of it', () => {
    const name = `${'0'.repeat(32)}.jpg`
    assert.equal(siteRewrite('cc', `/page-files/${name}`), `/api/sites/cc/page-files/${name}`)
    for (const p of ['/page-files/../x', '/page-files/a/b.jpg', `/page-files/${'0'.repeat(31)}.jpg`, `/page-files/${'A'.repeat(32)}.jpg`, `/page-files/${name}/x`, '/page-files/'])
      assert.ok(siteRewrite('cc', p).startsWith('/site/cc/'), p)
  })

  await step('lockdown: page files may be read by anyone; the layout API and the editor need a sign-in', () => {
    assert.ok(isOpen('GET', `/api/sites/cc/page-files/${'0'.repeat(32)}.jpg`))
    assert.ok(isOpen('HEAD', `/api/sites/cc/page-files/${'0'.repeat(32)}.jpg`))
    assert.ok(!isOpen('POST', `/api/sites/cc/page-files/${'0'.repeat(32)}.jpg`))
    for (const p of ['/api/sites/cc/layout', '/api/sites/cc/layout/publish', '/api/sites/cc/layout/sources', '/site-editor/cc']) assert.ok(!isOpen('GET', p), p)
    // what was open stays open
    for (const p of ['/site/cc', '/api/sites/cc/copy.json', '/api/sites/cc/files/writing/x.r1.1.jpg', '/api/sketch/art/files/cc/hero.r1.svg']) assert.ok(isOpen('GET', p), p)
  })
}

// ── Buckets ─────────────────────────────────────────────────────────────────

async function makeBucket(name: string) {
  const there = await s3.send(new HeadBucketCommand({ Bucket: name })).then(() => true, () => false)
  if (!there) await s3.send(new CreateBucketCommand({ Bucket: name }))
}

async function dropBucket(name: string) {
  const there = await s3.send(new HeadBucketCommand({ Bucket: name })).then(() => true, () => false)
  if (!there) return
  for (;;) {
    const list = await s3.send(new ListObjectsV2Command({ Bucket: name }))
    if (!list.Contents?.length) break
    await s3.send(new DeleteObjectsCommand({ Bucket: name, Delete: { Objects: list.Contents.map((o) => ({ Key: o.Key! })) } }))
  }
  await s3.send(new DeleteBucketCommand({ Bucket: name }))
}

// ── Against the database ────────────────────────────────────────────────────

async function wipe() {
  for (const uid of [UID, OTHER]) {
    await db.delete(sitesPublishedLayouts).where(eq(sitesPublishedLayouts.ownerUid, uid))
    await db.delete(sitesLayoutDrafts).where(eq(sitesLayoutDrafts.ownerUid, uid))
    await db.delete(sketchGallery).where(eq(sketchGallery.ownerUid, uid))
    await db.delete(sketchSlots).where(eq(sketchSlots.ownerUid, uid))
    await db.delete(sketchPublished).where(eq(sketchPublished.ownerUid, uid))
    await db.delete(sketchRevisions).where(eq(sketchRevisions.ownerUid, uid))
    await db.delete(sketchDrawings).where(eq(sketchDrawings.ownerUid, uid))
    await db.delete(porcupinBoards).where(eq(porcupinBoards.ownerUid, uid))
    await db.delete(porcupinPins).where(eq(porcupinPins.ownerUid, uid))
  }
}

/** A sci-fi corridor, drawn: a vanishing point, receding frames, a glow. */
function corridor(hue: number, w = 1600, h = 900) {
  const cx = w / 2
  const cy = h / 2
  const frames = Array.from({ length: 7 }, (_, i) => {
    const k = 1 - i * 0.13
    return `<rect x="${cx - (w / 2) * k}" y="${cy - (h / 2) * k}" width="${w * k}" height="${h * k}" fill="none" stroke="hsl(${hue},90%,${70 - i * 6}%)" stroke-width="${10 - i}"/>`
  }).join('')
  const rails = [0, w].flatMap((x) => [0, h].map((y) => `<line x1="${x}" y1="${y}" x2="${cx}" y2="${cy}" stroke="hsl(${hue},80%,60%)" stroke-width="4"/>`)).join('')
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><radialGradient id="g"><stop offset="0" stop-color="hsl(${hue},100%,85%)"/><stop offset="1" stop-color="#05060a"/></radialGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${rails}${frames}<rect x="${cx - 60}" y="${cy - 90}" width="120" height="180" fill="hsl(${hue},100%,92%)" opacity=".8"/></svg>`,
  )
}

const excalidrawSvg = (w: number, h: number) =>
  `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><g stroke="none"><path fill="#1e1e1e" d="M100 100 L400 500 L420 480 Z"/></g></svg>`
const freedraw = (id: string, x: number, y: number) => ({
  id, type: 'freedraw', x, y, width: 400, height: 500, angle: 0, strokeColor: '#1e1e1e', strokeWidth: 2, isDeleted: false,
  points: [[0, 0], [120, 90], [200, 260], [400, 500]],
})

interface Seeded {
  board: string
  corridorPins: string[]
  pngPin: string
  gifPin: string
  gifBytes: Buffer
  rotatedPin: string
  nsfwPin: string
  videoPin: string
  linkPin: string
  galleryId: string
}

async function seed(): Promise<Seeded> {
  const board = (await createBoard(UID, 'Sci-fi corridors')).id
  const corridorPins: string[] = []
  const names = ['Nostromo', 'Discovery One', 'Death Star', 'Sulaco', 'Event Horizon', 'Prometheus']
  for (const [i, hue] of [190, 20, 280, 120, 0, 45].entries()) {
    const jpg = await sharp(corridor(hue, i === 0 ? 2600 : 1600, i === 0 ? 1460 : 900)).jpeg({ quality: 88 }).toBuffer()
    const { pin } = await createPin(UID, { filename: `corridor-${i}.jpg`, bytes: jpg, thumb: null, width: null, height: null, boardId: board, sourceUrl: null, title: names[i] })
    corridorPins.push(pin.id)
  }
  // A PNG without transparency stays a PNG.
  const png = await sharp(corridor(300, 800, 600)).png().toBuffer()
  const pngPin = (await createPin(UID, { filename: 'screen.png', bytes: png, thumb: null, width: null, height: null, boardId: board, sourceUrl: null, title: 'PNG corridor' })).pin.id
  // An animated GIF, kept byte for byte.
  const frames = await Promise.all([0, 1].map((n) => sharp({ create: { width: 64, height: 36, channels: 3, background: n ? '#1af' : '#f81' } }).raw().toBuffer()))
  const gifBytes = await sharp(Buffer.concat(frames), { raw: { width: 64, height: 72, channels: 3, pageHeight: 36 } }).gif({ loop: 0, delay: [200, 200] }).toBuffer()
  const gifPin = (await createPin(UID, { filename: 'blink.gif', bytes: gifBytes, thumb: null, width: null, height: null, boardId: board, sourceUrl: null, title: 'Blinking panel' })).pin.id
  // A sideways camera JPEG with EXIF (orientation 6 and a camera make), put straight in, as an old pin might be.
  const exif = await sharp(corridor(160, 1200, 800)).jpeg().withMetadata({ orientation: 6, exif: { IFD0: { Make: 'BLOCKTEST-CAMERA' } } }).toBuffer()
  const key = await putImage(UID, exif, 'image/jpeg')
  const [rot] = await db
    .insert(porcupinPins)
    .values({ ownerUid: UID, storageKey: key, filename: 'sideways.jpg', contentType: 'image/jpeg', sizeBytes: exif.length, sha256: 'blocktest-sideways', width: 800, height: 1200, title: 'Sideways corridor' })
    .returning({ id: porcupinPins.id })
  await db.insert(porcupinPinBoards).values({ pinId: rot.id, boardId: board })
  // NSFW: never on the page.
  const nsfwPin = (await createPin(UID, { filename: 'nsfw.jpg', bytes: await sharp(corridor(330)).jpeg().toBuffer(), thumb: null, width: null, height: null, boardId: board, sourceUrl: null, title: 'NSFW-CORRIDOR' })).pin.id
  await updatePin(UID, nsfwPin, { nsfw: true })
  // A YouTube video (its thumbnail) and a link card.
  const videoPin = (await createPin(UID, { filename: 'yt.jpg', bytes: await sharp(corridor(210, 1280, 720)).jpeg().toBuffer(), thumb: null, width: null, height: null, boardId: board, sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Corridor walk' })).pin.id
  const linkPin = (await createPin(UID, { filename: 'link.jpg', bytes: await sharp(corridor(60, 1200, 630)).jpeg().toBuffer(), thumb: null, width: null, height: null, boardId: board, sourceUrl: 'https://example.org/corridors?a=1', title: 'Corridor essay' })).pin.id

  // A published gallery drawing (mono, with a line file) for beside About.
  const dr = await createDrawing(UID, 'Desk doodle')
  const full = await getDrawing(UID, dr.id)
  const scene = { elements: [freedraw('s1', 100, 120), freedraw('s2', 300, 200)], appState: {}, files: {} }
  const saved = await saveDrawing(UID, dr.id, { baseVersion: full.version, scene, svg: excalidrawSvg(800, 1000) })
  const pub = await publish(UID, dr.id, { version: saved.version, svg: excalidrawSvg(800, 1000), origin: { x: 0, y: 0 } }, { gallery: { title: 'Desk doodle', alt: 'A doodle of a desk' } })
  assert.equal(pub.ink, 'mono')
  const [g] = await db.select({ id: sketchGallery.id }).from(sketchGallery).where(eq(sketchGallery.ownerUid, UID))
  return { board, corridorPins, pngPin, gifPin, gifBytes, rotatedPin: rot.id, nsfwPin, videoPin, linkPin, galleryId: g.id }
}

/** The layout Cliff asked for: a drawing left of About, a pin right of What I do, an image, a drawing, and the corridors at the bottom. */
const layoutOf = (s: Seeded): Block[] => [
  { id: 'hero', type: 'section', section: 'hero' },
  { id: 'about', type: 'section', section: 'about', side: { media: { kind: 'drawing', drawing: { from: 'gallery', id: s.galleryId } }, at: 'left' } },
  { id: 'image-1', type: 'image', pinId: s.corridorPins[1], caption: 'PUBLISHED-CAPTION', captionNo: 'PUBLISERT-BILDETEKST', alt: 'Discovery One', width: 'normal' },
  { id: 'what-i-do', type: 'section', section: 'what-i-do', side: { media: { kind: 'pin', pinId: s.pngPin }, at: 'right' } },
  { id: 'projects', type: 'section', section: 'projects' },
  { id: 'drawing-1', type: 'drawing', drawing: { from: 'gallery', id: s.galleryId }, caption: 'A doodle', alt: 'A doodle of a desk', width: 'narrow' },
  { id: 'writing', type: 'section', section: 'writing' },
  { id: 'sketches', type: 'section', section: 'sketches' },
  { id: 'freelance', type: 'section', section: 'freelance' },
  { id: 'contact', type: 'section', section: 'contact' },
  {
    id: 'columns-1',
    type: 'columns',
    align: 'top',
    columns: [
      {
        id: 'col-a',
        span: 2,
        items: [
          { id: 'text-1', type: 'text', heading: 'ROW-HEADING', body: 'Some **bold** words.\n\nA second paragraph.' },
          { id: 'card-1', type: 'card', style: 'project', media: { kind: 'drawing', drawing: { from: 'gallery', id: s.galleryId } }, alt: 'A doodle', title: 'Joblowski', body: 'Job search.', meta: 'Next.js', link: { href: '/writing/joblowski', text: 'Read' }, soon: true },
        ],
      },
      { id: 'col-b', span: 1, items: [{ id: 'image-2', type: 'image', pinId: s.corridorPins[1], caption: 'IN-COLUMN', alt: 'Discovery One again', width: 'normal' }] },
    ],
  },
  { id: 'collection-1', type: 'collection', boardId: s.board, title: 'Sci-fi corridors', titleNo: 'Sci-fi-korridorer', intro: 'Corridors I keep coming back to.' },
]

/** Drizzle wraps the database's refusal; the trigger's message is in its cause. */
const frozenRefusal = (e: unknown) => /rows are frozen/.test(String((e as { cause?: { message?: string } }).cause?.message ?? e))

const objectExists = (key: string) => s3.send(new HeadObjectCommand({ Bucket: MEDIA_BUCKET, Key: key })).then(() => true, () => false)

interface Published {
  rev: number
  blocks: ShownBlock[]
}

async function dbTests(s: Seeded): Promise<Published> {
  const blocks = layoutOf(s)

  await step('the draft: version 0 to start, saved as 1; a stale save is refused and writes nothing; others have no layout', async () => {
    const st = await layoutState(UID, 'cc')
    assert.equal(st.version, 0)
    assert.deepEqual(st.blocks, DEFAULT_LAYOUT)
    assert.equal(st.published, null)
    const r = await saveLayout(UID, 'cc', { blocks, version: 0 })
    assert.deepEqual(r, { version: 1, changed: true })
    const stale = await saveLayout(UID, 'cc', { blocks: [...DEFAULT_LAYOUT], version: 0 })
    assert.ok('conflict' in stale && stale.conflict === 'changed')
    assert.deepEqual((await layoutState(UID, 'cc')).blocks, blocks)
    assert.deepEqual(await saveLayout(UID, 'cc', { blocks, version: 1 }), { version: 1, changed: false })
    assert.equal((await layoutState(UID, 'cc')).differs, true)
    await assert.rejects(layoutState(OTHER, 'cc'), /Not found/)
    await assert.rejects(saveLayout(OTHER, 'cc', { blocks, version: 0 }), /Not found/)
    await assert.rejects(layoutState(UID, 'zz'), /no such site/)
    await assert.rejects(saveLayout(UID, 'cc', { blocks: [{ id: 'x', type: 'nope' }], version: 1 }), /no block type/)
  })

  await step("the pickers: pins without NSFW, the board with its count, the published drawing", async () => {
    const src = await layoutSources(UID)
    assert.ok(!src.pins.some((p) => p.id === s.nsfwPin))
    assert.equal(src.pins.length, 11)
    assert.deepEqual(src.boards.map((b) => [b.name, b.count]), [['Sci-fi corridors', 11]])
    assert.deepEqual(src.drawings.map((d) => d.ref), [{ from: 'gallery', id: s.galleryId }])
    // Projects' own list starts from the copy's projects: English, the Norwegian beside it, no picture for a slot with none published
    assert.deepEqual(src.copyProjects.map((c) => c.title), pageCopy('en', {}).projects.map((p) => p.name))
    const star = src.copyProjects[0]
    assert.deepEqual([star.title, star.titleNo, star.link, star.media], ['STARCADE', undefined, { href: '/starcade/', text: 'Play', textNo: 'Spill' }, undefined])
    assert.match(star.bodyNo ?? '', /^En familiearkade/)
    assert.deepEqual(src.moreProjects, [], 'with no copy doc every built-in project is in the list already')
    // What I do's and Freelance's own cards start from the copy: the items, then how it works and pricing, Norwegian beside
    assert.deepEqual(src.copyCards['what-i-do'].map((c) => c.title), pageCopy('en', {}).skills.map((k) => k.title))
    assert.ok(src.copyCards['what-i-do'].every((c) => c.style === 'plain' && c.bodyNo))
    const fl = src.copyCards.freelance
    assert.deepEqual(fl.map((c) => c.title), ['Web', 'Data', 'IT', 'How it works', 'Pricing'])
    assert.match(fl[0].body, /^- Personal sites\n- /)
    assert.match(fl[3].body, /^1\. /)
    assert.equal(fl[3].titleNo, 'Slik fungerer det')
    assert.match(fl[4].body, /\[email\]\(mailto:hello@cliffordcoulter\.com\)/)
    assert.match(fl[4].bodyNo ?? '', /\[e-post\]\(mailto:/)
    assert.doesNotThrow(() => parseLayout([{ id: 'what-i-do', type: 'section', section: 'what-i-do', cards: src.copyCards['what-i-do'] }, { id: 'freelance', type: 'section', section: 'freelance', cards: fl }]))
    assert.doesNotThrow(() => parseLayout([{ id: 'projects', type: 'section', section: 'projects', projects: src.copyProjects }]))
  })

  await step("Projects' own cards resolve their pictures in the draft, as cards do", async () => {
    const shown = await draftShown(UID, [{ id: 'projects', type: 'section', section: 'projects', projects: [{ id: 'pc', type: 'card', style: 'project', alt: 'A corridor', title: 'X', body: '', meta: '', soon: true, media: { kind: 'pin', pinId: s.corridorPins[0] } }] }])
    const pc = (shown[0] as Extract<ShownBlock, { type: 'section' }>).projects![0]
    assert.equal(pc.media?.kind, 'photo')
    assert.equal((pc.media as { alt: string }).alt, 'A corridor')
  })

  await step("the owner's draft preview resolves from janki's own routes; NSFW pins are left out", async () => {
    const shown = await draftShown(UID, blocks)
    const about = shown[1] as Extract<ShownBlock, { type: 'section' }>
    assert.equal(about.side?.media.kind, 'drawing')
    assert.match((about.side!.media as { svg: string }).svg, /^\/api\/sketch\/mine\/gallery\//)
    const coll = shown.at(-1) as Extract<ShownBlock, { type: 'collection' }>
    assert.equal(coll.items.length, 11)
    assert.ok(!JSON.stringify(coll).includes('NSFW-CORRIDOR'))
    const gone = await draftShown(UID, [{ id: 'i', type: 'image', pinId: 'no-such-pin', caption: '', alt: '', width: 'normal' }])
    assert.equal((gone[0] as { media: { kind: string } }).media.kind, 'missing')
  })

  let pub!: Published
  await step('Publish freezes the draft: pictures re-encoded into the bucket by content, the collection as a list, NSFW never', async () => {
    await assert.rejects(publishLayout(UID, 'cc', { version: 0 }), /changed since/)
    const r = await publishLayout(UID, 'cc', { version: 1 })
    assert.equal(r.rev, 1)
    assert.deepEqual(r.warnings, [])
    const got = await publishedLayout('cc')
    assert.ok(got)
    pub = { rev: got.rev, blocks: got.blocks }
    const names = filesOf(got.blocks)
    // 11 collection pictures (one of them also beside What I do, one the image block's) and the drawing's svg + line
    assert.equal(names.length, 13)
    assert.equal(r.files, 13)
    const [row] = await db.select().from(sitesPublishedLayouts).where(eq(sitesPublishedLayouts.ownerUid, UID))
    for (const f of row.files) {
      assert.match(f.name, /^[0-9a-f]{32}\.(jpg|png|gif|svg)$/)
      assert.ok(f.key.startsWith(`sites/page/${f.name.slice(0, 32)}`))
      assert.ok(await objectExists(f.key), f.key)
    }
    const coll = got.blocks.at(-1) as Extract<ShownBlock, { type: 'collection' }>
    assert.equal(coll.items.length, 11)
    // a row's blocks are frozen as the page's are: the same pin is the same file
    const cols = got.blocks.find((b) => b.type === 'columns') as Extract<ShownBlock, { type: 'columns' }>
    assert.deepEqual(cols.columns.map((c) => c.span), [2, 1])
    const inCol = cols.columns[1].items[0] as Extract<ShownBlock, { type: 'image' }>
    const onPage = got.blocks.find((b) => b.id === 'image-1') as Extract<ShownBlock, { type: 'image' }>
    assert.equal(inCol.media.kind, 'photo')
    assert.equal((inCol.media as { src: string }).src, (onPage.media as { src: string }).src)
    const card = cols.columns[0].items[1] as Extract<ShownBlock, { type: 'card' }>
    assert.equal(card.media?.kind, 'drawing')
    assert.equal((card.media as { svg: string }).svg, ((got.blocks[1] as Extract<ShownBlock, { type: 'section' }>).side!.media as { svg: string }).svg, 'the same drawing is the same frozen file')
    assert.deepEqual(card.link, { href: '/writing/joblowski', text: 'Read' })
    assert.deepEqual(cols.columns[0].items[0], { id: 'text-1', type: 'text', heading: 'ROW-HEADING', body: 'Some **bold** words.\n\nA second paragraph.' })
    assert.ok(!JSON.stringify(got.blocks).includes('NSFW-CORRIDOR'))
    assert.deepEqual(coll.items.map((i) => i.kind).sort(), [...Array(9).fill('photo'), 'link', 'video'].sort())
    const video = coll.items.find((i) => i.kind === 'video') as Extract<typeof coll.items[number], { kind: 'video' }>
    assert.equal(video.youtubeId, 'dQw4w9WgXcQ')
    const link = coll.items.find((i) => i.kind === 'link') as Extract<typeof coll.items[number], { kind: 'link' }>
    assert.equal(link.url, 'https://example.org/corridors?a=1')
    assert.equal(link.host, 'example.org')
    // the stored rev is frozen: only withdrawn_at may change
    await assert.rejects(db.update(sitesPublishedLayouts).set({ rev: 9 }).where(eq(sitesPublishedLayouts.id, row.id)), frozenRefusal)
    await assert.rejects(db.update(sitesPublishedLayouts).set({ blocks: [] }).where(eq(sitesPublishedLayouts.id, row.id)), frozenRefusal)
  })

  await step('frozen pictures: at most 2000 px, upright, no EXIF; a PNG stays a PNG; a GIF is byte for byte', async () => {
    const coll = pub.blocks.at(-1) as Extract<ShownBlock, { type: 'collection' }>
    const byTitle = (t: string) => coll.items.find((i) => i.title === t)!
    const big = await pageFile('cc', byTitle('Nostromo').src!)
    const bigMeta = await sharp(big!.body).metadata()
    assert.equal(bigMeta.format, 'jpeg')
    assert.equal(Math.max(bigMeta.width!, bigMeta.height!), 2000)
    const side = await pageFile('cc', byTitle('Sideways corridor').src!)
    const sideMeta = await sharp(side!.body).metadata()
    assert.deepEqual([sideMeta.width, sideMeta.height, sideMeta.exif, sideMeta.orientation], [800, 1200, undefined, undefined])
    assert.ok(!side!.body.includes(Buffer.from('BLOCKTEST-CAMERA')))
    const png = await pageFile('cc', byTitle('PNG corridor').src!)
    assert.equal(png!.type, 'image/png')
    assert.equal((await sharp(png!.body).metadata()).format, 'png')
    const gif = byTitle('Blinking panel') as Extract<typeof coll.items[number], { kind: 'photo' }>
    assert.equal(gif.animated, true)
    assert.ok((await pageFile('cc', gif.src))!.body.equals(s.gifBytes))
    const about = pub.blocks[1] as Extract<ShownBlock, { type: 'section' }>
    const svg = await pageFile('cc', (about.side!.media as { svg: string }).svg)
    assert.equal(svg!.type, 'image/svg+xml')
    assert.match(svg!.body.toString('utf8'), /^<svg/)
  })

  await step('deleting the source pins, the board and the drawing changes nothing on the published page', async () => {
    const before = JSON.stringify((await publishedLayout('cc'))!.blocks)
    const names = filesOf(pub.blocks)
    await deletePin(UID, s.corridorPins[1]) // the image block's pin
    await deletePin(UID, s.corridorPins[0])
    await deleteBoard(UID, s.board)
    await db.delete(sketchGallery).where(eq(sketchGallery.ownerUid, UID))
    await db.update(sketchPublished).set({ withdrawnAt: new Date() }).where(eq(sketchPublished.ownerUid, UID))
    assert.equal(JSON.stringify((await publishedLayout('cc'))!.blocks), before)
    for (const n of names) assert.ok(await pageFile('cc', n), n)
    // …but the draft can no longer be published as it is
    await assert.rejects(publishLayout(UID, 'cc', { version: 1 }), /gone from Porcupin|not published in Sketch/)
    assert.equal((await publishedLayout('cc'))!.rev, 1)
  })

  await step('the file route: only exact names of a live rev of this site; everything else is null alike', async () => {
    const good = filesOf(pub.blocks)[0]
    assert.ok(await pageFile('cc', good))
    for (const bad of [good.toUpperCase(), `../${good}`, `${good}/`, good.replace(/\.\w+$/, '.exe'), `${'f'.repeat(32)}.jpg`, '', '.', '..', `${good}%00`])
      assert.equal(await pageFile('cc', bad), null, bad)
    assert.equal(await pageFile('cc-no', good), null, 'another site')
    assert.equal(await pageFile('zz', good), null)
    assert.equal(await pageFile('cc', good, OTHER), null, "someone else's")
  })

  return pub
}

/** Last: unpublishing gives the built-in page back and stops the files. */
async function unpublishTests(pub: Published) {
  await step('Unpublish: the page has its built-in order again and the frozen files stop being served', async () => {
    const r = await unpublishLayout(UID, 'cc')
    assert.equal(r.withdrawn, 1)
    assert.equal(await publishedLayout('cc'), null)
    for (const n of filesOf(pub.blocks)) assert.equal(await pageFile('cc', n), null, n)
    assert.equal((await layoutState(UID, 'cc')).published, null)
    if (BASE) {
      const r2 = await get('/site/cc')
      assert.doesNotMatch(r2.body, /has-side|blk-|page-files/)
      assert.ok(increasing(order(r2.body, ['class="hero"', 'class="about"', 'class="skills"', 'id="projects"', 'id="sketches"', 'id="freelance"', 'id="contact"'])))
      assert.equal((await get(`/api/sites/cc/page-files/${filesOf(pub.blocks)[0]}`)).status, 404)
    }
  })
}

// ── Over HTTP ───────────────────────────────────────────────────────────────

async function get(path: string, opts: { host?: string; cookie?: string; method?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {}
  if (opts.host) headers.host = opts.host
  if (opts.cookie) headers.cookie = opts.cookie
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  const { request } = await import('node:http')
  const url = new URL(BASE + path)
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string; bytes: Buffer }>((resolve, reject) => {
    const req = request({ hostname: url.hostname, port: url.port, path: url.pathname + url.search, method: opts.method ?? 'GET', headers }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const bytes = Buffer.concat(chunks)
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: bytes.toString('utf8'), bytes })
      })
    })
    req.on('error', reject)
    if (opts.body !== undefined) req.write(JSON.stringify(opts.body))
    req.end()
  })
}

const DOMAIN = 'cliffordcoulter.com'
const OWNER_MARKS = [/own-bar/, /owner\.js/, /data-own-/, /own-block/, /own-missing/, /DRAFT-/, /\/api\/porcupin\//, /\/api\/sketch\/mine\//]

async function httpTests(pub: Published, s: Seeded) {
  const names = filesOf(pub.blocks)
  const about = pub.blocks[1] as Extract<ShownBlock, { type: 'section' }>
  const aboutSvg = (about.side!.media as { svg: string }).svg

  await step('visitors at /site/cc: the published blocks in order, pictures from the page-file route, no owner markup and no draft', async () => {
    const r = await get('/site/cc')
    assert.equal(r.status, 200)
    assert.equal(r.headers['cache-control'], 'public, max-age=60')
    assert.match(String(r.headers['content-security-policy']), /frame-ancestors 'none'/)
    for (const m of OWNER_MARKS) assert.doesNotMatch(r.body, m)
    assert.match(r.body, /<section class="about has-side side-left"><div class="side-grid"><div class="side-media"><div class="art art-mono is-wait "/)
    assert.ok(r.body.includes(`mask-image:url(&quot;/api/sites/cc/page-files/${aboutSvg}&quot;)`))
    assert.match(r.body, /<section class="has-side side-right">/)
    assert.ok(r.body.includes('<figcaption>PUBLISHED-CAPTION</figcaption>'))
    assert.ok(increasing(order(r.body, ['class="hero"', 'class="about', 'blk-image', 'class="skills"', 'id="projects"', 'blk-drawing', 'id="sketches"', 'id="freelance"', 'id="contact"', 'blk-collection'])), 'the corridors at the bottom')
    assert.match(r.body, /<h2>Sci-fi corridors<\/h2>/)
    assert.doesNotMatch(r.body, /NSFW-CORRIDOR/)
    for (const n of names) assert.ok(r.body.includes(`/api/sites/cc/page-files/${n}`), n)
    const no = await get('/site/cc/no')
    assert.ok(no.body.includes('<figcaption>PUBLISERT-BILDETEKST</figcaption>') && no.body.includes('<h2>Sci-fi-korridorer</h2>'))
  })

  await step('the files: immutable, the right type, sandboxed; traversal and every wrong name the same 404', async () => {
    for (const n of names) {
      const r = await get(`/api/sites/cc/page-files/${n}`)
      assert.equal(r.status, 200, n)
      assert.equal(r.headers['cache-control'], 'public, max-age=31536000, immutable')
      assert.equal(r.headers['x-content-type-options'], 'nosniff')
      assert.match(String(r.headers['content-security-policy']), /sandbox/)
      assert.match(String(r.headers['content-type']), n.endsWith('.svg') ? /^image\/svg\+xml/ : n.endsWith('.png') ? /^image\/png$/ : n.endsWith('.gif') ? /^image\/gif$/ : /^image\/jpeg$/)
    }
    const n = names[0]
    const bad = [
      `/api/sites/cc/page-files/${n.toUpperCase()}`,
      `/api/sites/cc/page-files/..%2F..%2F${n}`,
      `/api/sites/cc/page-files/x/${n}`,
      `/api/sites/cc/page-files/${n}%2F`,
      `/api/sites/cc/page-files/${n}%00`,
      `/api/sites/cc/page-files/${'f'.repeat(32)}.jpg`,
      `/api/sites/cc/page-files/..%5C${n}`,
      `/api/sites/cc-no/page-files/${n}`,
      `/api/sites/zz/page-files/${n}`,
    ]
    const first = await get(bad[0])
    for (const p of bad) {
      const r = await get(p)
      assert.equal(r.status, 404, p)
      assert.equal(r.body, first.body, p)
      assert.equal(r.headers['cache-control'], 'no-store', p)
      assert.equal(r.headers['content-type'], first.headers['content-type'], p)
    }
    assert.equal(first.body, 'Not found\n')
    // Dot segments are folded and a bare directory is redirected before any route runs: never a file either way.
    for (const p of [`/api/sites/cc/page-files/%2e%2e/${n}`, '/api/sites/cc/page-files/']) {
      const r = await get(p)
      assert.ok(r.status === 404 || r.status === 308, `${p}: ${r.status}`)
      assert.doesNotMatch(String(r.headers['content-type'] ?? ''), /^image\//, p)
    }
  })

  await step('the site domain: the same page with /page-files/ URLs, the files there, junk under it the site 404 page', async () => {
    const r = await get('/', { host: DOMAIN })
    assert.equal(r.status, 200)
    assert.doesNotMatch(r.body, /\/site\/cc|\/api\//)
    for (const m of OWNER_MARKS) assert.doesNotMatch(r.body, m)
    for (const n of names) assert.ok(r.body.includes(`/page-files/${n}`), n)
    const f = await get(`/page-files/${aboutSvg}`, { host: DOMAIN })
    assert.equal(f.status, 200)
    assert.match(String(f.headers['content-type']), /^image\/svg\+xml/)
    assert.equal((await get(`/page-files/${names.find((x) => x.endsWith('.jpg'))}`, { host: DOMAIN })).status, 200)
    for (const p of [`/page-files/..%2F${aboutSvg}`, `/page-files/${'f'.repeat(32)}.jpg`, '/page-files/x', `/api/sites/cc/page-files/${aboutSvg}`]) {
      const x = await get(p, { host: DOMAIN })
      assert.equal(x.status, 404, p)
      assert.doesNotMatch(x.body, /janki|own-bar/i, p)
    }
    for (const method of ['PUT', 'POST', 'DELETE']) assert.equal((await get('/api/sites/cc/layout', { host: DOMAIN, method })).status, 404, method)
  })

  if (!process.env.AUTH_SECRET) {
    console.log("--   owner HTTP checks skipped (set AUTH_SECRET to the server's)")
    return
  }
  const { encode } = await import('../../node_modules/next-auth/node_modules/@auth/core/jwt.js' as string)
  const cookieOf = async (sub: string) =>
    `authjs.session-token=${await encode({ token: { sub, name: 'Blocks Tester', email: 'blocks-tester@example.invalid' }, secret: process.env.AUTH_SECRET, salt: 'authjs.session-token' })}`
  const me = await cookieOf(UID)
  const other = await cookieOf(OTHER)

  await step('the layout API: 401 signed out, 404 for anyone but the owner, a stale save is a 409 and writes nothing', async () => {
    assert.equal((await get('/api/sites/cc/layout')).status, 401)
    assert.equal((await get('/api/sites/cc/layout', { cookie: other })).status, 404)
    assert.equal((await get('/api/sites/cc/layout/sources', { cookie: other })).status, 404)
    assert.equal((await get('/api/sites/cc/layout/publish', { cookie: other, method: 'POST', body: { version: 1 } })).status, 404)
    const st = JSON.parse((await get('/api/sites/cc/layout', { cookie: me })).body)
    assert.equal(st.version, 1)
    assert.equal(st.published.rev, 1)
    // a draft change: the caption
    const changed = st.blocks.map((b: Block) => (b.id === 'image-1' ? { ...b, caption: 'DRAFT-CAPTION' } : b))
    const ok = await get('/api/sites/cc/layout', { cookie: me, method: 'PUT', body: { blocks: changed, version: 1 } })
    assert.equal(ok.status, 200)
    assert.equal(JSON.parse(ok.body).version, 2)
    const stale = await get('/api/sites/cc/layout', { cookie: me, method: 'PUT', body: { blocks: st.blocks, version: 1 } })
    assert.equal(stale.status, 409)
    assert.equal(JSON.parse(stale.body).conflict, 'changed')
    const now = await db.select().from(sitesLayoutDrafts).where(and(eq(sitesLayoutDrafts.ownerUid, UID), eq(sitesLayoutDrafts.site, 'cc')))
    assert.equal(now[0].version, 2)
    assert.ok(JSON.stringify(now[0].blocks).includes('DRAFT-CAPTION'))
  })

  await step("the owner's draft preview: marked blocks, frameable by janki, the draft's caption; visitors still get the published rev", async () => {
    const r = await get('/site/cc?draft=1&blocks=1', { cookie: me })
    assert.equal(r.status, 200)
    assert.equal(r.headers['cache-control'], 'private, no-store')
    assert.match(String(r.headers['content-security-policy']), /frame-ancestors 'self'/)
    assert.match(r.body, /class="own-bar own-bar-embedded"/)
    for (const id of ['hero', 'about', 'image-1', 'collection-1']) assert.ok(r.body.includes(`data-own-block="${id}"`), id)
    assert.ok(r.body.includes('DRAFT-CAPTION'))
    assert.match(r.body, /own-missing/, 'the deleted pins show as missing in the draft')
    const plain = await get('/site/cc', { cookie: me })
    assert.match(plain.body, /Edit layout/)
    assert.match(plain.body, /the layout draft has changes/)
    assert.doesNotMatch(plain.body, /data-own-block/)
    assert.ok(plain.body.includes('PUBLISHED-CAPTION'))
    for (const [who, cookie] of [['visitor', undefined], ['another user', other]] as const) {
      const v = await get('/site/cc?draft=1&blocks=1', { cookie })
      assert.ok(v.body.includes('PUBLISHED-CAPTION'), who)
      for (const m of OWNER_MARKS) assert.doesNotMatch(v.body, m, who)
      assert.match(String(v.headers['content-security-policy']), /frame-ancestors 'none'/, who)
    }
    const dom = await get('/?draft=1&blocks=1', { host: DOMAIN, cookie: me })
    for (const m of OWNER_MARKS) assert.doesNotMatch(dom.body, m)
  })

  await step('the editor: the owner gets it, anyone else a 404, signed out the sign-in', async () => {
    const r = await get('/site-editor/cc', { cookie: me })
    assert.equal(r.status, 200)
    assert.match(r.body, /Page layout/)
    assert.equal((await get('/site-editor/cc', { cookie: other })).status, 404)
    assert.equal((await get('/site-editor/zz', { cookie: me })).status, 404)
    assert.equal((await get('/site-editor/cc')).status, 307)
  })
  void s
}

async function main() {
  assert.equal(process.env.SITES_OWNER, UID, `run with SITES_OWNER=${UID}`)
  assert.equal(process.env.SKETCH_ART_OWNER, UID, `run with SKETCH_ART_OWNER=${UID}`)
  const dbName = new URL(process.env.DATABASE_URL ?? 'postgresql://x/none').pathname.slice(1)
  assert.ok(/test/.test(dbName) && dbName !== 'forestry', `run against a throwaway database with "test" in its name, not ${dbName}`)
  assert.ok(MEDIA_BUCKET.startsWith('blocktest-') && PIN_BUCKET.startsWith('blocktest-'), 'run with throwaway buckets: MINIO_BUCKET and PORCUPIN_BUCKET starting blocktest-')

  await pureTests()
  await makeBucket(MEDIA_BUCKET)
  await makeBucket(PIN_BUCKET)
  await wipe()
  try {
    const s = await seed()
    const pub = await dbTests(s)
    if (BASE) await httpTests(pub, s)
    else console.log('--   HTTP checks skipped (set CHECK_BASE_URL)')
    await unpublishTests(pub)
  } finally {
    await wipe()
    if (!process.env.KEEP_BUCKETS) {
      await dropBucket(MEDIA_BUCKET)
      await dropBucket(PIN_BUCKET)
    }
  }
  console.log(`\n${passed} checks passed`)
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
