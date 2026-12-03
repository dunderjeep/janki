/**
 * Check of STARCADE on the site (lib/sites/starcade.ts, its route, the
 * middleware's rewrites): paths, the rewrites on the site's domain and in
 * janki, the lockdown, links to /starcade/ on the page, and the route itself
 * over a build put in a throwaway bucket (the manifest decides what exists;
 * gzip when asked; 304 for the same build; HEAD; every other path a 404).
 *
 *   cd app && MINIO_BUCKET=starcadetest-… npx tsx scripts/check-starcade.ts
 *
 * The bucket's name must start with "starcadetest-": the check makes it,
 * and empties and removes it afterwards.
 */
import assert from 'node:assert/strict'
import { gunzipSync, gzipSync } from 'node:zlib'
import { CreateBucketCommand, DeleteBucketCommand, DeleteObjectsCommand, HeadBucketCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3'
import { NextRequest } from 'next/server'
import { GET, HEAD } from '../src/app/api/sites/[site]/starcade/[[...path]]/route'
import { isOpen } from '../src/lib/lockdown'
import { forgetStarcadeManifest, STARCADE_KEY, STARCADE_MANIFEST, starcadePath, starcadeType, type StarcadeManifest } from '../src/lib/sites/starcade'
import { pageCopy } from '../src/lib/sites/web/content'
import { Home } from '../src/lib/sites/web/Home'
import { siteRedirect, siteRewrite, trailingSlashRedirect } from '../src/lib/sites/web/hosts'
import { render } from '../src/lib/sites/web/html/jsx-runtime'
import { parseLayout } from '../src/lib/sites/web/blocks'
import { siteOwnHref } from '../src/lib/sites/web/parse'
import { WEB_SITES, type Where } from '../src/lib/sites/web/where'
import { MEDIA_BUCKET, s3 } from '../src/lib/storage'

let passed = 0
async function step(name: string, run: () => Promise<void> | void) {
  await run()
  passed++
  console.log(`ok   ${name}`)
}

const W: Where = { site: WEB_SITES.cc, base: '/site/cc', onDomain: false }
const D: Where = { site: WEB_SITES.cc, base: '', onDomain: true }
const slot = (key: string) => ({ key, label: key, aspect: '1:1', published: false })

async function pure() {
  await step('paths: the folder is index.html; plain segments only', () => {
    assert.equal(starcadePath(undefined), 'index.html')
    assert.equal(starcadePath([]), 'index.html')
    assert.equal(starcadePath(['index.wasm']), 'index.wasm')
    assert.equal(starcadePath(['classic', 'js', 'wombat', 'main.js']), 'classic/js/wombat/main.js')
    for (const bad of [['..'], ['a', '..', 'b'], ['.env'], ['a/b'], ['a\\b'], ['x..y'], ['%2e%2e'], Array(9).fill('a'), ['']])
      assert.equal(starcadePath(bad), null, bad.join('|'))
    assert.equal(starcadeType('index.wasm'), 'application/wasm')
    assert.equal(starcadeType('x.exe'), null)
  })

  await step('the site domain: /starcade/… to the route, /starcade redirected to its slash, other sites not', () => {
    assert.equal(siteRewrite('cc', '/starcade/'), '/api/sites/cc/starcade')
    assert.equal(siteRewrite('cc', '/starcade/index.wasm'), '/api/sites/cc/starcade/index.wasm')
    assert.equal(siteRewrite('cc', '/starcade/classic/wombat.html'), '/api/sites/cc/starcade/classic/wombat.html')
    assert.equal(siteRedirect('cc', '/starcade'), '/starcade/')
    assert.equal(siteRedirect('cc', '/starcade/'), null)
    for (const p of ['/starcade/../x', '/starcade/.env', '/starcade//x', '/starcadex', '/starcade/a/../b'])
      assert.ok(siteRewrite('cc', p).startsWith('/site/cc/'), p)
    assert.ok(siteRewrite('other', '/starcade/').startsWith('/site/other/'))
    // Next's own trailing-slash redirect is off: the middleware keeps doing it, for all but STARCADE
    assert.equal(siteRedirect('cc', '/writing/x/'), '/writing/x')
    assert.equal(siteRedirect('cc', '/no/'), '/no')
    assert.equal(siteRedirect('cc', '/'), null)
    assert.equal(siteRedirect('cc', '/starcade/classic/'), null)
    assert.equal(trailingSlashRedirect('/next/'), '/next')
    assert.equal(trailingSlashRedirect('/api/sites/cc/copy.json/'), '/api/sites/cc/copy.json')
    assert.equal(trailingSlashRedirect('/site/cc/starcade/'), null)
    assert.equal(trailingSlashRedirect('//'), '/')
  })

  await step('lockdown: the route is open to read, never to write', () => {
    for (const p of ['/api/sites/cc/starcade', '/api/sites/cc/starcade/', '/api/sites/cc/starcade/index.wasm', '/site/cc/starcade/']) assert.ok(isOpen('GET', p), p)
    assert.ok(!isOpen('POST', '/api/sites/cc/starcade/index.html'))
    assert.ok(!isOpen('GET', '/api/sites/xx/starcade/'))
  })

  await step('links: /starcade/ is one of the site’s own; STARCADE is first in Projects, with Play', () => {
    assert.ok(siteOwnHref('/starcade/'))
    for (const bad of ['/starcade', '/starcade/x', '/starcade/../next', '//starcade/']) assert.ok(!siteOwnHref(bad), bad)
    assert.deepEqual((parseLayout([{ id: 'k', type: 'card', title: 'S', link: { href: '/starcade/', text: 'Play' } }])[0] as { link: unknown }).link, { href: '/starcade/', text: 'Play' })
    const page = (w: Where, lang: 'en' | 'no') => render(Home({ d: { w, lang, copy: pageCopy(lang, {}), slot, gallery: [], posts: [], year: 2026 } }))
    const en = page(D, 'en')
    const cards = [...en.matchAll(/<article class="card">.*?<h3>(.*?)<\/h3>/g)].map((m) => m[1])
    assert.equal(cards[0], 'STARCADE')
    assert.match(en, /<a class="card-link" href="\/starcade\/">Play →<\/a>/)
    assert.match(page(W, 'en'), /<a class="card-link" href="\/site\/cc\/starcade\/">Play →<\/a>/)
    assert.match(page(D, 'no'), /<a class="card-link" href="\/starcade\/">Spill →<\/a>/)
    assert.doesNotMatch(en + page(D, 'no'), /Felix|Watson|Crick/)
  })
}

// ── Over a throwaway bucket ────────────────────────────────────────────────

async function emptyBucket() {
  for (;;) {
    const list = await s3.send(new ListObjectsV2Command({ Bucket: MEDIA_BUCKET }))
    if (!list.Contents?.length) break
    await s3.send(new DeleteObjectsCommand({ Bucket: MEDIA_BUCKET, Delete: { Objects: list.Contents.map((o) => ({ Key: o.Key! })) } }))
  }
}

const get = async (path: string, headers: Record<string, string> = {}, head = false) => {
  const segs = path ? path.split('/') : []
  const req = new NextRequest(`http://localhost/api/sites/cc/starcade/${path}`, { headers, method: head ? 'HEAD' : 'GET' })
  const ctx = { params: Promise.resolve({ site: 'cc', path: segs.length ? segs : undefined }) }
  return head ? HEAD(req, ctx) : GET(req, ctx)
}

async function bucket() {
  const BUILD = '0123456789abcdef'
  const html = Buffer.from('<!doctype html><title>STARCADE</title>' + 'x'.repeat(2000))
  const wasm = Buffer.alloc(50_000, 7)
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
  const put = (key: string, body: Buffer) => s3.send(new PutObjectCommand({ Bucket: MEDIA_BUCKET, Key: key, Body: body }))

  await step('nothing published: every path is a 404', async () => {
    forgetStarcadeManifest()
    assert.equal((await get('')).status, 404)
  })

  await put(`${STARCADE_KEY}/${BUILD}/index.html`, html)
  await put(`${STARCADE_KEY}/${BUILD}/index.html.gz`, gzipSync(html))
  await put(`${STARCADE_KEY}/${BUILD}/index.wasm`, wasm)
  await put(`${STARCADE_KEY}/${BUILD}/index.wasm.gz`, gzipSync(wasm))
  await put(`${STARCADE_KEY}/${BUILD}/classic/icon.png`, png)
  await put(`${STARCADE_KEY}/${BUILD}/secret.txt`, Buffer.from('not in the manifest'))
  await put(`${STARCADE_KEY}/other.txt`, Buffer.from('nor this'))
  const manifest: StarcadeManifest = {
    build: BUILD,
    publishedAt: new Date().toISOString(),
    files: {
      'index.html': { type: 'text/html; charset=utf-8', size: html.length, gz: gzipSync(html).length },
      'index.wasm': { type: 'application/wasm', size: wasm.length, gz: gzipSync(wasm).length },
      'classic/icon.png': { type: 'image/png', size: png.length },
    },
  }
  await put(STARCADE_MANIFEST, Buffer.from(JSON.stringify(manifest)))
  forgetStarcadeManifest()

  await step('the folder is index.html, checked each time; gzipped when asked, as is the wasm', async () => {
    const plain = await get('')
    assert.equal(plain.status, 200)
    assert.equal(plain.headers.get('content-type'), 'text/html; charset=utf-8')
    assert.equal(plain.headers.get('cache-control'), 'no-cache')
    assert.equal(plain.headers.get('content-encoding'), null)
    assert.ok(Buffer.from(await plain.arrayBuffer()).equals(html))
    const gz = await get('index.wasm', { 'accept-encoding': 'gzip, br' })
    assert.equal(gz.headers.get('content-encoding'), 'gzip')
    assert.equal(gz.headers.get('content-type'), 'application/wasm')
    assert.equal(gz.headers.get('cache-control'), 'public, max-age=3600')
    assert.equal(gz.headers.get('vary'), 'Accept-Encoding')
    assert.ok(gunzipSync(Buffer.from(await gz.arrayBuffer())).equals(wasm))
  })

  await step('the same build again is a 304; HEAD has the length and no body', async () => {
    const first = await get('classic/icon.png')
    const etag = first.headers.get('etag')!
    assert.equal(etag, `"${BUILD}"`)
    assert.equal((await get('classic/icon.png', { 'if-none-match': etag })).status, 304)
    const head = await get('classic/icon.png', {}, true)
    assert.equal(head.status, 200)
    assert.equal(head.headers.get('content-length'), String(png.length))
    assert.equal((await head.arrayBuffer()).byteLength, 0)
  })

  await step('only what the manifest lists: a file beside it in the bucket, traversal and other sites are 404s', async () => {
    for (const p of ['secret.txt', '../other.txt', 'index.html.gz', 'classic', 'nope.js']) assert.equal((await get(p)).status, 404, p)
    const req = new NextRequest('http://localhost/api/sites/xx/starcade/')
    assert.equal((await GET(req, { params: Promise.resolve({ site: 'xx', path: undefined }) })).status, 404)
  })
}

async function main() {
  assert.ok(MEDIA_BUCKET.startsWith('starcadetest-'), 'run with MINIO_BUCKET=starcadetest-…')
  await pure()
  const there = await s3.send(new HeadBucketCommand({ Bucket: MEDIA_BUCKET })).then(() => true, () => false)
  if (!there) await s3.send(new CreateBucketCommand({ Bucket: MEDIA_BUCKET }))
  try {
    await emptyBucket()
    await bucket()
  } finally {
    await emptyBucket()
    await s3.send(new DeleteBucketCommand({ Bucket: MEDIA_BUCKET }))
  }
  console.log(`\n${passed} checks passed`)
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err)
    process.exit(1)
  },
)
