/**
 * Check of the websites janki serves itself (lib/sites/web): the site's copy
 * parser and post Markdown (ported with cliffordcoulter.com's own tests), the
 * HTML runtime's escaping, the owner's section edits (byte-exact outside the
 * section, stale versions refused), SITE_HOSTS rewriting, and the pages built
 * from a throwaway user's published copy, art, pins and posts. The user is
 * wiped before and after.
 *
 *   cd app && DATABASE_URL=postgresql://…/a_throwaway_test_db \
 *     SITES_OWNER=site-web-check-user-0001 SKETCH_ART_OWNER=site-web-check-user-0001 \
 *     npx tsx scripts/check-site-web.ts
 *
 * Both owners must be the throwaway id above, and the database's name must
 * have "test" in it (the check refuses anything else). With CHECK_BASE_URL set
 * (a janki running on the same database and owners, with SITE_HOSTS naming
 * cliffordcoulter.com) it also checks over HTTP: the pages for visitors, the
 * Host rewrite and the 404 wall on a site's domain, and, with AUTH_SECRET set
 * as well (that server's), the owner's bar, Draft, Edit and Publish.
 */
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { db } from '../src/db'
import { porcupinPins } from '../src/db/schema/porcupin'
import { sbWorks } from '../src/db/schema/scatterbrain'
import { sitesPublishedCopy, sitesPublishedPins, sitesPublishedWriting, sitesPublishedWritingFiles } from '../src/db/schema/sites'
import { sketchDrawings, sketchGallery, sketchPublished, sketchRevisions, sketchSlots } from '../src/db/schema/sketch'
import { createItem, createWork, readBody, saveBody } from '../src/lib/scatterbrain/store'
import { publishCopy, unpublishCopy } from '../src/lib/sites/copy'
import { publishWriting } from '../src/lib/sites/writing'
import { publish, upsertSlot, drawForSlot } from '../src/lib/sketch/art'
import { getDrawing, saveDrawing } from '../src/lib/sketch/store'
import { copyFileProblem, parseCopy, parseInline, plainText, sitePostHref } from '../src/lib/sites/web/parse'
import { excerpt, parsePost } from '../src/lib/sites/web/markdown'
import { escapeHtml, jsx, raw, render } from '../src/lib/sites/web/html/jsx-runtime'
import { parseKey, replaceSection, sectionText, SectionError } from '../src/lib/sites/web/sections'
import { hostName, parseSiteHosts, siteRewrite } from '../src/lib/sites/web/hosts'
import { Markdown } from '../src/lib/sites/web/Post'
import { Home } from '../src/lib/sites/web/Home'
import { pageCopy } from '../src/lib/sites/web/content'
import { sectionForEdit, saveSection, versionOf } from '../src/lib/sites/web/cms'
import { WEB_SITES, type Where } from '../src/lib/sites/web/where'
import type { PostImage } from '../src/lib/sites/web/checks.mjs'

const UID = 'site-web-check-user-0001'
const BASE = process.env.CHECK_BASE_URL?.replace(/\/$/, '')

let passed = 0
async function step(name: string, run: () => Promise<void> | void) {
  await run()
  passed++
  console.log(`ok   ${name}`)
}

// ── The site's own parser tests, from cliffordcoulter.com's tests/parse.test.ts ──

