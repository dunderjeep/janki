/**
 * Writing prompts: an inbox item that is an idea to write from, not a task.
 *
 * Processing one moves it into Scatterbrain, into a work called "Writing
 * prompts" (kind "scraps", made the first time). The item becomes a scene in
 * that work at status "idea", titled by the captured thing, with anything
 * written under it as its opening text. It leaves the inbox without a copy in
 * the Trash, since it lives on in Scatterbrain.
 */
import { and, asc, eq } from 'drizzle-orm'
import { getProperty, noteAt } from 'notes/server'
import { db } from '@/db'
import { sbItems as items, sbWorks as works } from '@/db/schema/scatterbrain'
import { countWords } from '@/lib/scatterbrain/orgMarkdown'
import { createItem, createWork } from '@/lib/scatterbrain/store'
import { ChainError } from './errors'
import { INBOX } from './gtd'
import { removeHeading } from './notesChains'

export const PROMPTS_WORK = 'Writing prompts'

/** The "Writing prompts" work, made on first use. The oldest wins if there are two. */
async function promptsWork(uid: string): Promise<string> {
  const [found] = await db
    .select({ id: works.id })
    .from(works)
    .where(and(eq(works.ownerUid, uid), eq(works.title, PROMPTS_WORK)))
    .orderBy(asc(works.createdAt))
    .limit(1)
  if (found) return found.id
  return (await createWork(uid, { title: PROMPTS_WORK, kind: 'scraps', logline: 'Ideas to write from, sent from the inbox in Next' })).id
}

/** Moves inbox item `id` into Scatterbrain's "Writing prompts". */
export async function toWritingPrompt(uid: string, did: string, id: string): Promise<{ said: string; workId: string; itemId: string }> {
  const found = await noteAt(did, INBOX)
  const hs = found?.note.headings ?? []
  const at = hs.findIndex((x) => getProperty(x, 'CHAIN_ID') === id)
  if (at < 0) throw new ChainError('That item is no longer in the inbox', 404)
  const h = hs[at]
  const workId = await promptsWork(uid)
  const { id: itemId } = await createItem(uid, workId, { kind: 'scene', title: h.title.slice(0, 300) || 'Prompt' })
  // Its text, and any headings under it as Markdown headings, so nothing written there is lost.
  const parts = [h.body?.trim() ?? '']
  for (let i = at + 1; i < hs.length && hs[i].level > h.level; i++) {
    parts.push(`${'#'.repeat(Math.min(6, hs[i].level - h.level))} ${hs[i].title}`, hs[i].body?.trim() ?? '')
  }
  const body = parts.filter(Boolean).join('\n\n')
  if (body) await db.update(items).set({ body, wordCount: countWords(body) }).where(eq(items.id, itemId))
  await removeHeading(did, INBOX, id)
  return { said: 'Now a writing prompt in Scatterbrain', workId, itemId }
}
