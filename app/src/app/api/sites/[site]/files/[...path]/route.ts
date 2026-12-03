/**
 * PUBLIC, no sign-in: one image of a published writing page, by the exact
 * name writing.json gives (writing/<slug>.r<rev>.<n>.<ext>). Names are
 * matched against a strict pattern and looked up in the database (nothing
 * touches a filesystem), and only revs that have not been withdrawn exist.
 * A rev never changes, so the files are cached for good.
 */
import { NextRequest } from 'next/server'
import { imageResponse, notFound } from '@/lib/sites/http'
import { writingFile } from '@/lib/sites/writing'

export const dynamic = 'force-dynamic'

export async function GET(_: NextRequest, { params }: { params: Promise<{ site: string; path?: string[] }> }) {
  try {
    const { site, path } = await params
    const file = await writingFile(site, path)
    return file ? imageResponse(file.ext, file.bytes) : notFound()
  } catch (err) {
    console.error('[sites] writing file', err)
    return new Response('Unavailable\n', { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
  }
}
