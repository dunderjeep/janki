/**
 * Notes as files to open, edit and look around: what an editor of whole notes
 * needs (the Org app). A note is addressed by its record key; its text is the
 * org text exportOrg() gives, and saving it goes through replaceNoteText(), so
 * an edit made elsewhere since the editor loaded it is never overwritten.
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { AppError } from '@janki/app-kit/api'
import { db } from '../host'
import { orgText } from './org'
import { getNote } from './store'
import { createNote, noteAt, replaceNoteText, textSha, type TextSave } from './tasks'
import { NOTE, type Property } from './types'

export type NoteFile = {
  rkey: string
  path: string | null
  title: string
  text: string
  sha: string
  updatedAt: string
}

/** A note's whole text, with the fingerprint a save must quote back. */
export async function readFile(did: string, rkey: string): Promise<NoteFile> {
  const { rows: [row] } = await db.execute<{ updated_at: string }>(sql`
    SELECT updated_at FROM notes.records WHERE did = ${did} AND collection = ${NOTE} AND rkey = ${rkey}`)
  const { value } = await getNote(did, rkey)
  const text = orgText(value)
  return { rkey, path: value.path ?? null, title: value.title, text, sha: textSha(text), updatedAt: row?.updated_at ?? value.createdAt }
}

/** Saves a note's whole text; ok: false (with the note as it is now) if it changed since `expectedSha`, unless `force`. */
export async function saveFile(did: string, rkey: string, text: string, expectedSha: string | null, force = false): Promise<TextSave> {
  const { value } = await getNote(did, rkey)
  if (!value.path) throw new AppError('This note has no file path, so it cannot be edited as text')
  return replaceNoteText(did, value.path, text, expectedSha, force)
}

/** The record key of the note at a path, for a `file:` link. */
export async function rkeyAt(did: string, path: string): Promise<string> {
  const found = await noteAt(did, path)
  if (!found) throw new AppError(`No note at ${path}`, 404)
  return found.rkey
}

/** Where a link or heading lands: a note, and the heading in it (0 is the note itself). */
export type Place = { rkey: string; idx: number; path: string | null; noteTitle: string; title: string }

/** Where an org id lives. */
export async function placeOf(did: string, id: string): Promise<Place> {
  const { rows: [row] } = await db.execute<{ rkey: string; idx: number; title: string; path: string | null; note_title: string }>(sql`
    SELECT h.rkey, h.idx, h.title, r.value->>'path' AS path, r.value->>'title' AS note_title
      FROM notes.headings h JOIN notes.records r USING (did, collection, rkey)
     WHERE h.did = ${did} AND h.org_id = ${id} ORDER BY h.idx LIMIT 1`)
  if (!row) throw new AppError('No note has that ID', 404)
  return { rkey: row.rkey, idx: row.idx, path: row.path, noteTitle: row.note_title, title: row.title }
}

export type OutlineEntry = { idx: number; level: number; title: string; todo: string | null; orgId: string | null; tags: string[] }

/** One link out of the note, to one target, however many times it is written. */
export type LinkOut = Partial<Place> & { orgId: string; description: string | null; label: string | null; count: number; resolved: boolean }

/** One place in another note that links into this one. */
export type LinkIn = Place & { description: string | null; label: string | null; to: string }

export type FileMeta = {
  rkey: string
  path: string | null
  title: string
  tags: string[]
  properties: Property[]
  createdAt: string
  updatedAt: string
  outline: OutlineEntry[]
  links: LinkOut[]
  backlinks: LinkIn[]
}

/**
 * What surrounds a note: its headings, the notes it links to, and the places
 * in other notes that link to it (to the note or to any heading in it).
 */
