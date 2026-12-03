/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
// One writing post's page, ported from cliffordcoulter.com's src/Post.tsx and
// src/writing/Markdown.tsx. A post's page is in its post's language.
import type { Post, PostImage } from './checks.mjs'
import { Footer, TopBar } from './Chrome'
import { formatDate, isoDay } from './dates'
import type { Child } from './html/jsx-runtime'
import { ui, type Lang } from './i18n'
import { parsePost, type PostBlock, type PostTree } from './markdown'
import { OwnerBar, OwnLink, type OwnerView } from './Owner'
import { nodes } from './Rich'
import { homePath, writingImageUrl, type Where } from './where'

/** cc holds the English posts, cc-no the Norwegian (as for site copy). */
export const writingSiteOf = (w: Where, lang: Lang) => w.site.copy[lang]

/** Minutes to read at about 220 words a minute; janki's count, or the Markdown's. */
function minutes(post: Post): number {
  const words = post.words ?? post.markdown.split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.round(words / 220))
}

interface Ctx {
  w: Where
  site: string
  images: PostImage[]
}

/** One of the post's images, with its caption, loaded lazily at its own size. */
function Figure({ image, ctx }: { image: PostImage; ctx: Ctx }) {
  return (
    <figure className="post-figure">
      <img src={writingImageUrl(ctx.w, ctx.site, image.file)} width={image.width} height={image.height} alt={image.alt} loading="lazy" decoding="async" />
      {image.caption && <figcaption>{image.caption}</figcaption>}
    </figure>
  )
}

function block(b: PostBlock, ctx: Ctx): Child {
  switch (b.t) {
    case 'h': {
      const H = `h${b.level}` as const
      return <H>{nodes(b.c)}</H>
    }
    case 'p':
      return <p>{nodes(b.c)}</p>
    case 'ul':
    case 'ol': {
      const L = b.t
      return (
        <L>
          {b.items.map((c) => (
            <li>{nodes(c)}</li>
          ))}
        </L>
      )
    }
    case 'quote':
      return <blockquote>{b.blocks.map((x) => block(x, ctx))}</blockquote>
    case 'code':
      return (
        <pre>
          <code>{b.text}</code>
        </pre>
      )
    case 'hr':
      return <div className="rule post-rule" role="separator" />
    case 'img': {
      const image = ctx.images.find((im) => im.n === b.n)
      return image ? <Figure image={image} ctx={ctx} /> : null
    }
  }
}

/** A post's text as elements (never raw HTML), then the images it didn't place. */
export function Markdown({ tree, ctx }: { tree: PostTree; ctx: Ctx }) {
  return (
    <>
      {tree.blocks.map((b) => block(b, ctx))}
      {tree.after.length > 0 && (
        <div className="post-after">
          {tree.after.map((n) => {
            const image = ctx.images.find((im) => im.n === n)
            return image ? <Figure image={image} ctx={ctx} /> : null
          })}
        </div>
      )}
    </>
  )
}

export const treeOf = (post: Post) =>
  parsePost(
    post.markdown,
    post.images.map((im) => im.n),
    post.title,
  )

export function PostPage({ post, lang, w, year, own }: { post: Post; lang: Lang; w: Where; year: number; own?: OwnerView }) {
  const t = ui[lang]
  const first = isoDay(post.firstPublishedAt)
  const updated = isoDay(post.publishedAt) !== first
  return (
    <>
      <OwnerBar own={own} />
      <TopBar w={w} lang={lang} t={t} />
      <main className="wrap post">
        <article>
          <p className="post-back">
            <a className="hand" href={`${homePath(w, lang)}#writing`}>
              ← {t.allWriting}
            </a>
          </p>
          <h1>{post.title}</h1>
          <p className="post-meta">
            <time dateTime={first}>{formatDate(post.firstPublishedAt, lang)}</time>
            {updated && (
              <>
                {' · '}
                {t.updated} <time dateTime={isoDay(post.publishedAt)}>{formatDate(post.publishedAt, lang)}</time>
              </>
            )}
            {' · '}
            {t.minRead(minutes(post))}
          </p>
          <OwnLink to={own?.posts.get(post.slug)} />
          {post.summary && <p className="lede post-summary">{post.summary}</p>}
          <div className="rule" />
          <div className="prose post-body">
            <Markdown tree={treeOf(post)} ctx={{ w, site: writingSiteOf(w, lang), images: post.images }} />
          </div>
        </article>
      </main>
      <Footer year={year} />
    </>
  )
}
