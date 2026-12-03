import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'

/**
 * Excalidraw's hand-drawn fonts, served from the installed package rather
 * than its CDN, so drawing works with no internet (e.g. iPad over Tailscale).
 * The editor sets window.EXCALIDRAW_ASSET_PATH = '/excalidraw-assets/'.
 */
const FONT_DIR = [
  path.join(process.cwd(), 'node_modules/@excalidraw/excalidraw/dist/prod/fonts'),
  path.join(process.cwd(), '../node_modules/@excalidraw/excalidraw/dist/prod/fonts'),
].find((d) => existsSync(d))

type Ctx = { params: Promise<{ path: string[] }> }

export async function GET(_: NextRequest, { params }: Ctx) {
  const parts = (await params).path
  if (!FONT_DIR || parts.some((p) => p === '..' || p.includes('/') || p.includes('\\'))) {
    return new Response('Not found', { status: 404 })
  }
  const file = path.join(FONT_DIR, ...parts)
  if (!file.startsWith(FONT_DIR + path.sep) || !file.endsWith('.woff2')) return new Response('Not found', { status: 404 })
  try {
    const bytes = await readFile(file)
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=31536000, immutable' },
    })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
