/**
 * End-to-end check of site copy (lib/sites/SITE-COPY.md), against a
 * throwaway user that is wiped before and after: publish, republish,
 * edit-after-publish, another doc replacing the site's copy, unpublish,
 * unknown sites and no owner, bad site keys, and the endpoint's shape.
 *
 *   cd app && set -a && . ./.env.local && set +a && \
 *     SITES_OWNER=site-copy-check-user-0001 npx tsx scripts/check-site-copy.ts
 *
 * SITES_OWNER must be the throwaway id above (the check refuses anything
 * else). With CHECK_BASE_URL set (a running janki with the same SITES_OWNER),
 * it also checks the HTTP side: the public endpoint and its headers, the same
 * 404 for every failure, and that publishing needs a sign-in. With
 * AUTH_SECRET set as well (that server's), it publishes over HTTP too, as the
 * throwaway user.
 */
import assert from 'node:assert/strict'
import { eq, sql } from 'drizzle-orm'
import { db } from '../src/db'
import { sbWorks } from '../src/db/schema/scatterbrain'
import { sitesPublishedCopy } from '../src/db/schema/sites'
import { createItem, createWork, readBody, saveBody } from '../src/lib/scatterbrain/store'
import { copyFor, listSites, publishable, publishCopy, sitesOfDocs, unpublishCopy, validSite, type SiteCopy } from '../src/lib/sites/copy'

const UID = 'site-copy-check-user-0001'
const SITE = 'tst'
const BASE = process.env.CHECK_BASE_URL?.replace(/\/$/, '')

let passed = 0
async function step(name: string, run: () => Promise<void> | void) {
  await run()
  passed++
  console.log(`ok   ${name}`)
}

/** The example in SITE-COPY.md, with its names made neutral. */
const EXAMPLE = `# Hero
I move data from where it is to where it should be, and build the tools around it: data migration, PostgreSQL and full-stack TypeScript. Based in Oslo.

# About
First paragraph.

Second paragraph.

# What I do
## Data migration
One paragraph.

## PostgreSQL
One paragraph.

# Projects
## janki
One line about it.
- Stack: Next.js · TypeScript · PostgreSQL
- Link: [GitHub](https://github.com/example/janki)
- Slot: cc/project-janki

## Joblowski
One line.
- Stack: Next.js · PostgreSQL / PGlite
- Slot: cc/project-joblowski

# Freelance
## A. Person: web, data and IT help for small teams
### Web
- Personal sites
- eCommerce with Shopify and Stripe

### Data
- Imports

### How it works
1. A short call about what you need
2. A fixed quote, or hourly for small jobs

### Pricing
- Small (~1 hr): $100
- Medium (~day): $400
- Large: email
`

/** The endpoint's body, exactly as SITE-COPY.md lays it out. */
function validateCopy(c: SiteCopy, site: string) {
  assert.deepEqual(Object.keys(c), ['version', 'site', 'rev', 'publishedAt', 'title', 'markdown'])
  assert.equal(c.version, 1)
  assert.equal(c.site, site)
  assert.ok(Number.isInteger(c.rev) && c.rev >= 1)
  assert.ok(!Number.isNaN(Date.parse(c.publishedAt)) && c.publishedAt.endsWith('Z'))
  assert.equal(typeof c.title, 'string')
  assert.equal(typeof c.markdown, 'string')
}

async function wipe() {
  await db.delete(sitesPublishedCopy).where(eq(sitesPublishedCopy.ownerUid, UID))
  await db.delete(sbWorks).where(eq(sbWorks.ownerUid, UID))
}

