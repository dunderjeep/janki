import Link from 'next/link'

const TABS = [
  { id: 'drawings', href: '/sketch', label: 'Drawings' },
  { id: 'slots', href: '/sketch/slots', label: 'Slots' },
  { id: 'gallery', href: '/sketch/gallery', label: 'Gallery' },
] as const

export type SketchTab = (typeof TABS)[number]['id']

export default function SketchTabs({ active }: { active: SketchTab }) {
  return (
    <nav className="flex gap-1 rounded-lg border border-gray-200 p-0.5 text-sm" aria-label="Sketch">
      {TABS.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === active ? 'page' : undefined}
          className={`rounded-md px-3 py-1 ${t.id === active ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}

/**
 * Published art as a site would show it: one-colour ink as a CSS mask over
 * currentColor (so it follows the theme), colour art as a plain image.
 */
export function ArtImage({ src, ink, alt, className = '' }: { src: string; ink: 'mono' | 'color'; alt: string; className?: string }) {
  if (ink === 'mono') {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`bg-current text-gray-900 ${className}`}
        style={{ mask: `url("${src}") center / contain no-repeat`, WebkitMask: `url("${src}") center / contain no-repeat` }}
      />
    )
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={`object-contain ${className}`} loading="lazy" />
}
