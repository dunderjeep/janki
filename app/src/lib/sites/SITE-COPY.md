# Site copy, v1

How a website (cliffordcoulter.com first) gets its words out of janki. The
words are written in a **project doc** in Next (a project's Docs tab; under the
hood a Scatterbrain item in the project's docs work). Publishing freezes a copy
as a numbered revision; the site pulls it at **build time**, exactly like the
Sketch art (see app/src/lib/sketch/ART-MANIFEST.md). A site never calls janki
while a visitor is on it.

## Publishing (janki)

- In a project's Docs, a doc gets **Publish to site**: pick a site key (`cc`,
  `locazoa`, ...; free text, `[a-z0-9-]{1,32}`). It freezes the doc's current
  Markdown as revision `rev` (1, 2, 3 ... per site). Editing the doc afterwards
  changes nothing on the site until it is published again.
- One doc per site at a time: publishing a different doc to the same site
  replaces the site's copy (as a new rev). The doc shows "Published to cc, rev 3"
  and **Unpublish** (the site then gets a 404 and keeps its built-in text).
- Only the owner set by `SITES_OWNER` (falling back to `SKETCH_ART_OWNER`) is
  served. Unset: nothing is served.

## Endpoint (janki, no sign-in, published copy only)

    GET /api/sites/<site>/copy.json

```json
{
  "version": 1,
  "site": "cc",
  "rev": 3,
  "publishedAt": "2026-11-26T18:00:00.000Z",
  "title": "Site copy",
  "markdown": "# Hero\n..."
}
```

404 (same body for every failure) when the site has no published copy.
Cache: `max-age=60`. `nosniff`.

## The doc's format (Markdown)

Top-level `#` headings are sections. The site reads the sections it knows and
ignores the rest (it warns at build time). A missing section keeps the site's
built-in text for that section. Inline text may use **bold**, *italic* and
[links](https://...). No HTML: the site renders text, never raw HTML.

```markdown
# Hero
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
```

Rules for the site's parser:
- `# Hero`: all its text is the lede paragraph.
- `# About`: paragraphs separated by blank lines.
- `# What I do`: each `##` is a skill (title + paragraph).
- `# Projects`: each `##` is a card, in order. The first paragraph is its line.
  List items `Key: value` with keys Stack, Link (a Markdown link), Slot
  (defaults to `cc/project-<slugified name>`). No Link = "coming soon".
  A card's Link may also point at a post on the site itself:
  `[Read more](/writing/<slug>)`, or `/no/writing/<slug>` for a Norwegian
  post (slug `[a-z0-9-]{1,60}`, nothing after it). janki renders it under
  the page's base, so it works at `/site/cc/...` and on the domain alike.
  Any other relative link (`/next`, `//host`, `..`) is dropped with a
  warning, and running text still takes only https://, http:// and mailto:.
- `# Freelance`: the `##` is the headline. Each `###` is an offer column (a
  list), except `### How it works` (numbered steps) and `### Pricing` (items
  `Size (note): price`; the note in brackets is optional).
- Heading names match case-insensitively.

## pull (in each site)

`scripts/pull-art.mjs` also fetches `<from>/api/sites/<site>/copy.json` and
writes `src/copy/<site>.json` (committed). A 404 removes that file (the site
falls back to its built-in text); an unreachable janki leaves it alone and
exits 0, as for art.