async function main() {
  assert.equal(process.env.SITES_OWNER, UID, `run with SITES_OWNER=${UID}`)
  await wipe()
  try {
    // ── Pure pieces ──
    await step('site keys: [a-z0-9-]{1,32} and nothing else', () => {
      for (const ok of ['cc', 'locazoa', 'a', '0', 'my-site', '-', 'x'.repeat(32)]) assert.ok(validSite(ok), ok)
      for (const bad of ['', 'CC', 'c c', 'cc/x', '../cc', 'cc.json', 'cc%2f', 'x'.repeat(33), 'æ', 'cc\n', ' cc', 'cc_x', null, 1]) {
        assert.ok(!validSite(bad), String(bad))
      }
    })

    await step('published Markdown leaves out Org-only lines and plain-ends lines', () => {
      assert.equal(publishable('# A\r\n<!--org :PROPERTIES: -->\r\ntext\r\n'), '# A\ntext\n')
      assert.equal(publishable(EXAMPLE), EXAMPLE, 'the contract example is untouched')
    })

    // ── A project's docs work, as Next makes it ──
    const work = (await createWork(UID, { title: 'Website', kind: 'docs' })).id
    const doc = (await createItem(UID, work, { kind: 'note', title: 'Site copy' })).id
    const other = (await createItem(UID, work, { kind: 'note', title: 'Site copy, take two' })).id

    await step('the contract Markdown round-trips through Scatterbrain\'s store byte for byte', async () => {
      await saveBody(UID, doc, { markdown: EXAMPLE })
      assert.equal((await readBody(UID, doc)).markdown, EXAMPLE)
    })

    let firstAt = ''
    await step('publish: rev 1, served exactly', async () => {
      assert.equal(await copyFor(SITE), null, 'nothing before publishing')
      const pub = await publishCopy(UID, SITE, doc)
      assert.equal(pub.site, SITE)
      assert.equal(pub.rev, 1)
      firstAt = pub.publishedAt
      const c = (await copyFor(SITE))!
      validateCopy(c, SITE)
      assert.deepEqual(c, { version: 1, site: SITE, rev: 1, publishedAt: firstAt, title: 'Site copy', markdown: EXAMPLE })
      assert.deepEqual((await sitesOfDocs(UID, [doc, other])).get(doc), [{ site: SITE, rev: 1, publishedAt: firstAt }])
      assert.equal((await sitesOfDocs(UID, [doc, other])).get(other), undefined)
    })

    await step('editing after publishing changes nothing served', async () => {
      await saveBody(UID, doc, { markdown: EXAMPLE.replace('Based in Oslo.', 'Based in Bergen.') })
      const c = (await copyFor(SITE))!
      assert.equal(c.rev, 1)
      assert.equal(c.markdown, EXAMPLE)
    })

    await step('republish: rev 2 with the new text', async () => {
      const pub = await publishCopy(UID, SITE, doc)
      assert.equal(pub.rev, 2)
      const c = (await copyFor(SITE))!
      validateCopy(c, SITE)
      assert.equal(c.rev, 2)
      assert.ok(c.markdown.includes('Based in Bergen.'))
      const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM sites.published_copy WHERE owner_uid = ${UID} AND site = ${SITE} AND rev = 1 AND markdown = ${EXAMPLE}`)).rows as { n: number }[]
      assert.equal(n, 1, 'rev 1 is still there, unchanged')
    })

    await step('publishing another doc to the same site replaces its copy (rev 3)', async () => {
      await saveBody(UID, other, { markdown: '# Hero\nSomething else entirely.\n' })
      const pub = await publishCopy(UID, SITE, other)
      assert.equal(pub.rev, 3)
      const c = (await copyFor(SITE))!
      assert.equal(c.title, 'Site copy, take two')
      assert.equal(c.markdown, '# Hero\nSomething else entirely.\n')
      const on = await sitesOfDocs(UID, [doc, other])
      assert.equal(on.get(doc), undefined, 'the first doc no longer shows as published')
      assert.equal(on.get(other)?.[0].rev, 3)
      const sites = await listSites(UID)
      assert.deepEqual(sites.map((s) => [s.site, s.current?.rev, s.current?.docId]), [[SITE, 3, other]])
    })

    await step('one doc can be the copy of two sites; sites are separate', async () => {
      const pub = await publishCopy(UID, 'tst-two', doc)
      assert.equal(pub.rev, 1)
      assert.equal((await copyFor('tst-two'))!.title, 'Site copy')
      assert.equal((await copyFor(SITE))!.rev, 3)
      await unpublishCopy(UID, 'tst-two')
    })

    await step('unpublish: the site gets nothing (no older rev comes back); republishing goes on from rev 4', async () => {
      const r = await unpublishCopy(UID, SITE)
      assert.equal(r.withdrawn, 3)
      assert.equal(await copyFor(SITE), null)
      assert.equal((await sitesOfDocs(UID, [doc, other])).size, 0)
      assert.equal((await listSites(UID)).find((s) => s.site === SITE)?.current, null)
      assert.equal((await unpublishCopy(UID, SITE)).withdrawn, 0, 'unpublishing twice is fine')
      const again = await publishCopy(UID, SITE, doc)
      assert.equal(again.rev, 4)
      assert.equal((await copyFor(SITE))!.rev, 4)
    })

    await step('refusals: bad site keys, empty docs, other people\'s docs', async () => {
      for (const bad of ['', 'CC', '../tst', 'tst/x', 'x'.repeat(33), undefined]) {
        await assert.rejects(publishCopy(UID, bad, doc), /site key/, String(bad))
        await assert.rejects(unpublishCopy(UID, bad), /site key/, String(bad))
      }
      const empty = (await createItem(UID, work, { kind: 'note', title: 'Empty' })).id
      await saveBody(UID, empty, { markdown: '  \n\n' })
      await assert.rejects(publishCopy(UID, SITE, empty), /empty/)
      await assert.rejects(publishCopy('someone-else', SITE, doc), /No such doc/)
      await assert.rejects(publishCopy(UID, SITE, 'nosuchdoc'), /No such doc/)
      await assert.rejects(publishCopy(UID, SITE, undefined), /Which doc/)
      assert.equal((await copyFor(SITE))!.rev, 4, 'nothing refused was published')
    })

    await step('nothing for other owners, unknown sites, bad keys, or with no owner', async () => {
      assert.ok(await copyFor(SITE))
      assert.equal(await copyFor(SITE, 'someone-else'), null)
      assert.equal(await copyFor('nosuchsite'), null)
      assert.equal(await copyFor('../tst'), null)
      assert.equal(await copyFor('TST'), null)
      const keep = process.env.SKETCH_ART_OWNER
      process.env.SITES_OWNER = ''
      process.env.SKETCH_ART_OWNER = ''
      assert.equal(await copyFor(SITE), null)
      process.env.SKETCH_ART_OWNER = UID
      assert.equal((await copyFor(SITE))?.rev, 4, 'SKETCH_ART_OWNER is the fallback')
      process.env.SKETCH_ART_OWNER = keep
      process.env.SITES_OWNER = UID
    })

    await step('the copy outlives its doc (it is frozen)', async () => {
      const gone = (await createWork(UID, { title: 'Gone', kind: 'docs' })).id
      const d = (await createItem(UID, gone, { kind: 'note', title: 'Short-lived' })).id
      await saveBody(UID, d, { markdown: '# Hero\nStill here.\n' })
      await publishCopy(UID, 'tst-gone', d)
      await db.delete(sbWorks).where(eq(sbWorks.id, gone))
      assert.equal((await copyFor('tst-gone'))!.markdown, '# Hero\nStill here.\n')
      await unpublishCopy(UID, 'tst-gone')
    })

    // ── Over HTTP ──
    if (BASE) {
      await step(`HTTP: ${BASE}/api/sites/${SITE}/copy.json, no sign-in, with its headers`, async () => {
        const r = await fetch(`${BASE}/api/sites/${SITE}/copy.json`)
        assert.equal(r.status, 200)
        assert.match(r.headers.get('content-type')!, /^application\/json/)
        assert.match(r.headers.get('cache-control')!, /max-age=60/)
        assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
        const c = (await r.json()) as SiteCopy
        validateCopy(c, SITE)
        assert.deepEqual(c, await copyFor(SITE))
      })

      await step('HTTP: every failure is the same 404', async () => {
        const ref = await fetch(`${BASE}/api/sites/nosuchsite/copy.json`)
        assert.equal(ref.status, 404)
        const refBody = await ref.text()
        const refHeaders = [ref.headers.get('content-type'), ref.headers.get('cache-control'), ref.headers.get('x-content-type-options')]
        assert.equal(refHeaders[2], 'nosniff')
        await unpublishCopy(UID, 'tst-two')
        for (const t of ['tst-two', 'TST', 'x'.repeat(33), 'tst%2f..', 'tst%00', 'tst.json', 'tst%20']) {
          const r: Response = await fetch(`${BASE}/api/sites/${t}/copy.json`, { redirect: 'manual' })
          assert.equal(r.status, 404, `${t} → ${r.status}`)
          assert.equal(await r.text(), refBody, t)
          assert.deepEqual([r.headers.get('content-type'), r.headers.get('cache-control'), r.headers.get('x-content-type-options')], refHeaders, t)
        }
        for (const t of ['../../etc/passwd', '%2e%2e/%2e%2e/etc/passwd', '..%2f..%2fpackage.json', `${SITE}%2fcopy.json`]) {
          const r = await fetch(`${BASE}/api/sites/${t}`, { redirect: 'manual' })
          assert.notEqual(r.status, 200, t)
          const text = await r.text()
          assert.ok(!text.includes('root:x:') && !text.includes('"dependencies"') && !text.includes('"markdown"'), `${t} leaked something`)
        }
        assert.equal((await fetch(`${BASE}/api/sites/${SITE}/copy`)).status, 404, 'only copy.json')
        assert.ok([404, 405].includes((await fetch(`${BASE}/api/sites/${SITE}/copy.json`, { method: 'POST' })).status), 'read only')
      })

      await step('HTTP: publishing, unpublishing and listing need a sign-in', async () => {
        for (const [method, p, body] of [
          ['GET', '/api/sites', undefined],
          ['POST', `/api/sites/${SITE}/publish`, JSON.stringify({ doc })],
          ['DELETE', `/api/sites/${SITE}/publish`, undefined],
          ['GET', `/api/gtd/docs?place=life&project=x`, undefined],
        ] as const) {
          const r: Response = await fetch(`${BASE}${p}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body })
          assert.equal(r.status, 401, `${method} ${p}`)
        }
        assert.equal((await copyFor(SITE))!.rev, 4, 'still there')
      })

      if (process.env.AUTH_SECRET) {
        const { encode } = await import('../../node_modules/next-auth/node_modules/@auth/core/jwt.js' as string)
        const token = await encode({ token: { sub: UID, name: 'Copy Tester', email: 'copy-tester@example.invalid' }, secret: process.env.AUTH_SECRET, salt: 'authjs.session-token' })
        const as = (method: string, p: string, body?: unknown) =>
          fetch(`${BASE}${p}`, {
            method,
            headers: { Cookie: `authjs.session-token=${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
            body: body ? JSON.stringify(body) : undefined,
          })
        await step('HTTP: signed in, publish → rev 5, a bad key is a 400, unpublish → 404', async () => {
          const r = await as('POST', `/api/sites/${SITE}/publish`, { doc })
          assert.equal(r.status, 200)
          assert.equal(((await r.json()) as { rev: number }).rev, 5)
          assert.equal(((await (await fetch(`${BASE}/api/sites/${SITE}/copy.json`)).json()) as SiteCopy).rev, 5)
          const bad = await as('POST', '/api/sites/Bad_Key/publish', { doc })
          assert.equal(bad.status, 400)
          assert.match(((await bad.json()) as { error: string }).error, /site key/)
          const list = (await (await as('GET', '/api/sites')).json()) as { sites: { site: string }[] }
          assert.ok(list.sites.some((s) => s.site === SITE))
          assert.equal((await as('DELETE', `/api/sites/${SITE}/publish`)).status, 200)
          assert.equal((await fetch(`${BASE}/api/sites/${SITE}/copy.json`)).status, 404)
        })
      } else console.log('--   signed-in HTTP checks skipped (set AUTH_SECRET to the server\'s)')
    } else console.log('--   HTTP checks skipped (set CHECK_BASE_URL to run them)')

    console.log(`\n${passed} checks passed.`)
  } finally {
    await wipe()
    const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM sites.published_copy WHERE owner_uid = ${UID}`)).rows as { n: number }[]
    assert.equal(n, 0)
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
