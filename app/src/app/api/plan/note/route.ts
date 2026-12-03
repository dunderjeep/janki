import { NextRequest, NextResponse } from 'next/server'
import { readPlanNote, savePlanNote } from '@/lib/plan'
import { notesRoute } from '@/lib/notesHost'

export const dynamic = 'force-dynamic'

/** One of the plan notes as org text: ?path=this_week.org */
export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get('path') ?? ''
  return notesRoute((did) => readPlanNote(did, path))
}

/** Saves a plan note's text unless it changed since it was read (409 with the current text), or force. */
export async function PUT(req: NextRequest) {
  const { path, text, expectedSha, force } = await req.json()
  if (typeof path !== 'string' || typeof text !== 'string') return NextResponse.json({ error: 'path and text are required' }, { status: 400 })
  return notesRoute(async (did) => {
    const r = await savePlanNote(did, path, text, typeof expectedSha === 'string' ? expectedSha : null, force === true)
    return r.ok ? r : NextResponse.json(r, { status: 409 })
  })
}
