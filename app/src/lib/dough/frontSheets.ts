/**
 * Sheets workbooks linked to a front's or a project's page, kept beside the
 * page's other attachments (kind 'sheet'). A link, not a copy: the workbook
 * stays in Sheets, an edit on the page is an edit there, and a workbook
 * deleted in Sheets simply stops being listed here.
 */
import { sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { ChainError } from '@/lib/chains/store'

export type FrontSheet = {
  /** The link's id (to unlink with DELETE /api/dough/attachments/:id). */
  id: string
  workbookId: string
  title: string
  sheets: number
  updatedAt: string
}

type Row = { id: string; workbook_id: string; title: string; sheets: number; updated_at: string }

export async function listFrontSheets(uid: string, front: string): Promise<FrontSheet[]> {
  const { rows } = await db.execute<Row>(sql`
    select a.id, w.id as workbook_id, w.title,
           coalesce(jsonb_array_length(w.data->'sheetOrder'), 0)::int as sheets,
           to_char(w.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as updated_at
      from dough.front_attachments a
      join sheets.workbooks w on w.id = a.ref_id and w.owner_uid = a.owner_uid
     where a.owner_uid = ${uid} and a.front_id = ${front} and a.kind = 'sheet'
     order by a.created_at`)
  return rows.map((r) => ({ id: r.id, workbookId: r.workbook_id, title: r.title, sheets: Number(r.sheets), updatedAt: r.updated_at }))
}

export async function linkFrontSheet(uid: string, front: string, body: { workbookId?: unknown }): Promise<FrontSheet[]> {
  const ref = body.workbookId
  if (typeof ref !== 'string' || !/^[\w-]{1,64}$/.test(ref)) throw new ChainError('Which workbook?')
  const { rows } = await db.execute(sql`select 1 from sheets.workbooks where id = ${ref} and owner_uid = ${uid}`)
  if (!rows.length) throw new ChainError('That workbook is gone', 404)
  await db.execute(sql`
    insert into dough.front_attachments (id, owner_uid, front_id, kind, ref_id)
    values (${nanoid()}, ${uid}, ${front}, 'sheet', ${ref})
    on conflict do nothing`)
  return listFrontSheets(uid, front)
}
