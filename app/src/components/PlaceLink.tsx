/**
 * A place, linked to its map on OpenStreetMap; a place that is already a link
 * (a video call, a venue's page) opens as itself.
 */
export function mapHref(place: string): string {
  const p = place.trim()
  return /^https?:\/\//i.test(p) ? p : `https://www.openstreetmap.org/search?query=${encodeURIComponent(p)}`
}

export function PlaceLink({ place, className = 'text-sky-700 underline' }: { place: string; className?: string }) {
  return (
    <a href={mapHref(place)} target="_blank" rel="noreferrer" className={className} title="Open on the map" onClick={(e) => e.stopPropagation()}>
      {place}
    </a>
  )
}
