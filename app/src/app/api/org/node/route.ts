import { NextRequest, NextResponse } from 'next/server'
import { AppError } from '@janki/app-kit/api'
import { nodeText, readFile, rkeyAt, setNodeText } from 'notes/server'
import { currentDid, syncNotes } from '@/lib/notesHost'
import { readOrgNodes } from '@/lib/orgRoam'

export const dynamic = 'force-dynamic'

const ORG_ID = /^[0-9a-fA-F-]{36}$/

const refusal = (err: unknown) => {
  if (err instanceof AppError) return NextResponse.json({ error: err.message }, { status: err.status })
  console.error('[org/node]', err)
  return NextResponse.json({ error: 'Something went wrong on the server' }, { status: 500 })
}

/**
 * A note's text for the canvas card: everything under its heading, never its
 * heading line, planning or property drawer, where the ID lives.
 */
export async function GET(req: NextRequest) {
  const did = await currentDid()
  if (!did) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // ?file=<path> finds the file's own note, for an org `file:` link.
  // ?rkey=<key> reads a whole file by its record key, for a search hit with no org id.
  const file = req.nextUrl.searchParams.get('file')
  const rkey = req.nextUrl.searchParams.get('rkey')
  let id = req.nextUrl.searchParams.get('id') ?? ''
  if (!file && !rkey && !ORG_ID.test(id)) return NextResponse.json({ error: 'id must be an org id' }, { status: 400 })
  try {
    await syncNotes(did)
    const whole = async (key: string) => {
      const f = await readFile(did, key)
      return NextResponse.json({ id: f.rkey, rkey: f.rkey, title: f.title || f.path || f.rkey, text: f.text, sha: f.sha, file: f.path ?? '', modified: false })
    }
    if (rkey) return await whole(rkey)
    const nodes = await readOrgNodes(did)
    if (file) {
      const n = nodes.find((x) => x.file === file && x.level === 0)
      // A file with no :ID: at its top is not an org-roam node; show the whole file.
      if (!n) return await whole(await rkeyAt(did, file))
      id = n.id
    }
    const { text, path } = await nodeText(did, id)
    const title = nodes.find((x) => x.id === id)?.title ?? path ?? id
    return NextResponse.json({ id, title, text, file: path ?? '', modified: false })
  } catch (err) {
    return refusal(err)
  }
}

/** Saves the card's text, unless the note changed since the card opened (409). */
export async function POST(req: NextRequest) {
  const did = await currentDid()
  if (!did) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id, expected, text } = await req.json()
  if (typeof id !== 'string' || !ORG_ID.test(id)) return NextResponse.json({ error: 'id must be an org id' }, { status: 400 })
  if (typeof expected !== 'string' || typeof text !== 'string') {
    return NextResponse.json({ error: 'expected and text are required' }, { status: 400 })
  }
  try {
    return NextResponse.json(await setNodeText(did, id, expected, text))
  } catch (err) {
    return refusal(err)
  }
}
