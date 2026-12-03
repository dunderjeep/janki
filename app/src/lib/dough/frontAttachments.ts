/**
 * Porcupin pins, Scatterbrain items, reference notes and Reading documents attached to a front's or a project's
 * page. They are references, not copies: the pin or the document stays where
 * it lives, and one deleted there simply stops being listed here.
 */
import { sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { ChainError } from '@/lib/chains/store'
import { didForUser } from '@/lib/notesHost'

/** note: a note kept as reference, filed from Mail (see lib/reference). reading: a document in Reading. */
export type AttachmentKind = 'pin' | 'scatterbrain' | 'note' | 'reading'

/** One attached thing, as the Documents tab shows it. */
export type FrontAttachment = {
  id: string
  kind: AttachmentKind
  refId: string
  title: string
  /** The pin's source site, or the Scatterbrain work it is in. */
  detail: string
  /** Scatterbrain only: what the doc editor needs. */
  workId: string | null
  words: number | null
  updatedAt: string | null
}

/** Something that could be attached, from the picker's search. */
export type Attachable = Omit<FrontAttachment, 'id'>

const kindOf = (v: unknown): AttachmentKind => {
  if (v !== 'pin' && v !== 'scatterbrain' && v !== 'note' && v !== 'reading') throw new ChainError('kind must be pin, scatterbrain, note or reading')
  return v
}
const refOf = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[\w-]{1,64}$/.test(v)) throw new ChainError('Unknown item')
  return v
}

type Row = {
  id: string; kind: AttachmentKind; ref_id: string; title: string | null; detail: string | null
  work_id: string | null; words: number | null; updated_at: string | null
}

const toAttachment = (r: Row): FrontAttachment => ({
  id: r.id, kind: r.kind, refId: r.ref_id, title: r.title || 'Untitled', detail: r.detail ?? '',
  workId: r.work_id, words: r.words, updatedAt: r.updated_at,
})

/** Pins show their title, else the file name; the detail is the site a link came from. */
const PIN_TITLE = sql`coalesce(nullif(p.title, ''), p.filename)`
const PIN_DETAIL = sql`coalesce(substring(p.source_url from '^https?://(?:www\\.)?([^/]+)'), 'Porcupin')`

export async function listAttachments(uid: string, front: string): Promise<FrontAttachment[]> {
  // A note belongs to the person's notes identity, not the janki user id.
  const did = (await didForUser(uid)) ?? ''
  const { rows } = await db.execute<Row>(sql`
    select a.id, a.kind, a.ref_id,
           case a.kind when 'pin' then ${PIN_TITLE} when 'note' then n.title when 'reading' then r.title else i.title end as title,
           case a.kind when 'pin' then ${PIN_DETAIL}
                       when 'reading' then concat_ws(' · ', nullif(r.byline, ''), to_char(coalesce(r.written_at, r.added_at), 'YYYY-MM-DD'))
                       when 'note' then concat_ws(' · ', nullif(n.properties->>'FROM', ''), nullif(n.properties->>'SENT', ''))
                       else w.title end as detail,
           i.work_id, i.word_count as words, i.updated_at::text as updated_at
      from dough.front_attachments a
      left join porcupin.pins p on a.kind = 'pin' and p.id = a.ref_id and p.owner_uid = a.owner_uid
      left join scatterbrain.items i on a.kind = 'scatterbrain' and i.id = a.ref_id
      left join scatterbrain.works w on w.id = i.work_id and w.owner_uid = a.owner_uid
      left join notes.headings n on a.kind = 'note' and n.did = ${did} and n.idx = 0 and n.org_id = a.ref_id
      left join reading.documents r on a.kind = 'reading' and r.id = a.ref_id and r.owner_uid = a.owner_uid
     where a.owner_uid = ${uid} and a.front_id = ${front}
       and (p.id is not null or w.id is not null or n.org_id is not null or r.id is not null)
     order by a.created_at desc`)
  return rows.map(toAttachment)
}

