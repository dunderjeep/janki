# Writing and pins, v1

How a website (cliffordcoulter.com first) gets **Writing pages** from Scatterbrain
docs and **Gallery pins** from Porcupin. Same rules as ART-MANIFEST.md and
SITE-COPY.md: sites pull at build time and never call janki live; whatever is
served is a **frozen revision** made by pressing Publish; editing afterwards
changes nothing on a site until Publish is pressed again; Unpublish removes it on
the next pull. Only the owner's published things are served (the owner is
`SITES_OWNER`, falling back to `SKETCH_ART_OWNER`). No sign-in to read.

## Writing (Scatterbrain → its own page)

In Scatterbrain, any item with text has **Publish as writing**: pick a site key
(`cc` for English, `cc-no` for Norwegian; same key rule as site copy,
`[a-z0-9-]{1,32}`), a summary line (optional, one sentence), then Publish. It
freezes the item's saved Markdown and its attached images as the post's next
rev. The editor saves first (as Publish to site does).

- **slug**: made from the title at the first publish (lower-case ASCII letters,
  digits, dashes; æ→ae, ø→o, å→a; max 60), unique per site, and **kept** for
  every later rev, so the page's address never changes. Renaming the doc does
  not change it. The publish form shows it and lets it be edited before the
  first publish only.
- **images**: the item's Scatterbrain attachments (they are Porcupin pins), in
  their order, copied and frozen with the rev. Photos are re-encoded with all
  metadata stripped (no EXIF, no GPS), longest side at most 2000 px. GIFs are
  kept as they are if at most 8 MB, otherwise refused with a message. NSFW pins
  are refused.
- In the Markdown, `![alt](image:N)` (N from 1, the attachment order) puts image
  N there. Images not placed this way are shown after the text, in order.
- Org-only lines are left out, as `publishable()` does for site copy.

`GET /api/sites/<site>/writing.json`, 200 always for a valid key (an empty list
when nothing is published), 404 for an invalid key:

```json
{
  "version": 1,
  "site": "cc",
  "generatedAt": "2026-11-26T18:00:00.000Z",
  "posts": [
    {
      "slug": "code-gardening",
      "title": "Code gardening",
      "summary": "Why I tend code like a garden.",
      "rev": 2,
      "firstPublishedAt": "2026-11-20T09:00:00.000Z",
      "publishedAt": "2026-11-26T17:00:00.000Z",
      "markdown": "# ...",
      "words": 812,
      "images": [
        { "n": 1, "file": "writing/code-gardening.r2.1.jpg", "width": 1600, "height": 1200,
          "alt": "Raised beds in the snow", "caption": "Grimstad, March" }
      ]
    }
  ]
}
```

Posts newest `firstPublishedAt` first. Files are at
`/api/sites/<site>/files/<file>` (immutable: the rev is in the name; `alt` is the
pin's title or the attachment caption, `caption` the attachment caption).

## Gallery pins (Porcupin → the Gallery)

A pin's modal in Porcupin has **Publish to gallery** (title and caption, both
optional, prefilled from the pin), and once published, "In the gallery, rev N",
Republish and Unpublish. NSFW pins cannot be published. It freezes a copy as
above (image stripped and resized; GIF kept ≤ 8 MB).

Pins join the **existing gallery list in the art manifest**
(`/api/sketch/art/<site>/manifest.json`, ART-MANIFEST.md), which stays
`version: 1`. Every gallery entry now has a `kind`; an entry with no `kind` is a
drawing. Readers skip kinds they don't know. Entries are newest `publishedAt`
first across drawings and pins.

```json
{ "kind": "drawing", "id": "...", "...": "as before" }

{ "kind": "photo", "id": "p_k3j2", "rev": 1, "publishedAt": "...",
  "title": "Harbour", "caption": "", "alt": "Harbour", "width": 1600, "height": 1200,
  "animated": false, "files": { "image": "gallery/p_k3j2.r1.jpg" } }

{ "kind": "video", "id": "p_x9", "rev": 1, "publishedAt": "...",
  "title": "...", "caption": "", "alt": "...", "youtubeId": "dQw4w9WgXcQ",
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "width": 1280, "height": 720, "files": { "image": "gallery/p_x9.r1.jpg" } }

{ "kind": "link", "id": "p_q1", "rev": 1, "publishedAt": "...",
  "title": "...", "caption": "", "alt": "...", "url": "https://...",
  "host": "example.com", "width": 1200, "height": 630,
  "files": { "image": "gallery/p_q1.r1.jpg" } }
```

- `photo` is any image pin (GIFs included: `animated: true`, file `.gif`).
- `video` is a pin whose source is YouTube (`youtubeId()`); its image is the
  frozen thumbnail. Sites show the thumbnail and link out (no embed, no third-
  party script on load).
- `link` is any other pin with a `source_url`; `files.image` may be `null` and
  then `width`/`height` are omitted.
- `url` is only ever `http:` or `https:`; anything else is not published.
- Pin files are served where drawings are, at `/api/sketch/art/files/<path>`
  with `<path>` as the manifest gives it (`gallery/p_k3j2.r1.jpg`), immutable.

## pull (in each site)

`pull-art` also fetches `writing.json` for `<site>` and `<site>-no` and their
files, writing `src/writing/<site>.json` and `public/writing/...`; and it
downloads pin files with the gallery as before. Same failure rules: a 404 or an
empty list removes; janki unreachable keeps what is there.

## On the site

- **Writing**: a Writing section on the home page (title, date, summary;
  newest first), and one **static, prerendered page per post** at
  `/writing/<slug>` (EN) or `/no/writing/<slug>`, or whatever fits the site's
  existing language switch, so search engines and link previews see real
  HTML (title, description = summary, og:image = first image). Markdown is
  rendered safely: no raw HTML, links only http(s)/mailto.
- **Gallery**: shows drawings and pins together. Photos as images (lazy, width
  and height set), GIFs animated, videos as the thumbnail with a play mark
  linking to YouTube, links as a card (image, title, host) opening in a new tab
  with `rel="noopener noreferrer"`.