// The contract's example doc, word for word.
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
- Link: [GitHub](https://github.com/dunderjeep/janki)
- Slot: cc/project-janki

## Joblowski
One line.
- Stack: Next.js · PostgreSQL / PGlite
- Slot: cc/project-joblowski

# Freelance
## Clifford Coulter: web, data and IT help for small teams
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

async function parserTests() {
  await step('copy parser: the contract example parses into every section, with no warnings', () => {
    const { copy, warnings } = parseCopy(EXAMPLE)
    assert.deepEqual(warnings, [])
    assert.deepEqual(copy.hero, {
      lede: ['I move data from where it is to where it should be, and build the tools around it: data migration, PostgreSQL and full-stack TypeScript. Based in Oslo.'],
    })
    assert.deepEqual(copy.about, [['First paragraph.'], ['Second paragraph.']])
    assert.deepEqual(copy.skills, [
      { title: ['Data migration'], body: ['One paragraph.'] },
      { title: ['PostgreSQL'], body: ['One paragraph.'] },
    ])
    assert.deepEqual(copy.projects, [
      {
        slot: 'cc/project-janki',
        name: ['janki'],
        line: ['One line about it.'],
        stack: ['Next.js · TypeScript · PostgreSQL'],
        link: { href: 'https://github.com/dunderjeep/janki', text: ['GitHub'] },
      },
      { slot: 'cc/project-joblowski', name: ['Joblowski'], line: ['One line.'], stack: ['Next.js · PostgreSQL / PGlite'] },
    ])
    assert.deepEqual(copy.pitch, {
      headline: ['Clifford Coulter: web, data and IT help for small teams'],
      offers: [
        { title: ['Web'], items: [['Personal sites'], ['eCommerce with Shopify and Stripe']] },
        { title: ['Data'], items: [['Imports']] },
      ],
      how: [['A short call about what you need'], ['A fixed quote, or hourly for small jobs']],
      pricing: [
        { size: ['Small'], note: ['~1 hr'], price: ['$100'] },
        { size: ['Medium'], note: ['~day'], price: ['$400'] },
        { size: ['Large'], note: [], price: ['email'] },
      ],
    })
  })

  await step('copy parser: missing sections are left out; an empty one warns', () => {
    const { copy, warnings } = parseCopy('# About\nOnly this.\n')
    assert.deepEqual(warnings, [])
    assert.deepEqual(Object.keys(copy), ['about'])
    assert.deepEqual(parseCopy('').copy, {})
    const e = parseCopy('# Hero\n\n# About\nHi.\n')
    assert.deepEqual(Object.keys(e.copy), ['about'])
    assert.equal(e.warnings.length, 1)
    assert.match(e.warnings[0], /Hero.*empty/)
  })

  await step('copy parser: unknown sections and stray text warn and are ignored', () => {
    const { copy, warnings } = parseCopy('A title line\n\n# Notes\nprivate stuff\n# hero\nHello.\n# About\nA.\n# ABOUT\nB.\n')
    assert.deepEqual(copy, { hero: { lede: ['Hello.'] }, about: [['A.']] })
    assert.equal(warnings.length, 3)
    assert.match(warnings[0], /before the first # section/)
    assert.match(warnings[1], /unknown section "# Notes"/)
    assert.match(warnings[2], /appears twice/)
  })

  await step('copy parser: javascript:, data: and relative links are dropped, their text kept', () => {
    const warnings: string[] = []
    const r = parseInline('Click [here](javascript:alert(1)) or [mail](mailto:a@b.c).', (w) => warnings.push(w))
    assert.deepEqual(r, ['Click here or ', { href: 'mailto:a@b.c', c: ['mail'] }, '.'])
    assert.equal(warnings.length, 1)
    const p = parseCopy('# Projects\n## Evil\nLine.\n- Link: [x](javascript:alert(1))\n')
    assert.equal(p.copy.projects?.[0].link, undefined)
    assert.deepEqual(parseInline('[a](data:text/html,hi) [b](/cv.pdf)'), ['a b'])
  })

  await step("copy parser: a card's Link may be a post on the site, /writing/<slug> or /no/writing/<slug>, nothing else", () => {
    const card = (link: string) => parseCopy(`# Projects\n## A\nLine.\n- Link: ${link}\n`)
    const ok = card('[Read the **story**](/writing/janki-2026)')
    assert.deepEqual(ok.warnings, [])
    assert.deepEqual(ok.copy.projects?.[0].link, { href: '/writing/janki-2026', text: ['Read the ', { b: ['story'] }] })
    assert.equal(card('[Les](/no/writing/om-janki)').copy.projects?.[0].link?.href, '/no/writing/om-janki')
    assert.deepEqual(card('[](/writing/x)').copy.projects?.[0].link, { href: '/writing/x', text: ['/writing/x'] })
    assert.ok(sitePostHref('/writing/' + 'a'.repeat(60)))
    for (const bad of [
      '//evil.com', '/writing/../x', '/writing/..', 'javascript:alert(1)', '/next', '/writing/', '/writing/A', '/writing/a b', '/writing/a/b',
      '/writing/a?x=1', '/writing/a#top', '/writing/a/', '/en/writing/a', '/no/no/writing/a', 'writing/a', '/writing/' + 'a'.repeat(61), '/WRITING/a',
      '/writing/%2e%2e', '\\writing\\a', '/site/cc/writing/a',
    ]) {
      assert.equal(sitePostHref(bad), false, bad)
      const r = card(`[x](${bad})`)
      assert.equal(r.copy.projects?.[0].link, undefined, bad)
      assert.ok(r.warnings.length > 0, `warned about ${bad}`)
    }
    // only a card's Link: a site path in running text is still dropped
    assert.deepEqual(parseInline('See [this](/writing/x).'), ['See this.'])
    // and only the one link: text around it is not a Link
    assert.equal(card('[x](/writing/a) and more').copy.projects?.[0].link, undefined)
  })

  await step('copy parser: projects without Link, default slots, malformed items', () => {
    const { copy, warnings } = parseCopy('# Projects\n## Specify migration kit\nAudits extracts.\n- Stack: Python\n')
    assert.deepEqual(warnings, [])
    assert.deepEqual(copy.projects, [{ slot: 'cc/project-specify-migration-kit', name: ['Specify migration kit'], line: ['Audits extracts.'], stack: ['Python'] }])
    const bad = parseCopy(['# Projects', '## A', '- Colour: red', '- Link: github.com/x', '- Slot: ../../etc', '# Freelance', '## Head', '### Pricing', '- Small $100', '- Big (lots): $1000', '### Empty column', 'just a paragraph'].join('\n'))
    assert.deepEqual(bad.copy.projects, [{ slot: 'cc/project-a', name: ['A'], line: [] }])
    assert.deepEqual(bad.copy.pitch, { headline: ['Head'], pricing: [{ size: ['Big'], note: ['lots'], price: ['$1000'] }] })
    const all = bad.warnings.join('\n')
    for (const re of [/Colour/, /Link must be one Markdown link/, /Slot "..\/..\/etc"/, /no paragraph/, /Small \$100/, /Empty column.*ignored paragraph/, /Empty column: no list items/]) assert.match(all, re)
  })

  await step('copy parser: inline nesting; HTML stays text; lines join; CRLF; never throws', () => {
    assert.deepEqual(parseInline('a **b *c* d** *e [f](https://x.y)*'), ['a ', { b: ['b ', { i: ['c'] }, ' d'] }, ' ', { i: ['e ', { href: 'https://x.y', c: ['f'] }] }])
    assert.deepEqual(parseInline('2 * 3 * 4, **unclosed, \\*escaped\\*'), ['2 * 3 * 4, **unclosed, *escaped*'])
    assert.deepEqual(parseInline('<script>alert(1)</script>'), ['<script>alert(1)</script>'])
    assert.equal(plainText(parseInline('**[GitHub](https://github.com)**')), 'GitHub')
    const { copy } = parseCopy('# About\r\nOne\r\ntwo.\r\n\r\nThree.\r\n# Freelance\r\n## H\r\n### Web\r\n- Sites\r\n  and shops\r\n')
    assert.deepEqual(copy.about, [['One two.'], ['Three.']])
    assert.deepEqual(copy.pitch?.offers, [{ title: ['Web'], items: [['Sites and shops']] }])
    for (const junk of ['#', '# ', '##\n###\n- \n1.', '[[[]]](((', '****', '*', '# Projects\n##  \n- Link:', '# Freelance\n## \n### \n- x']) assert.doesNotThrow(() => parseCopy(junk))
    assert.deepEqual(parseCopy(undefined as unknown as string).copy, {})
    assert.equal(copyFileProblem({ version: 1, site: 'cc', rev: 1, publishedAt: '', markdown: '' }, 'cc'), null)
  })

  await step("copy parser: a Norwegian doc (cc-no): Norwegian headings and keys, the site's cc/ slots", () => {
    const { copy, warnings } = parseCopy(
      '# Intro\nHei.\n\n# Om meg\nFørste avsnitt.\n\n# Dette gjør jeg\n## PostgreSQL\nEtt avsnitt.\n\n# Prosjekter\n## Specify-migreringsverktøy\nÉn linje.\n- Teknologi: SQL\n- Lenke: [GitHub](https://github.com/dunderjeep)\n- Plass: cc/project-specify\n\n## janki\nEn linje.\n\n# Frilans\n## Hjelp for små team\n### Nett\n- Nettsider\n\n### Slik fungerer det\n1. En samtale\n\n### Priser\n- Liten (~1 t): $100\n- Stor: e-post\n',
      'cc-no',
    )
    assert.deepEqual(warnings, [])
    assert.equal(plainText(copy.hero!.lede), 'Hei.')
    const [specify, janki] = copy.projects!
    assert.equal(specify.slot, 'cc/project-specify')
    assert.equal(specify.link!.href, 'https://github.com/dunderjeep')
    assert.equal(janki.slot, 'cc/project-janki')
    assert.equal(copy.pitch!.how!.length, 1)
    assert.equal(plainText(copy.pitch!.pricing![1].price), 'e-post')
  })

  // ── tests/markdown.test.ts, rendered by janki's HTML runtime instead of React ──
  const img = (n: number): PostImage => ({ n, file: `writing/p.r1.${n}.jpg`, width: 800, height: 600, alt: `Image ${n}`, caption: n === 1 ? 'A caption' : '' })
  const w: Where = { site: WEB_SITES.cc, base: '', onDomain: true }
  const html = (md: string, images: PostImage[] = [], title = '') =>
    render(Markdown({ tree: parsePost(md, images.map((i) => i.n), title), ctx: { w, site: 'cc', images } }))

  await step('post Markdown: raw HTML stays text; links only http(s)/mailto', () => {
    const out = html('<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\n<a href="javascript:x">y</a>\n\n```\n<script>in code</script>\n```')
    assert.doesNotMatch(out, /<script|<img|<a /i)
    assert.match(out, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
    assert.match(out, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/)
    assert.match(out, /<pre><code>&lt;script&gt;in code&lt;\/script&gt;<\/code><\/pre>/)
    const links = html('[a](https://x.y) [b](mailto:a@b.c) [c](javascript:alert(1)) [d](JaVaScRiPt:alert(1)) [e](data:text/html,hi) [f](/rel) [g](vbscript:x) [h](http://ok.example)')
    assert.deepEqual([...links.matchAll(/href="([^"]*)"/g)].map((m) => m[1]), ['https://x.y', 'mailto:a@b.c', 'http://ok.example'])
    assert.doesNotMatch(links, /javascript|data:|vbscript/i)
  })

  await step('post Markdown: image:N placement, unplaced images after, outside images never loaded', () => {
    const tree = parsePost('Before.\n\n![x](image:2)\n\nAfter.', [1, 2, 3])
    assert.deepEqual(tree.blocks, [{ t: 'p', c: ['Before.'] }, { t: 'img', n: 2 }, { t: 'p', c: ['After.'] }])
    assert.deepEqual(tree.after, [1, 3])
    const out = html('Before.\n\n![x](image:2)\n\nAfter.', [img(1), img(2), img(3)])
    assert.deepEqual([...out.matchAll(/src="([^"]*)"/g)].map((m) => m[1]), ['/writing/_files/cc/writing/p.r1.2.jpg', '/writing/_files/cc/writing/p.r1.1.jpg', '/writing/_files/cc/writing/p.r1.3.jpg'])
    assert.match(out, /width="800" height="600" alt="Image 2"/)
    assert.match(out, /<figcaption>A caption<\/figcaption>/)
    const outside = parsePost('![t](https://evil.example/pixel.gif) ![n](image:9) ![z](image:0) ![j](javascript:alert(1))', [1])
    assert.deepEqual(outside.blocks, [])
    assert.equal(outside.warnings.length, 4)
    assert.doesNotMatch(html('![t](https://evil.example/pixel.gif)'), /evil/)
    const split = parsePost('One ![a](image:1) two ![b](image:1)', [1])
    assert.deepEqual(split.blocks, [{ t: 'p', c: ['One'] }, { t: 'img', n: 1 }, { t: 'p', c: ['two'] }])
  })

  await step('post Markdown: blocks, a leading title heading dropped, excerpt, never throws', () => {
    const tree = parsePost('# Code gardening\n\nIntro **bold** and `x < y`.\n\n# Part\n## Sub\n#### Deep\n\n- a\n- b\n  more\n\n1. one\n2. two\n\n> quoted *it*\n> on\n\n---\n\n```\nlet a = 1\n\nlet b = 2\n```', [], 'Code gardening')
    assert.deepEqual(tree.blocks, [
      { t: 'p', c: ['Intro ', { b: ['bold'] }, ' and ', { code: 'x < y' }, '.'] },
      { t: 'h', level: 2, c: ['Part'] },
      { t: 'h', level: 3, c: ['Sub'] },
      { t: 'h', level: 4, c: ['Deep'] },
      { t: 'ul', items: [['a'], ['b more']] },
      { t: 'ol', items: [['one'], ['two']] },
      { t: 'quote', blocks: [{ t: 'p', c: ['quoted ', { i: ['it'] }, ' on'] }] },
      { t: 'hr' },
      { t: 'code', text: 'let a = 1\n\nlet b = 2' },
    ])
    assert.match(html('# Not the title\nText'), /^<h2>Not the title<\/h2><p>Text<\/p>$/)
    const e = excerpt(parsePost('## Head\n\n' + 'word '.repeat(60) + '\n\nNext.'), 50)
    assert.ok(e.length <= 50 && /^word word .*…$/.test(e))
    for (const junk of ['', '```', '>', '> > >', '![', '![](', '![a](image:)', '- ', '1.', '#', '`', '``', '\\', '***', '[[[]]]((('])
      assert.doesNotThrow(() => html(junk, [img(1)]))
  })
}

// ── Pure pieces of janki's own ──────────────────────────────────────────────

async function pureTests() {
  await step('HTML runtime: text and attributes escaped, no event handlers, raw only where asked', () => {
    assert.equal(render(jsx('p', { title: '"><script>', children: ['<b>&', 1, null, false, ['x']] })), '<p title="&quot;&gt;&lt;script&gt;">&lt;b&gt;&amp;1x</p>')
    assert.equal(render(jsx('img', { src: 'a.png', alt: "it's" })), '<img src="a.png" alt="it&#39;s">')
    assert.throws(() => jsx('a', { onclick: 'x' }), /not allowed/)
    assert.throws(() => jsx('a', { 'x"y': 1 }), /not allowed/)
    assert.throws(() => jsx('script', { children: 'alert(1)' }), /raw/)
    assert.equal(render(jsx('style', { children: raw('a>b{}') })), '<style>a>b{}</style>')
    assert.equal(render(jsx('div', { style: { aspectRatio: '4 / 5', WebkitMaskImage: 'url("x")' } })), '<div style="aspect-ratio:4 / 5;-webkit-mask-image:url(&quot;x&quot;)"></div>')
    assert.equal(escapeHtml(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;')
  })

  await step('XSS in published copy is rendered inert on the page', () => {
    const md = '# Hero\n<script>alert(1)</script> **<img src=x onerror=alert(2)>** [x](javascript:alert(3)) [ok](https://ok.example/"onmouseover="alert(4))\n\n# About\n<iframe src="https://evil.example"></iframe>\n'
    const w: Where = { site: WEB_SITES.cc, base: '/site/cc', onDomain: false }
    const slot = (key: string) => ({ key, label: key, aspect: '1:1', published: false })
    const out = render(Home({ d: { w, lang: 'en', copy: pageCopy('en', parseCopy(md).copy), slot, gallery: [], posts: [], year: 2026 } }))
    // the tags are text, never elements; no attribute can be opened from inside a value
    assert.doesNotMatch(out, /<script|<img|<iframe|javascript:|onmouseover="/i)
    assert.ok(!/<[^>]*\sonerror=/i.test(out), 'no onerror attribute on any element')
    assert.match(out, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
    assert.match(out, /href="https:\/\/ok\.example\/&quot;onmouseover=&quot;alert\(4\)"/)
  })

  await step("project cards: a site post link works in janki (/site/cc/...) and on the domain (/...); no link is coming soon", () => {
    const md = '# Projects\n## A\nLine A.\n- Link: [Read](/writing/post-a)\n\n## B\nLine B.\n- Link: [Les](/no/writing/innlegg-b)\n\n## C\nLine C.\n\n## D\nLine D.\n- Link: [GitHub](https://github.com/dunderjeep)\n'
    const slot = (key: string) => ({ key, label: key, aspect: '1:1', published: false })
    const page = (w: Where) => render(Home({ d: { w, lang: 'en', copy: pageCopy('en', parseCopy(md).copy), slot, gallery: [], posts: [], year: 2026 } }))
    const links = (out: string) => [...out.matchAll(/<a class="card-link" href="([^"]*)"/g)].map((m) => m[1])
    const inJanki = page({ site: WEB_SITES.cc, base: '/site/cc', onDomain: false })
    assert.deepEqual(links(inJanki), ['/site/cc/writing/post-a', '/site/cc/no/writing/innlegg-b', 'https://github.com/dunderjeep'])
    assert.deepEqual(links(page({ site: WEB_SITES.cc, base: '', onDomain: true })), ['/writing/post-a', '/no/writing/innlegg-b', 'https://github.com/dunderjeep'])
    assert.equal(inJanki.match(/class="hand soon"/g)?.length, 1)
    // a link that got past the parser some other way is not rendered
    const copy = pageCopy('en', parseCopy(md).copy)
    copy.projects[0] = { ...copy.projects[0], link: { href: '//evil.com', text: 'x' } }
    const forged = render(Home({ d: { w: { site: WEB_SITES.cc, base: '', onDomain: true }, lang: 'en', copy, slot, gallery: [], posts: [], year: 2026 } }))
    assert.doesNotMatch(forged, /evil\.com/)
  })

  await step('SITE_HOSTS: pairs parsed, ports and case ignored, junk left out', () => {
    const h = parseSiteHosts(' cliffordcoulter.com=cc, WWW.cliffordcoulter.com=cc ,bad host=cc,x.com=CC!,y.com,z.com=cc=1,blackriver.studio=cc')
    assert.deepEqual([...h], [['cliffordcoulter.com', 'cc'], ['www.cliffordcoulter.com', 'cc'], ['blackriver.studio', 'cc']])
    assert.equal(parseSiteHosts(undefined).size, 0)
    assert.equal(hostName('CliffordCoulter.com:443'), 'cliffordcoulter.com')
    assert.equal(hostName('cliffordcoulter.com.'), 'cliffordcoulter.com')
  })

  await step("a site's domain: pages and files rewritten, everything else to the site's 404", () => {
    assert.equal(siteRewrite('cc', '/'), '/site/cc')
    assert.equal(siteRewrite('cc', '/no'), '/site/cc/no')
    assert.equal(siteRewrite('cc', '/writing/code-gardening'), '/site/cc/writing/code-gardening')
    assert.equal(siteRewrite('cc', '/no/writing/kodehagen'), '/site/cc/no/writing/kodehagen')
    assert.equal(siteRewrite('cc', '/site.css'), '/site/cc/site.css')
    assert.equal(siteRewrite('cc', '/art/cc/hero.r3.svg'), '/api/sketch/art/files/cc/hero.r3.svg')
    assert.equal(siteRewrite('cc', '/art/gallery/p_abc.r1.jpg'), '/api/sketch/art/files/gallery/p_abc.r1.jpg')
    assert.equal(siteRewrite('cc', '/writing/_files/cc-no/writing/k.r1.1.jpg'), '/api/sites/cc-no/files/writing/k.r1.1.jpg')
    // another site's images, deeper paths and janki itself all land on the site's pages (its 404)
    for (const p of ['/writing/_files/locazoa/writing/x.r1.1.jpg', '/art/a/b/c', '/next', '/api/gtd/tasks', '/login', '/api/scatterbrain/works', '/_next/static/x.js', '/site/cc'])
      assert.ok(siteRewrite('cc', p).startsWith('/site/cc/'), p)
  })

  // ── Section edits ──
  const DOC = '<!--org :PROPERTIES: -->\nA preface line.\n\n# Hero\nHello **there**.\n\n# About\nOne.\r\n\nTwo.\n\n# Projects\n## janki\nLine.\n- Slot: cc/project-janki\n\n## Joblowski\nLine two.\n\n# Notes\nkept\n# Freelance\n## Head\n### Web\n- Sites'
  await step('section edits: unchanged text gives back the very same doc, for every section', () => {
    for (const key of ['hero', 'about', 'project:0', 'project:1', 'freelance'] as const) {
      const s = sectionText(DOC, key, 'en')
      assert.equal(s.exists, true, key)
      assert.equal(replaceSection(DOC, key, s.text, 'en'), DOC, key)
    }
    assert.equal(sectionText(DOC, 'hero', 'en').text, 'Hello **there**.')
    assert.equal(sectionText(DOC, 'project:1', 'en').text, '## Joblowski\nLine two.')
    assert.equal(sectionText(DOC, 'freelance', 'en').text, '## Head\n### Web\n- Sites')
  })

  await step('section edits: only the section changes, byte for byte', () => {
    const next = replaceSection(DOC, 'about', 'Uno.\n\nDos.', 'en')
    const start = DOC.indexOf('One.')
    const end = DOC.indexOf('\n\n# Projects')
    assert.equal(next, DOC.slice(0, start) + 'Uno.\n\nDos.' + DOC.slice(end))
    const card = replaceSection(DOC, 'project:0', '## janki\r\nNew line.\n- Stack: TS', 'en')
    assert.equal(card, DOC.replace('## janki\nLine.\n- Slot: cc/project-janki', '## janki\nNew line.\n- Stack: TS'))
    const last = replaceSection(DOC, 'freelance', '## Head 2', 'en')
    assert.equal(last, DOC.replace('## Head\n### Web\n- Sites', '## Head 2'))
    assert.deepEqual(parseCopy(card).copy.projects?.map((p) => plainText(p.line)), ['New line.', 'Line two.'])
  })

  await step('section edits: a CRLF doc keeps CRLF; a missing section is added in the page order', () => {
    const crlf = '# Hero\r\nHi.\r\n\r\n# Freelance\r\n## H\r\n'
    assert.equal(replaceSection(crlf, 'hero', 'Hei.\nTo.', 'en'), '# Hero\r\nHei.\r\nTo.\r\n\r\n# Freelance\r\n## H\r\n')
    const added = replaceSection(crlf, 'about', 'Me.', 'en')
    assert.equal(added, '# Hero\r\nHi.\r\n\r\n# About\r\nMe.\r\n\r\n# Freelance\r\n## H\r\n')
    assert.equal(replaceSection('# Hero\nHi.', 'freelance', '## H', 'en'), '# Hero\nHi.\n\n# Freelance\n## H\n')
    assert.equal(replaceSection('', 'hero', 'Hi.', 'no'), '# Intro\nHi.\n')
    assert.equal(replaceSection('# Hero', 'hero', 'Hi.', 'en'), '# Hero\nHi.')
    const s = sectionText('# Hero\nHi.\n', 'what i do', 'en')
    assert.equal(s.exists, false)
    assert.match(s.text, /^## Data migration\n/)
    // a card the doc lacks adds the whole Projects section, from the built-in cards
    const p = replaceSection('# Hero\nHi.\n', 'project:2', '## Joblowski\nRewritten.', 'en')
    const projects = parseCopy(p).copy.projects!
    assert.equal(projects.length, 5)
    assert.equal(plainText(projects[2].line), 'Rewritten.')
    // STARCADE first, its link to the site's own /starcade/ kept through the doc
    assert.deepEqual(projects[0].link, { href: '/starcade/', text: ['Play'] })
    assert.equal(projects[1].link?.href, 'https://github.com/dunderjeep/janki')
  })

  await step('section edits: text that would reach outside its section is refused', () => {
    assert.throws(() => replaceSection(DOC, 'about', 'One.\n# Hero\nTaken over', 'en'), SectionError)
    assert.throws(() => replaceSection(DOC, 'project:0', 'No heading', 'en'), SectionError)
    assert.throws(() => replaceSection(DOC, 'project:0', '## A\nx\n## B\ny', 'en'), SectionError)
    assert.throws(() => sectionText(DOC, 'project:7', 'en'), SectionError)
    for (const bad of ['projects', 'project:', 'project:x', 'Hero', '', null, 3]) assert.equal(parseKey(bad), null, String(bad))
    assert.equal(parseKey('project:2'), 'project:2')
  })
}

// ── Against the database ────────────────────────────────────────────────────

async function wipe() {
  await db.delete(sitesPublishedCopy).where(eq(sitesPublishedCopy.ownerUid, UID))
  await db.delete(sitesPublishedWriting).where(eq(sitesPublishedWriting.ownerUid, UID))
  await db.delete(sitesPublishedPins).where(eq(sitesPublishedPins.ownerUid, UID))
  await db.delete(sketchGallery).where(eq(sketchGallery.ownerUid, UID))
  await db.delete(sketchSlots).where(eq(sketchSlots.ownerUid, UID))
  await db.delete(sketchPublished).where(eq(sketchPublished.ownerUid, UID))
  await db.delete(sketchRevisions).where(eq(sketchRevisions.ownerUid, UID))
  await db.delete(sketchDrawings).where(eq(sketchDrawings.ownerUid, UID))
  await db.delete(sbWorks).where(eq(sbWorks.ownerUid, UID))
  // Rows only: these pins never had a file (nothing in MinIO is touched).
  await db.delete(porcupinPins).where(eq(porcupinPins.ownerUid, UID))
}

/** An Excalidraw-like SVG of one stroke colour. */
const excalidrawSvg = (w: number, h: number) =>
  `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><g stroke="none"><path fill="#1e1e1e" d="M100 100 L400 500 L420 480 Z"/></g></svg>`

const freedraw = (id: string, x: number, y: number) => ({
  id, type: 'freedraw', x, y, width: 40, height: 40, angle: 0, strokeColor: '#1e1e1e', strokeWidth: 1, isDeleted: false,
  points: [[0, 0], [10, 12], [25, 30], [40, 40]],
})

const COPY_EN = '# Hero\nPUBLISHED-HERO-EN, with a [link](https://example.org/a).\n\n# About\nPUBLISHED-ABOUT-EN first.\n\nSecond paragraph.\n\n# Projects\n## janki\nPUBLISHED-JANKI-LINE.\n- Stack: Next.js\n- Link: [GitHub](https://github.com/dunderjeep/janki)\n- Slot: cc/project-janki\n\n## Joblowski\nPUBLISHED-JOBLOWSKI-LINE.\n- Slot: cc/project-joblowski\n'
const COPY_NO = '# Intro\nPUBLISERT-INTRO-NO.\n\n# Om meg\nPUBLISERT-OM-MEG.\n'

interface Seeded {
  work: string
  docEn: string
  docNo: string
  postSlug: string
  heroSvg: string
  imageFile: string
  pinImage: string
}

async function seed(): Promise<Seeded> {
  const work = (await createWork(UID, { title: 'Website', kind: 'docs' })).id
  const docEn = (await createItem(UID, work, { kind: 'note', title: 'Site copy' })).id
  const docNo = (await createItem(UID, work, { kind: 'note', title: 'Nettstedstekst' })).id
  await saveBody(UID, docEn, { markdown: COPY_EN })
  await saveBody(UID, docNo, { markdown: COPY_NO })
  await publishCopy(UID, 'cc', docEn)
  await publishCopy(UID, 'cc-no', docNo)

  // The hero slot with a mono drawing (and its line file); the 404 slot stays empty.
  const heroId = (await upsertSlot(UID, { key: 'cc/hero', label: 'Me, roughly, at a desk', aspect: '4:5', sort: 0 })).id
  await upsertSlot(UID, { key: 'cc/404', label: 'Lost page doodle', aspect: '3:2', sort: 9 })
  const drawingId = (await drawForSlot(UID, heroId)).drawingId
  const d = await getDrawing(UID, drawingId)
  const frame = (d.scene as { elements: { id: string }[] }).elements[0]
  const scene = { elements: [{ ...frame, type: 'frame', x: 0, y: 0, width: 960, height: 1200, name: 'cc/hero' }, freedraw('s1', 100, 120), freedraw('s2', 150, 160)], appState: {}, files: {} }
  const saved = await saveDrawing(UID, drawingId, { baseVersion: d.version, scene, svg: excalidrawSvg(960, 1200) })
  const pub = await publish(UID, drawingId, { version: saved.version, svg: excalidrawSvg(960, 1200), origin: { x: 0, y: 0 }, frameId: frame.id, alt: 'A sketch at a desk' }, { slotId: heroId })
  assert.equal(pub.ink, 'mono')
  assert.ok(pub.files.line, 'the hero has a line file')

  // A photo pin in the gallery, inserted frozen (no MinIO needed).
  const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#7a9' } }).png().toBuffer()
  const [source] = await db
    .insert(porcupinPins)
    .values({ ownerUid: UID, storageKey: 'sitetest/never-stored', filename: 'green.png', contentType: 'image/png', sizeBytes: png.length, sha256: 'x' })
    .returning({ id: porcupinPins.id })
  await db.insert(sitesPublishedPins).values({ ownerUid: UID, pinId: source.id, publicId: 'p_sitewebchk', rev: 1, kind: 'photo', title: 'PIN-TITLE <b>', caption: 'A caption', alt: 'Green', width: 40, height: 30, image: png, imageExt: 'png' })
  // A link card (the database itself refuses a link that is not http or https).
  await db.insert(sitesPublishedPins).values({ ownerUid: UID, publicId: 'p_sitewebln1', rev: 1, kind: 'link', title: 'LINK-CARD', url: 'https://example.org/page?a=1&b="2"', host: 'example.org' })

  // A post in English, with one image.
  const postItem = (await createItem(UID, work, { kind: 'scene', title: 'Code gardening' })).id
  await saveBody(UID, postItem, { markdown: '# Code gardening\n\nPOST-BODY-EN with **bold**.\n\n![Beds](image:1)\n\n<script>alert("post")</script>\n' })
  const post = await publishWriting(UID, 'cc', { item: postItem, summary: 'Why I tend code like a garden.' })
  const [row] = await db.select({ id: sitesPublishedWriting.id }).from(sitesPublishedWriting).where(eq(sitesPublishedWriting.ownerUid, UID))
  await db.insert(sitesPublishedWritingFiles).values({ writingId: row.id, n: 1, ext: 'png', bytes: png, width: 40, height: 30, alt: 'Raised beds', caption: 'Grimstad, March' })
  return { work, docEn, docNo, postSlug: post.slug, heroSvg: pub.files.svg, imageFile: `writing/${post.slug}.r1.1.png`, pinImage: 'gallery/p_sitewebchk.r1.png' }
}

async function dbTests(s: Seeded) {
  await step('the owner reads a section with the doc version, and saves it back byte-exactly', async () => {
    const before = (await readBody(UID, s.docEn)).markdown
    const v = await sectionForEdit(UID, 'cc', 'about')
    assert.equal(v.exists, true)
    assert.equal(v.text, 'PUBLISHED-ABOUT-EN first.\n\nSecond paragraph.')
    assert.equal(v.version, versionOf(before))
    const r = await saveSection(UID, 'cc', { key: 'about', text: 'DRAFT-ABOUT-EN.\n\nSecond paragraph.', version: v.version })
    assert.ok(!('conflict' in r) && r.changed)
    const after = (await readBody(UID, s.docEn)).markdown
    assert.equal(after, before.replace('PUBLISHED-ABOUT-EN first.', 'DRAFT-ABOUT-EN.'))
    // saving the same text again changes nothing
    const again = await sectionForEdit(UID, 'cc', 'about')
    const same = await saveSection(UID, 'cc', { key: 'about', text: again.text, version: again.version })
    assert.ok(!('conflict' in same) && !same.changed)
    assert.equal((await readBody(UID, s.docEn)).markdown, after)
  })

  await step('a save from a stale version is refused and writes nothing', async () => {
    const v = await sectionForEdit(UID, 'cc', 'hero')
    await saveBody(UID, s.docEn, { markdown: (await readBody(UID, s.docEn)).markdown + '\n' })
    const before = (await readBody(UID, s.docEn)).markdown
    const r = await saveSection(UID, 'cc', { key: 'hero', text: 'OVERWRITE', version: v.version })
    assert.ok('conflict' in r && r.conflict === 'changed')
    assert.equal((await readBody(UID, s.docEn)).markdown, before)
  })

  await step("no published doc, someone else's site, bad keys: refused", async () => {
    await assert.rejects(sectionForEdit('someone-else-0000', 'cc', 'hero'), /Nothing of yours/)
    await assert.rejects(sectionForEdit(UID, 'nosuch', 'hero'), /Nothing of yours/)
    await assert.rejects(sectionForEdit(UID, 'cc', 'nope'), /Which section/)
    await assert.rejects(saveSection(UID, 'cc', { key: 'about', text: 'x\n# Hero\ny', version: (await sectionForEdit(UID, 'cc', 'about')).version }), /new section/)
  })
}

// ── Over HTTP ───────────────────────────────────────────────────────────────

async function get(path: string, opts: { host?: string; cookie?: string; method?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...opts.headers }
  if (opts.host) headers.host = opts.host
  if (opts.cookie) headers.cookie = opts.cookie
  // fetch will not set Host; node:http does.
  const { request } = await import('node:http')
  const url = new URL(BASE + path)
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>((resolve, reject) => {
    const req = request({ hostname: url.hostname, port: url.port, path: url.pathname + url.search, method: opts.method ?? 'GET', headers }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', reject)
    req.end()
  })
}

const DOMAIN = 'cliffordcoulter.com'
const OWNER_MARKS = [/own-bar/, /owner\.js/, /data-own-/, /own-edit/, /DRAFT-/]

/** Last, as it publishes the doc again as it now is. */
async function builtInTextTest(s: Seeded) {
  await step('with nothing published, the page shows its built-in text', async () => {
    await unpublishCopy(UID, 'cc')
    try {
      const r = await get('/site/cc')
      assert.equal(r.status, 200)
      assert.doesNotMatch(r.body, /PUBLISHED-/)
      assert.ok(r.body.includes('I move data from where it is to where it should be'))
      assert.ok(r.body.includes('Data migration'))
    } finally {
      await publishCopy(UID, 'cc', s.docEn)
    }
  })

}

async function httpTests(s: Seeded) {
  await step('visitors: the English front page from the published copy, art, gallery and writing', async () => {
    const r = await get('/site/cc')
    assert.equal(r.status, 200)
    assert.match(String(r.headers['content-type']), /text\/html/)
    assert.equal(r.headers['cache-control'], 'public, max-age=60')
    assert.match(String(r.headers['content-security-policy']), /script-src 'self' 'sha256-/)
    for (const t of ['PUBLISHED-HERO-EN', 'PUBLISHED-ABOUT-EN', 'PUBLISHED-JANKI-LINE', 'Code gardening', 'PIN-TITLE &lt;b&gt;'])
      assert.ok(r.body.includes(t), t)
    // sections the doc lacks keep the built-in text
    assert.ok(r.body.includes('Data migration') && r.body.includes('Clifford Coulter: web, data and IT help for small teams'))
    for (const m of OWNER_MARKS) assert.doesNotMatch(r.body, m)
    assert.doesNotMatch(r.body, /javascript:/)
    assert.ok(r.body.includes('<a class="link-card" href="https://example.org/page?a=1&amp;b=&quot;2&quot;" target="_blank" rel="noopener noreferrer">'))
    assert.match(r.body, /<link rel="canonical" href="https:\/\/cliffordcoulter\.com\/">/)
    assert.match(r.body, /href="\/site\/cc\/no"/)
    assert.match(r.body, /href="\/site\/cc\/writing\/code-gardening"/)
    assert.ok(r.body.includes(`/api/sketch/art/files/${s.heroSvg}`), 'the hero as a mask')
    assert.match(r.body, /class="art art-mono is-wait hero-art"[^>]*data-line="\/api\/sketch\/art\/files\/cc\/hero\.r1\.line\.svg"/)
    assert.ok(r.body.includes(`/api/sketch/art/files/${s.pinImage}`))
    assert.doesNotMatch(r.body, /_next|tailwind|globals\.css|theme/i)
  })

  await step('visitors: Norwegian front page, posts, assets and the 404s', async () => {
    const no = await get('/site/cc/no')
    assert.equal(no.status, 200)
    assert.match(no.body, /<html lang="nb" data-lang-explicit="no">/)
    assert.ok(no.body.includes('PUBLISERT-INTRO-NO') && no.body.includes('Dette gjør jeg') && no.body.includes('Prosjekter'))
    assert.doesNotMatch(no.body, /Code gardening/, 'the English post is not on the Norwegian page')
    const post = await get(`/site/cc/writing/${s.postSlug}`)
    assert.equal(post.status, 200)
    assert.match(post.body, /<title>Code gardening · Clifford Coulter<\/title>/)
    assert.match(post.body, /<meta property="og:type" content="article">/)
    assert.ok(post.body.includes(`<meta property="og:image" content="https://cliffordcoulter.com/writing/_files/cc/${s.imageFile}">`))
    assert.ok(post.body.includes(`src="/api/sites/cc/files/${s.imageFile}"`))
    assert.match(post.body, /POST-BODY-EN with <strong>bold<\/strong>/)
    assert.match(post.body, /&lt;script&gt;alert\(&quot;post&quot;\)&lt;\/script&gt;/)
    assert.equal((await get(`/site/cc/no/writing/${s.postSlug}`)).status, 404, 'not a Norwegian post')
    for (const p of ['/site/cc/writing/nope', '/site/cc/nope', '/site/cc/no/nope', '/site/cc/writing/Bad_Slug']) {
      const r = await get(p)
      assert.equal(r.status, 404, p)
      assert.match(r.body, /Page not found|Fant ikke siden/)
      assert.match(r.body, /<meta name="robots" content="noindex">/)
    }
    assert.equal((await get('/site/zz')).status, 404)
    const css = await get('/site/cc/site.css')
    assert.equal(css.status, 200)
    assert.match(css.body, /--accent: #e8180c/)
    assert.equal((await get('/site/cc/site.js')).status, 200)
    assert.equal((await get('/site/cc/favicon.svg')).status, 200)
    const legacy = await get('/site/cc?lang=no')
    assert.equal(legacy.status, 302)
    assert.equal(legacy.headers.location, '/site/cc/no')
  })

  await step('a site domain: the same pages at /, links without /site/cc, files under /art and /writing/_files', async () => {
    const r = await get('/', { host: DOMAIN })
    assert.equal(r.status, 200)
    assert.ok(r.body.includes('PUBLISHED-HERO-EN'))
    assert.doesNotMatch(r.body, /\/site\/cc|\/api\//)
    assert.match(r.body, /href="\/no"/)
    assert.match(r.body, /href="\/writing\/code-gardening"/)
    assert.ok(r.body.includes(`/art/${s.heroSvg}`))
    assert.match(r.body, /href="\/site\.css\?v=/)
    for (const host of ['www.cliffordcoulter.com', 'blackriver.studio', 'dunderjeep.com', 'CliffordCoulter.com:443'])
      assert.ok((await get('/', { host })).body.includes('PUBLISHED-HERO-EN'), host)
    assert.ok((await get('/no', { host: DOMAIN })).body.includes('PUBLISERT-INTRO-NO'))
    assert.ok((await get(`/writing/${s.postSlug}`, { host: DOMAIN })).body.includes('POST-BODY-EN'))
    const svg = await get(`/art/${s.heroSvg}`, { host: DOMAIN })
    assert.equal(svg.status, 200)
    assert.match(String(svg.headers['content-type']), /image\/svg\+xml/)
    assert.equal((await get(`/writing/_files/cc/${s.imageFile}`, { host: DOMAIN })).status, 200)
    assert.equal((await get(`/art/${s.pinImage}`, { host: DOMAIN })).status, 200)
    assert.equal((await get('/site.css', { host: DOMAIN })).status, 200)
  })

  await step("a site domain: janki's own paths are all a 404, and nothing there takes a write", async () => {
    for (const p of ['/next', '/next/x', '/api/gtd/tasks', '/login', '/api/auth/session', '/api/scatterbrain/works', '/api/sites/cc/copy.json', '/api/sketch/art/cc/manifest.json', '/scatterbrain', '/site/cc', '/owner.js', '/_next/static/chunks/x.js', '/writing/_files/locazoa/writing/x.r1.1.jpg', '/srs'] as const) {
      const r = await get(p, { host: DOMAIN })
      assert.equal(r.status, 404, p)
      assert.doesNotMatch(r.body, /janki|own-bar/i, p)
    }
    for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await get('/api/sites/cc/publish', { host: DOMAIN, method })).status, 404, method)
  })

  await step('unlisted hosts are janki as before, and cannot claim to be a site domain', async () => {
    assert.equal((await get('/next')).status, 307, 'the sign-in gate still redirects')
    const spoof = await get('/site/cc', { headers: { 'x-janki-site-host': DOMAIN } })
    assert.match(spoof.body, /href="\/site\/cc\/no"/, 'the header is stripped, so the page stays in janki form')
  })

  if (!process.env.AUTH_SECRET) {
    console.log("--   owner HTTP checks skipped (set AUTH_SECRET to the server's)")
    return builtInTextTest(s)
  }
  const { encode } = await import('../../node_modules/next-auth/node_modules/@auth/core/jwt.js' as string)
  const cookieOf = async (sub: string) =>
    `authjs.session-token=${await encode({ token: { sub, name: 'Site Tester', email: 'site-tester@example.invalid' }, secret: process.env.AUTH_SECRET, salt: 'authjs.session-token' })}`
  const me = await cookieOf(UID)
  const other = await cookieOf('site-web-check-user-0002')

  await step('the owner: bar, Edit buttons and source links, never cached; Published shows the frozen rev', async () => {
    const r = await get('/site/cc', { cookie: me })
    assert.equal(r.status, 200)
    assert.equal(r.headers['cache-control'], 'private, no-store')
    assert.match(r.body, /class="own-bar"/)
    assert.match(r.body, /\/site\/cc\/owner\.js\?v=/)
    for (const k of ['hero', 'about', 'what i do', 'project:0', 'project:1', 'freelance']) assert.ok(r.body.includes(`data-own-section="${k}"`), k)
    assert.match(r.body, /Open in Sketch|Draw in Sketch/)
    assert.match(r.body, /Open in Porcupin/)
    assert.match(r.body, /Open in Scatterbrain/)
    assert.ok(r.body.includes('PUBLISHED-ABOUT-EN'), 'Published shows the frozen rev')
    assert.doesNotMatch(r.body, /DRAFT-ABOUT-EN/)
    assert.match(r.body, /the draft has changes/)
    assert.equal((await get('/site/cc/owner.js')).status, 200)
  })

  await step('the owner: Draft shows the doc as saved; visitors and others never see it', async () => {
    const draft = await get('/site/cc?draft=1', { cookie: me })
    assert.ok(draft.body.includes('DRAFT-ABOUT-EN'))
    assert.doesNotMatch(draft.body, /PUBLISHED-ABOUT-EN/)
    for (const [who, cookie] of [['visitor', undefined], ['another user', other]] as const) {
      const r = await get('/site/cc?draft=1', { cookie })
      assert.ok(r.body.includes('PUBLISHED-ABOUT-EN'), who)
      for (const m of OWNER_MARKS) assert.doesNotMatch(r.body, m, who)
    }
    // on the site's domain there is no owner mode at all
    const onDomain = await get('/?draft=1', { host: DOMAIN, cookie: me })
    for (const m of OWNER_MARKS) assert.doesNotMatch(onDomain.body, m)
    assert.equal(onDomain.headers['cache-control'], 'public, max-age=60')
  })

  await step('the owner: Edit over HTTP round-trips; a stale version is a 409; Publish makes the next rev', async () => {
    const api = (path: string, method = 'GET', body?: unknown, cookie = me) =>
      fetch(BASE + path, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const before = (await readBody(UID, s.docEn)).markdown
    const view = await (await api('/api/sites/cc/web/section?key=project%3A1')).json()
    assert.equal(view.text, '## Joblowski\nPUBLISHED-JOBLOWSKI-LINE.\n- Slot: cc/project-joblowski')
    const put = await api('/api/sites/cc/web/section', 'PUT', { key: 'project:1', text: '## Joblowski\nEDITED-JOBLOWSKI.\n- Slot: cc/project-joblowski', version: view.version })
    assert.equal(put.status, 200)
    const after = (await readBody(UID, s.docEn)).markdown
    assert.equal(after, before.replace('PUBLISHED-JOBLOWSKI-LINE.', 'EDITED-JOBLOWSKI.'))
    const stale = await api('/api/sites/cc/web/section', 'PUT', { key: 'hero', text: 'STALE', version: view.version })
    assert.equal(stale.status, 409)
    assert.equal((await stale.json()).conflict, 'changed')
    assert.equal((await readBody(UID, s.docEn)).markdown, after)
    assert.equal((await api('/api/sites/cc/web/section?key=hero', 'GET', undefined, other)).status, 404, "another user has no doc on cc")
    assert.equal((await fetch(BASE + '/api/sites/cc/web/section?key=hero')).status, 401)
    const pub = await api('/api/sites/cc/publish', 'POST', { doc: s.docEn })
    assert.equal(pub.status, 200)
    const visitor = await get('/site/cc')
    assert.ok(visitor.body.includes('EDITED-JOBLOWSKI') && visitor.body.includes('DRAFT-ABOUT-EN'), 'published now')
    assert.match((await get('/site/cc', { cookie: me })).body, /the draft is the same/)
  })

  await builtInTextTest(s)
}

async function main() {
  assert.equal(process.env.SITES_OWNER, UID, `run with SITES_OWNER=${UID}`)
  assert.equal(process.env.SKETCH_ART_OWNER, UID, `run with SKETCH_ART_OWNER=${UID}`)
  const dbName = new URL(process.env.DATABASE_URL ?? 'postgresql://x/none').pathname.slice(1)
  assert.ok(/test/.test(dbName) && dbName !== 'forestry', `run against a throwaway database with "test" in its name, not ${dbName}`)

  await parserTests()
  await pureTests()
  await wipe()
  try {
    const s = await seed()
    await dbTests(s)
    if (BASE) await httpTests(s)
    else console.log('--   HTTP checks skipped (set CHECK_BASE_URL)')
  } finally {
    await wipe()
  }
  console.log(`\n${passed} checks passed`)
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
