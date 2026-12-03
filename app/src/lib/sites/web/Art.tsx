/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
// A drawing, ported from cliffordcoulter.com's src/art/Art.tsx. Mono drawings
// are a CSS mask filled with the text colour, so they follow light and dark;
// colour drawings are an <img>. The page renders it waiting; clientJs.ts fades
// it in once it is a quarter on screen, drawing its line file on first when it
// has one (not with reduced motion). Without the script, a <noscript> style in
// the page shows every drawing at once.
import { artUrl, type Where } from './where'

export type Ink = 'mono' | 'color'

export interface ArtFiles {
  svg: string
  png?: string | null
  line?: string | null
}

/** What any piece of art needs, whether a slot or a gallery item. */
export interface ArtLike {
  label: string
  aspect: string
  published: boolean
  alt?: string
  ink?: Ink
  files?: ArtFiles
}

/** "4:5" -> "4 / 5" for CSS aspect-ratio; falls back to square. */
export function cssAspect(aspect: string): string {
  const m = /^(\d{1,4}):(\d{1,4})$/.exec(aspect ?? '')
  return m && +m[1] > 0 && +m[2] > 0 ? `${m[1]} / ${m[2]}` : '1 / 1'
}

/** Dashed, slightly wobbly, hand-labelled box: a slot with nothing drawn in it yet. */
function EmptyBox({ label }: { label: string }) {
  return (
    <div className="art-empty" role="img" aria-label={`Drawing to come: ${label}`}>
      <svg className="art-empty-frame" aria-hidden="true" preserveAspectRatio="none">
        <rect x="3" y="3" rx="10" style={{ width: 'calc(100% - 6px)', height: 'calc(100% - 6px)' }} />
      </svg>
      <span className="art-empty-label">{label}</span>
    </div>
  )
}

export function Art({ art, w, className = '' }: { art: ArtLike; w: Where; className?: string }) {
  const files = art.published ? art.files : undefined
  if (!files?.svg) {
    return (
      <div className={`art ${className}`} style={{ aspectRatio: cssAspect(art.aspect) }}>
        <EmptyBox label={art.label} />
      </div>
    )
  }
  const mono = art.ink === 'mono'
  return <ArtAt svg={artUrl(w, files.svg)} line={mono && files.line ? artUrl(w, files.line) : null} ink={art.ink} aspect={art.aspect} alt={art.alt || art.label} className={className} />
}

/** A drawing by its files' URLs, wherever they are served from (the art routes, or a page layout's frozen files). */
export function ArtAt({ svg, line, ink, aspect, alt, className = '' }: { svg: string; line: string | null; ink?: Ink; aspect: string; alt: string; className?: string }) {
  const mono = ink === 'mono'
  return (
    <div className={`art art-${mono ? 'mono' : 'color'} is-wait ${className}`} style={{ aspectRatio: cssAspect(aspect) }} data-line={mono && line ? line : undefined}>
      {mono ? (
        <div className="art-fill art-mask" role="img" aria-label={alt} style={{ maskImage: `url("${svg}")`, WebkitMaskImage: `url("${svg}")` }} />
      ) : (
        <img className="art-fill" src={svg} alt={alt} loading="lazy" decoding="async" />
      )}
    </div>
  )
}
