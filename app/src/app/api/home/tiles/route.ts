/**
 * Your edits to the home screen's tiles, and your placeholder tiles.
 *
 * GET    → { tiles: HomeTileRow[] }
 * PUT    { href, title?, subtitle?, description?, glyph?, image?, tile?, link? }
 *        saves the edits to one tile (null or "" puts a field back to the app's own)
 * POST   { title?, … } makes a placeholder tile and returns it
 * DELETE ?href=… forgets the edits to a tile, or deletes a placeholder
 */
import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { auth } from '@/auth'
import { db } from '@/db'
import { homeTiles } from '@/db/schema/janki'

export const dynamic = 'force-dynamic'

const TEXT = ['title', 'subtitle', 'description', 'glyph', 'tile', 'link'] as const
/** An uploaded picture is shrunk in the browser first; this is a backstop. */
const MOST_IMAGE = 400_000

function fields(body: Record<string, unknown>) {
  const out: Partial<Record<(typeof TEXT)[number] | 'image', string | null>> = {}
  for (const k of TEXT) {
    if (!(k in body)) continue
    const v = body[k]
    out[k] = typeof v === 'string' && v.trim() ? v.trim().slice(0, k === 'description' ? 2000 : 200) : null
  }
  if ('link' in out && out.link && !/^(\/|https?:\/\/)/.test(out.link)) throw new Error('A link starts with / or http(s)://')
  if ('image' in body) {
    const v = body.image
    if (typeof v !== 'string' || !v.trim()) out.image = null
    else if (v.length > MOST_IMAGE) throw new Error('That picture is too big')
    else if (!/^(\/|https?:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/.test(v)) throw new Error('A picture is a URL or an uploaded image')
    else out.image = v
  }
  return out
}

async function uid() {
  return (await auth())?.user?.id ?? null
}

export async function GET() {
  const owner = await uid()
  if (!owner) return NextResponse.json({ tiles: [] })
  const tiles = await db.select().from(homeTiles).where(eq(homeTiles.ownerUid, owner)).orderBy(homeTiles.createdAt)
  return NextResponse.json({ tiles }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PUT(req: NextRequest) {
  const owner = await uid()
  if (!owner) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
  const body = await req.json().catch(() => ({}))
  if (typeof body.href !== 'string' || !body.href) return NextResponse.json({ error: 'href is required' }, { status: 400 })
  let f
  try { f = fields(body) } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }) }
  const placeholder = body.href.startsWith('placeholder:')
  const [row] = await db.insert(homeTiles)
    .values({ ownerUid: owner, href: body.href, placeholder, ...f })
    .onConflictDoUpdate({ target: [homeTiles.ownerUid, homeTiles.href], set: { ...f, updatedAt: new Date() } })
    .returning()
  return NextResponse.json({ tile: row })
}

export async function POST(req: NextRequest) {
  const owner = await uid()
  if (!owner) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
  const body = await req.json().catch(() => ({}))
  let f
  try { f = fields(body) } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }) }
  const [row] = await db.insert(homeTiles)
    .values({ ownerUid: owner, href: `placeholder:${randomUUID()}`, placeholder: true, ...f })
    .returning()
  return NextResponse.json({ tile: row })
}

export async function DELETE(req: NextRequest) {
  const owner = await uid()
  if (!owner) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
  const href = req.nextUrl.searchParams.get('href') ?? ''
  await db.delete(homeTiles).where(and(eq(homeTiles.ownerUid, owner), eq(homeTiles.href, href)))
  return NextResponse.json({ ok: true })
}
