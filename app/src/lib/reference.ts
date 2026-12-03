/**
 * Reference: things kept to find again, not to do. Mail files an email here
 * as a note (reference/<date>-<subject>.org, tagged :reference:, with an ID so
 * it can be linked), attaches the note to the page of the front or project it
 * belongs to, and can add a someday/maybe item there that links back to it.
 *
 * When it is not clear where something belongs, it goes to the catch-all: a
 * parked "Reference" project in Life, made the first time it is needed. Parked,
 * so it never asks for a next step; its page lists everything filed there.
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { createNote, getProperty, noteAt, updateNoteAt } from 'notes/server'
import { domainFor } from '@/lib/chains/domains'
import { addHeading, setField } from '@/lib/chains/notesChains'
import { loadFronts } from '@/lib/chains/store'
import type { ChainNode } from '@/lib/chains/tree'
import { stripLinks } from '@/lib/orgDailies'
import '@/lib/joblowskiHost'
import { fileEmail, jobsToFileTo } from 'joblowski/server'
import { STATUSES, STATUS_LABEL } from 'joblowski/types'

/** A job's statuses, offered as its email is filed (a "no thanks": rejected). */
const JOB_STATUSES = STATUSES.map((key) => ({ key, label: STATUS_LABEL[key] }))

export const CATCH_ALL = 'catchall'
const CATCH_ALL_TITLE = 'Reference'

export type Place = { key: string; label: string; group?: string; section?: string; match?: string[]; statuses?: { key: string; label: string }[]; status?: string }

const open = (n: ChainNode) => !n.done

async function lifeFronts(did: string) {
  return loadFronts(did, domainFor('life')!)
}

/** The catch-all project's id, making it the first time. */
async function catchAll(did: string): Promise<string> {
  const found = (await lifeFronts(did)).find((f) => f.title === CATCH_ALL_TITLE && !f.todo)
  if (found) return found.id
  const life = domainFor('life')!
  const id = await addHeading(did, life.file, null, 'last', CATCH_ALL_TITLE, '')
  await setField(did, life.file, id, 'parked', 't')
  await setField(did, life.file, id, 'PURPOSE', 'Things kept to find again, filed when it was not clear where they belong')
  return id
}

/** The catch-all first, then the money fronts, then Life's projects, then the jobs in Joblowski. */
export async function referencePlaces(uid: string, did: string): Promise<Place[]> {
  const money = await loadFronts(did, domainFor('money')!)
  const life = await lifeFronts(did)
  const label = (n: ChainNode) => stripLinks(n.title) || '(untitled)'
  return [
    { key: CATCH_ALL, label: 'Reference (not sure where)' },
    ...money.filter(open).map((n) => ({ key: `money:${n.id}`, label: label(n), group: 'Money' })),
    ...life.filter((n) => open(n) && !n.todo && n.title !== CATCH_ALL_TITLE).map((n) => ({ key: `life:${n.id}`, label: label(n), group: 'Life' })),
    ...(await jobsToFileTo(uid)).map((j) => ({ key: `job:${j.id}`, label: j.label, section: 'Job', match: [j.company], statuses: JOB_STATUSES, status: j.status })),
  ]
}

const slug = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'reference'

const flat = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()

/** Keeps an email (or anything) as reference under a place. Returns the place's name. */
export async function fileReference(uid: string, did: string, place: string,
  item: { title: string; body: string; from: string; date: string | null; someday?: string; status?: string }): Promise<{ label: string; status?: string }> {
  // A job: the email is kept with it in Joblowski, under the job's Emails.
  const job = /^job:([\w-]{1,64})$/.exec(place)
  if (job) {
    if (item.someday?.trim()) throw new Error('A job keeps no someday items: leave that box empty')
    return fileEmail(uid, job[1], item)
  }
  let domainKey: 'life' | 'money'
  let frontId: string
  if (place === CATCH_ALL) {
    domainKey = 'life'
    frontId = await catchAll(did)
  } else {
    const m = /^(life|money):([\w-]{1,64})$/.exec(place)
    if (!m) throw new Error('No such place to file it')
    domainKey = m[1] as 'life' | 'money'
    frontId = m[2]
  }
  const domain = domainFor(domainKey)!
  // A front, or a project anywhere under one (a sub-project has a page of its own too).
  const find = (ns: ChainNode[]): ChainNode | undefined => {
    for (const n of ns) { if (n.id === frontId) return n; const c = find(n.children); if (c) return c }
  }
  const front = find(await loadFronts(did, domain))
  if (!front) throw new Error('That front or project is no longer there')

  // The note, at a path of its own.
  const date = item.date ?? new Date().toLocaleDateString('sv-SE')
  const base = `reference/${date}-${slug(item.title)}`
  let path = `${base}.org`
  for (let i = 2; await noteAt(did, path); i++) path = `${base}-${i}.org`
  const id = randomUUID()
  // Indented, so a line of the email that starts "* " stays text, not a heading.
  const body = item.body.split('\n').map((l) => (l ? `  ${l}` : l)).join('\n')
  await createNote(did, path, [
    ':PROPERTIES:', `:ID: ${id}`, `:FROM: ${flat(item.from)}`, `:SENT: ${date}`, ':END:',
    `#+title: ${flat(item.title)}`, '#+filetags: :reference:', '', body, '',
  ].join('\n'))

  await db.execute(sql`
    insert into dough.front_attachments (id, owner_uid, front_id, kind, ref_id)
    values (${nanoid()}, ${uid}, ${frontId}, 'note', ${id})
    on conflict do nothing`)

  // Someday/maybe, on the same front, pointing at the note.
  if (item.someday?.trim()) {
    const step = await addHeading(did, domain.file, frontId, 'last', flat(item.someday), 'SOMEDAY')
    await updateNoteAt(did, domain.file, (note) => {
      const h = note.headings.find((x) => getProperty(x, 'CHAIN_ID') === step)
      if (h) h.body = `  See [[id:${id}][${flat(item.title).replace(/[[\]]/g, '')}]]`
    })
  }
  return { label: place === CATCH_ALL ? CATCH_ALL_TITLE : stripLinks(front.title) }
}
