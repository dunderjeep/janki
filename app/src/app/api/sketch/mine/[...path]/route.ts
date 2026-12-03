import { NextRequest } from 'next/server'
import { asUser } from '@/lib/sketch/store'
import { serveArtFile } from '@/lib/sketch/artHttp'

/** The signed-in person's own published files (the same paths as the public route), for the Slots and Gallery views. */
export async function GET(_: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  return asUser(async (uid) => serveArtFile((await params).path, uid, 'private, max-age=31536000, immutable'))
}
