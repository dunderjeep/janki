/** Responses for published art files, shared by the public route and the owner's preview route. */
import { artFile, type ArtFileType } from './art'

/** The SVG can never run anything or fetch anything, even opened on its own. */
export const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox"

const IMAGE_TYPE: Record<Exclude<ArtFileType, 'svg'>, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

export function notFound(): Response {
  return new Response('Not found\n', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}

/** `segments` is the route's [...path]; anything but an exact manifest path is a 404. */
export async function serveArtFile(segments: string[] | undefined, owner: string | null, cache: string): Promise<Response> {
  // Every manifest path is exactly site-or-gallery / file; an encoded slash is not a path separator.
  if (!owner || segments?.length !== 2 || segments.some((s) => /[/\\]/.test(s))) return notFound()
  const path = segments.join('/')
  const file = await artFile(path, owner)
  if (!file) return notFound()
  const headers: Record<string, string> = {
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': '*',
  }
  if (file.type === 'svg') {
    headers['Content-Type'] = 'image/svg+xml; charset=utf-8'
    headers['Content-Security-Policy'] = SVG_CSP
    return new Response(file.body as string, { headers })
  }
  headers['Content-Type'] = IMAGE_TYPE[file.type]
  return new Response(new Uint8Array(file.body as Buffer), { headers })
}