export async function fileMeta(did: string, rkey: string): Promise<FileMeta> {
  const { value } = await getNote(did, rkey)
  const [rec, outline, out, back] = await Promise.all([
    db.execute<{ updated_at: string }>(sql`
      SELECT updated_at FROM notes.records WHERE did = ${did} AND collection = ${NOTE} AND rkey = ${rkey}`),
    db.execute<{ idx: number; level: number; title: string; todo: string | null; org_id: string | null; tags: string[] }>(sql`
      SELECT idx, level, title, todo, org_id, tags FROM notes.headings
       WHERE did = ${did} AND collection = ${NOTE} AND rkey = ${rkey} AND idx > 0 ORDER BY idx`),
    db.execute<{ org_id: string; description: string | null; label: string | null; rkey: string | null; idx: number | null; title: string | null; path: string | null; note_title: string | null }>(sql`
      SELECT l.target_org_id AS org_id, l.description, l.label, t.rkey, t.idx, t.title, r.value->>'path' AS path, r.value->>'title' AS note_title
        FROM notes.links l
        LEFT JOIN LATERAL (
          SELECT h.rkey, h.idx, h.title FROM notes.headings h
           WHERE h.did = l.did AND h.org_id = l.target_org_id ORDER BY h.idx LIMIT 1) t ON true
        LEFT JOIN notes.records r ON r.did = l.did AND r.collection = ${NOTE} AND r.rkey = t.rkey
       WHERE l.did = ${did} AND l.collection = ${NOTE} AND l.rkey = ${rkey}
       ORDER BY l.idx`),
    db.execute<{ rkey: string; idx: number; title: string; path: string | null; note_title: string; description: string | null; label: string | null; to_title: string }>(sql`
      SELECT DISTINCT ON (l.rkey, l.idx, l.target_org_id)
             l.rkey, l.idx, s.title, r.value->>'path' AS path, r.value->>'title' AS note_title, l.description, l.label, t.title AS to_title
        FROM notes.headings t
        JOIN notes.links l ON l.did = t.did AND l.target_org_id = t.org_id
        JOIN notes.headings s ON s.did = l.did AND s.collection = l.collection AND s.rkey = l.rkey AND s.idx = l.idx
        JOIN notes.records r ON r.did = l.did AND r.collection = l.collection AND r.rkey = l.rkey
       WHERE t.did = ${did} AND t.collection = ${NOTE} AND t.rkey = ${rkey} AND t.org_id IS NOT NULL AND l.rkey <> ${rkey}
       ORDER BY l.rkey, l.idx, l.target_org_id`),
  ])

  const links = new Map<string, LinkOut>()
  for (const r of out.rows) {
    const seen = links.get(r.org_id)
    if (seen) { seen.count++; continue }
    links.set(r.org_id, {
      orgId: r.org_id, description: r.description, label: r.label, count: 1, resolved: r.rkey !== null,
      ...(r.rkey !== null ? { rkey: r.rkey, idx: r.idx!, path: r.path, noteTitle: r.note_title ?? '', title: r.title ?? '' } : {}),
    })
  }

  return {
    rkey,
    path: value.path ?? null,
    title: value.title,
    tags: value.tags ?? [],
    properties: value.properties ?? [],
    createdAt: value.createdAt,
    updatedAt: rec.rows[0]?.updated_at ?? value.updatedAt ?? value.createdAt,
    outline: outline.rows.map((h) => ({ idx: h.idx, level: h.level, title: h.title, todo: h.todo, orgId: h.org_id, tags: h.tags ?? [] })),
    links: [...links.values()],
    backlinks: back.rows
      .map((r) => ({ rkey: r.rkey, idx: r.idx, path: r.path, noteTitle: r.note_title, title: r.title, description: r.description, label: r.label, to: r.to_title }))
      .sort((a, b) => a.noteTitle.localeCompare(b.noteTitle) || a.idx - b.idx),
  }
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60) || 'note'
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Makes a new note with an ID of its own, at a path made from its title (folder optional). */
export async function newFile(did: string, title: string, folder = ''): Promise<{ rkey: string; id: string; path: string }> {
  const name = flat(title)
  if (!name) throw new AppError('A note needs a title')
  if (name.length > 200) throw new AppError('That title is too long')
  const dir = folder.replace(/^\/+|\/+$/g, '')
  if (dir && !/^[\w-]+(\/[\w-]+)*$/.test(dir)) throw new AppError('A folder is letters, digits, - and _, separated by /')
  const base = `${dir ? `${dir}/` : ''}${slug(name)}`
  let path = `${base}.org`
  for (let i = 2; await noteAt(did, path); i++) path = `${base}_${i}.org`
  const id = randomUUID()
  await createNote(did, path, [':PROPERTIES:', `:ID: ${id}`, ':END:', `#+title: ${name}`, '', ''].join('\n'))
  return { rkey: await rkeyAt(did, path), id, path }
}
