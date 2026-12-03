/**
 * Signed in: edit one section of the doc a site's copy is published from, in
 * place on the site's page (lib/sites/web/cms.ts). The site is unchanged until
 * the doc is published again (POST /api/sites/<site>/publish).
 *
 *   GET ?key=about           the section's Markdown and the doc's version
 *   PUT {key, text, version} writes it back; 409 when the doc changed since
 */
import { NextRequest, NextResponse } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { saveSection, sectionForEdit } from '@/lib/sites/web/cms'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ site: string }> }

export async function GET(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const view = await sectionForEdit(uid, (await params).site, req.nextUrl.searchParams.get('key'))
    return NextResponse.json(view, { headers: { 'Cache-Control': 'private, no-store' } })
  })
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  return asUser(async (uid) => {
    const body = (await req.json().catch(() => ({}))) as { key?: unknown; text?: unknown; version?: unknown }
    const result = await saveSection(uid, (await params).site, body)
    return 'conflict' in result ? NextResponse.json(result, { status: 409 }) : result
  })
}