export async function addAttachment(uid: string, front: string, body: { kind?: unknown; refId?: unknown }): Promise<FrontAttachment[]> {
  const kind = kindOf(body.kind)
  const refId = refOf(body.refId)
  const { rows } = kind === 'pin'
    ? await db.execute(sql`select 1 from porcupin.pins where id = ${refId} and owner_uid = ${uid}`)
    : kind === 'reading'
    ? await db.execute(sql`select 1 from reading.documents where id = ${refId} and owner_uid = ${uid}`)
    : kind === 'note'
    ? await db.execute(sql`select 1 from notes.headings where did = ${(await didForUser(uid)) ?? ''} and idx = 0 and org_id = ${refId}`)
    : await db.execute(sql`
        select 1 from scatterbrain.items i join scatterbrain.works w on w.id = i.work_id
         where i.id = ${refId} and w.owner_uid = ${uid}`)
  if (!rows.length) throw new ChainError('Not found', 404)
  await db.execute(sql`
    insert into dough.front_attachments (id, owner_uid, front_id, kind, ref_id)
    values (${nanoid()}, ${uid}, ${front}, ${kind}, ${refId})
    on conflict do nothing`)
  return listAttachments(uid, front)
}

/** Takes it off the page only; the pin or document itself is untouched. */
export async function removeAttachment(uid: string, id: string) {
  const { rowCount } = await db.execute(sql`delete from dough.front_attachments where id = ${id} and owner_uid = ${uid}`)
  if (!rowCount) throw new ChainError('Not found', 404)
  return { ok: true }
}

const PER_KIND = 12

/**
 * Pins, Scatterbrain items and Reading documents whose title (or a pin's file name, description
 * or link) has every word typed. With nothing typed, the latest of each.
 */
export async function searchAttachables(uid: string, q: string): Promise<Attachable[]> {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8)
  const all = (text: ReturnType<typeof sql>) =>
    words.length ? sql.join(words.map((w) => sql`${text} ilike ${'%' + w.replace(/[\\%_]/g, '\\$&') + '%'}`), sql` and `) : sql`true`

  const [pins, items, reads] = await Promise.all([
    db.execute<Row>(sql`
      select 'pin' as kind, p.id as ref_id, ${PIN_TITLE} as title, ${PIN_DETAIL} as detail,
             null as work_id, null::int as words, null as updated_at
        from porcupin.pins p
       where p.owner_uid = ${uid}
         and ${all(sql`(coalesce(p.title, '') || ' ' || p.filename || ' ' || coalesce(p.description, '') || ' ' || coalesce(p.source_url, ''))`)}
       order by p.updated_at desc limit ${PER_KIND}`),
    db.execute<Row>(sql`
      select 'scatterbrain' as kind, i.id as ref_id, i.title, w.title as detail,
             i.work_id, i.word_count as words, i.updated_at::text as updated_at
        from scatterbrain.items i join scatterbrain.works w on w.id = i.work_id
       where w.owner_uid = ${uid} and ${all(sql`(i.title || ' ' || w.title)`)}
       order by i.updated_at desc limit ${PER_KIND}`),
    db.execute<Row>(sql`
      select 'reading' as kind, r.id as ref_id, r.title,
             concat_ws(' · ', nullif(r.byline, ''), to_char(coalesce(r.written_at, r.added_at), 'YYYY-MM-DD')) as detail,
             null as work_id, null::int as words, null as updated_at
        from reading.documents r
       where r.owner_uid = ${uid} and ${all(sql`(r.title || ' ' || r.byline)`)}
       order by r.added_at desc limit ${PER_KIND}`),
  ])
  return [...pins.rows, ...items.rows, ...reads.rows].map((r): Attachable => ({
    kind: r.kind, refId: r.ref_id, title: r.title || 'Untitled', detail: r.detail ?? '',
    workId: r.work_id, words: r.words, updatedAt: r.updated_at,
  }))
}
