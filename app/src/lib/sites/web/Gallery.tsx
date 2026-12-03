/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
// The Sketches gallery, ported from cliffordcoulter.com's src/art/Gallery.tsx:
// drawings from Sketch and pins from Porcupin (photos, GIFs, YouTube videos,
// links), as ../WRITING-AND-PINS.md describes. Nothing here loads anything from
// a third party: a video is its frozen thumbnail linking out to YouTube.
import { Art, type ArtFiles, type Ink } from './Art'
import type { PhotoPin, Pin } from './checks.mjs'
import type { Ui } from './i18n'
import { OwnLink } from './Owner'
import { artUrl, type Where } from './where'

/** A drawing in the gallery: an entry with no kind, or kind "drawing". */
export interface GalleryItem {
  kind?: 'drawing'
  id: string
  title: string
  caption?: string
  aspect: string
  rev: number
  publishedAt: string
  alt?: string
  ink: Ink
  files: ArtFiles
}

export type GalleryEntry = GalleryItem | Pin


const isPin = (e: GalleryEntry): e is Pin => e.kind === 'photo' || e.kind === 'video' || e.kind === 'link'

interface Ctx {
  w: Where
  t: Ui
  /** The owner's link to each entry's source, by its id. */
  own?: ReadonlyMap<string, { href: string; label: string }>
  /** Where a pin's image is: by default the art routes, by its manifest path. */
  fileUrl?: (file: string) => string
}

/** The pin's image at its own size, lazy; a GIF is an <img> too, so it animates. */
function PinImage({ pin, alt, w, fileUrl }: { pin: Pin; alt: string; w: Where; fileUrl?: (file: string) => string }) {
  const file = pin.files.image
  if (!file) return null
  const sized = pin.width && pin.height
  return (
    <img
      className="pin-img"
      src={fileUrl ? fileUrl(file) : artUrl(w, file)}
      width={pin.width}
      height={pin.height}
      style={sized ? { aspectRatio: `${pin.width} / ${pin.height}` } : undefined}
      alt={alt}
      loading="lazy"
      decoding="async"
    />
  )
}

function Caption({ title, caption }: { title: string; caption?: string }) {
  if (!title && !caption) return null
  return (
    <figcaption>
      {title && <strong>{title}</strong>}
      {caption && <span> {caption}</span>}
    </figcaption>
  )
}

function Photo({ pin, ctx }: { pin: PhotoPin; ctx: Ctx }) {
  return (
    <figure className={`pin pin-photo${pin.animated ? ' is-animated' : ''}`}>
      <PinImage pin={pin} alt={pin.alt || pin.title} w={ctx.w} fileUrl={ctx.fileUrl} />
      <Caption title={pin.title} caption={pin.caption} />
      <OwnLink to={ctx.own?.get(pin.id)} />
    </figure>
  )
}

/** The video's link: always youtube.com/watch for its id, so it can only go to YouTube. */
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`

function Video({ pin, ctx }: { pin: Extract<Pin, { kind: 'video' }>; ctx: Ctx }) {
  const label = pin.title || pin.alt
  return (
    <figure className="pin pin-video">
      <a className="pin-video-link" href={watchUrl(pin.youtubeId)} target="_blank" rel="noopener noreferrer">
        {pin.files.image ? <PinImage pin={pin} alt={pin.alt || pin.title} w={ctx.w} fileUrl={ctx.fileUrl} /> : <span className="pin-video-blank" />}
        <span className="play" aria-hidden="true">
          <svg viewBox="0 0 48 48">
            <circle cx="24" cy="24" r="22" />
            <path d="M19 15 L35 24 L19 33 Z" />
          </svg>
        </span>
        <span className="sr-only">
          {ctx.t.playOnYouTube}
          {label ? `: ${label}` : ''} ({ctx.t.opensNewTab})
        </span>
      </a>
      <Caption title={pin.title} caption={pin.caption} />
      <OwnLink to={ctx.own?.get(pin.id)} />
    </figure>
  )
}

function LinkCard({ pin, ctx }: { pin: Extract<Pin, { kind: 'link' }>; ctx: Ctx }) {
  return (
    <figure className="pin pin-link">
      <a className="link-card" href={pin.url} target="_blank" rel="noopener noreferrer">
        {pin.files.image && <PinImage pin={pin} alt="" w={ctx.w} fileUrl={ctx.fileUrl} />}
        <span className="link-card-body">
          <span className="link-card-title">{pin.title || pin.url}</span>
          <span className="link-card-host">
            {pin.host} <span aria-hidden="true">↗</span>
            <span className="sr-only"> ({ctx.t.opensNewTab})</span>
          </span>
        </span>
      </a>
      {pin.caption && <figcaption>{pin.caption}</figcaption>}
      <OwnLink to={ctx.own?.get(pin.id)} />
    </figure>
  )
}

function Drawing({ g, ctx }: { g: GalleryItem; ctx: Ctx }) {
  return (
    <figure>
      <Art art={{ label: g.title, aspect: g.aspect, published: true, alt: g.alt, ink: g.ink, files: g.files }} w={ctx.w} />
      <Caption title={g.title} caption={g.caption} />
      <OwnLink to={ctx.own?.get(g.id)} />
    </figure>
  )
}

export function Gallery({ entries, ctx }: { entries: GalleryEntry[]; ctx: Ctx }) {
  return (
    <div className="gallery">
      {entries.map((e) => {
        if (!isPin(e)) return <Drawing g={e} ctx={ctx} />
        if (e.kind === 'photo') return <Photo pin={e} ctx={ctx} />
        if (e.kind === 'video') return <Video pin={e} ctx={ctx} />
        return <LinkCard pin={e} ctx={ctx} />
      })}
    </div>
  )
}
