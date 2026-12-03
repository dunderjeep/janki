/**
 * An inbox item kept as a note inside a project, not as a task or a
 * sub-project: a reference note (reference/<date>-<title>.org) listed on the
 * project's Documents tab, the way Mail files an email. It leaves the inbox.
 */
import { getProperty, noteAt } from 'notes/server'
import { fileReference } from '@/lib/reference'
import { ChainError } from './errors'
import { INBOX } from './gtd'
import { removeHeading } from './notesChains'

export async function noteInProject(uid: string, did: string, id: string, place: string, project: string): Promise<{ said: string }> {
  if (place !== 'life' && place !== 'money') throw new ChainError('Which list?')
  const found = await noteAt(did, INBOX)
  const h = found?.note.headings.find((x) => x.level === 1 && getProperty(x, 'CHAIN_ID') === id)
  if (!h) throw new ChainError('That item is no longer in the inbox', 404)
  const { label } = await fileReference(uid, did, `${place}:${project}`, {
    title: h.title, body: (h.body ?? '').trim(), from: 'Next inbox', date: new Date().toLocaleDateString('sv-SE'),
  })
  // It lives on as the note, so no copy in the Trash.
  await removeHeading(did, INBOX, id)
  return { said: `Kept as a note in ${label}` }
}
