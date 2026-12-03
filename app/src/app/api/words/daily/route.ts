import { NextRequest, NextResponse } from 'next/server'
import { wordsToDaily, type Word } from '@/lib/words'
import { notesRoute } from '@/lib/notesHost'
import { dayParam } from '../../routine/day'

export const dynamic = 'force-dynamic'

/** Writes a word, or a juxtaposition of words, under the daily's "tilfeldig" heading: { date, words }. */
export async function POST(req: NextRequest) {
  const { date, words } = await req.json() as { date?: string; words?: Word[] }
  const ok = Array.isArray(words) && words.length > 0 && words.length <= 6 &&
    words.every((w) => typeof w?.word === 'string' && w.word.trim() && typeof (w.definition ?? '') === 'string')
  if (!ok) return NextResponse.json({ error: 'words: one to six words' }, { status: 400 })
  const clean = words!.map((w) => ({ word: w.word.replace(/[\r\n*]+/g, ' ').trim(), definition: (w.definition ?? '').replace(/[\r\n]+/g, ' ').trim(), date: null }))
  return notesRoute(async (did) => {
    await wordsToDaily(did, dayParam(date), clean)
    return { ok: true }
  })
}
