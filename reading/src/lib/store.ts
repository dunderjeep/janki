/** The reading list, for one owner. */
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { AppError } from '@janki/app-kit/api'
import { db, readingHost } from '../host'
import { documents, type DocumentRow } from '../schema'

export type Kind = 'html' | 'markdown' | 'text' | 'pdf'
export const KINDS: Kind[] = ['html', 'markdown', 'text', 'pdf']
export type Source = 'mail' | 'upload' | 'paste'

export type DocumentSummary = {
  id: string; title: string; byline: string; source: Source; kind: Kind; words: number
  writtenAt: string | null; addedAt: string; openedAt: string | null; progress: number; finishedAt: string | null
  /** The folder it is filed in for reference, or null. */
  filedIn: string | null
  /** With a search: the words around the first match, the matches between \u0001 and \u0002. */
  snippet?: string
}

export type DocumentView = DocumentSummary & { sourceRef: string | null; body: string }

/** The largest file kept: a long PDF, not a scanned book. */
export const MAX_FILE = 40 * 1024 * 1024

const summary = (r: Omit<DocumentRow, 'ownerUid' | 'body' | 'plain' | 'file' | 'sourceRef'>): DocumentSummary => ({
  id: r.id, title: r.title, byline: r.byline, source: r.source as Source, kind: r.kind as Kind, words: r.words,
  writtenAt: r.writtenAt?.toISOString() ?? null, addedAt: r.addedAt.toISOString(), openedAt: r.openedAt?.toISOString() ?? null,
  progress: r.progress, finishedAt: r.finishedAt?.toISOString() ?? null, filedIn: r.filedIn,
})

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** The words without markup: what search and snippets read. */
export function plainOf(kind: Kind, body: string): string {
  if (kind === 'pdf') return ''
  let t = body
  if (kind === 'html') {
    t = t.replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/?(p|div|br|li|tr|h[1-6]|blockquote|table|ul|ol)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
      .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
        if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ' }
        return ENTITIES[e.toLowerCase()] ?? m
      })
  } else if (kind === 'markdown') {
    t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[#>*\-\s]+/gm, '').replace(/[*_`~]+/g, '')
  }
  return t.replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{2,}/g, '\n').trim()
}

const countWords = (plain: string) => plain.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length

const clean = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max)

export type NewDocument = {
  title: string; byline?: string; source: Source; sourceRef?: string | null
  kind: Kind; body?: string; file?: Buffer | null; writtenAt?: Date | null
}

/** Puts something on the list. Returns its id. */
export async function addDocument(uid: string, d: NewDocument): Promise<string> {
  if (!KINDS.includes(d.kind)) throw new AppError('Reading keeps HTML, Markdown, text and PDF')
  const body = d.kind === 'pdf' ? '' : (d.body ?? '')
  if (d.kind === 'pdf' ? !d.file?.length : !body.trim()) throw new AppError('There is nothing in it to read')
  if (d.file && d.file.length > MAX_FILE) throw new AppError('That file is over 40 MB')
  const id = nanoid()
  const plain = plainOf(d.kind, body)
  await db.insert(documents).values({
    id, ownerUid: uid, title: clean(d.title, 300) || '(untitled)', byline: clean(d.byline ?? '', 300),
    source: d.source, sourceRef: d.sourceRef ?? null, kind: d.kind, body,
    plain, file: d.kind === 'pdf' ? d.file! : null, words: countWords(plain), writtenAt: d.writtenAt ?? null,
  })
  return id
}

const listColumns = {
  id: documents.id, title: documents.title, byline: documents.byline, source: documents.source, kind: documents.kind,
  words: documents.words, writtenAt: documents.writtenAt, addedAt: documents.addedAt, openedAt: documents.openedAt,
  progress: documents.progress, finishedAt: documents.finishedAt, filedIn: documents.filedIn,
}

export type Shelf = 'unread' | 'filed' | 'finished' | 'all'

/**
 * The list: still to read (newest first), filed for reference (by folder),
 * finished, or everything. Filed ones are on neither To read nor Finished. `q` searches
 * titles, bylines and the words (whole words, any order; "quoted phrases" and
 * -not work, as in a web search), falling back to any text containing it, so a
 * part of a word still finds something. Best matches first.
 */
export async function listDocuments(uid: string, o: { shelf?: Shelf; q?: string } = {}): Promise<DocumentSummary[]> {
  const conds = [eq(documents.ownerUid, uid)]
  if (o.shelf === 'unread' || !o.shelf) conds.push(isNull(documents.finishedAt), isNull(documents.filedIn))
  if (o.shelf === 'finished') conds.push(isNotNull(documents.finishedAt), isNull(documents.filedIn))
  if (o.shelf === 'filed') conds.push(isNotNull(documents.filedIn))
  const q = o.q?.trim().slice(0, 200)
  if (!q) {
    const order = o.shelf === 'finished' ? [desc(documents.finishedAt)] : o.shelf === 'filed' ? [asc(documents.filedIn), desc(documents.addedAt)] : [desc(documents.addedAt)]
    const rows = await db.select(listColumns).from(documents).where(and(...conds)).orderBy(...order).limit(500)
    return rows.map(summary)
  }
  const vector = sql`to_tsvector('simple', ${documents.title} || ' ' || ${documents.byline} || ' ' || ${documents.plain})`
  const query = sql`websearch_to_tsquery('simple', ${q})`
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`
  conds.push(sql`(${vector} @@ ${query} or ${documents.title} ilike ${like} or ${documents.byline} ilike ${like} or ${documents.plain} ilike ${like})`)
  const rank = sql<number>`ts_rank(${vector}, ${query}) + case when ${documents.title} ilike ${like} then 1 else 0 end`
  const rows = await db.select({
    ...listColumns,
    // ts_headline marks whole-word matches; a part-word match gets the words around where it is, marked here.
    headline: sql<string>`ts_headline('simple', ${documents.plain}, ${query}, 'StartSel=' || chr(1) || ', StopSel=' || chr(2) || ', MaxWords=22, MinWords=8, MaxFragments=1')`,
    around: sql<string>`substr(${documents.plain}, greatest(1, strpos(lower(${documents.plain}), lower(${q})) - 70), 180)`,
  }).from(documents).where(and(...conds)).orderBy(desc(rank), desc(documents.addedAt)).limit(200)
  return rows.map(({ headline, around, ...r }) => ({ ...summary(r), snippet: r.kind === 'pdf' ? undefined : snippetOf(headline, around, q) }))
}

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** ts_headline's fragment when it marked a match; else the text around a part-word match, marked here; else nothing. */
function snippetOf(headline: string, around: string, q: string): string | undefined {
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
  if (headline.includes('\u0001')) return flat(headline)
  const re = new RegExp(escRe(q), 'gi')
  if (!re.test(around)) return undefined
  return `…${flat(around).replace(re, (m) => `\u0001${m}\u0002`)}…`
}

async function owned(uid: string, id: string): Promise<DocumentRow> {
  const [r] = await db.select().from(documents).where(and(eq(documents.id, id), eq(documents.ownerUid, uid)))
  if (!r) throw new AppError('That document is no longer here', 404)
  return r
}

/** One document, to read. Opening it notes when. */
export async function getDocument(uid: string, id: string): Promise<DocumentView> {
  const r = await owned(uid, id)
  const openedAt = new Date()
  await db.update(documents).set({ openedAt }).where(eq(documents.id, id))
  return { ...summary({ ...r, openedAt }), sourceRef: r.sourceRef, body: r.body }
}

/** A PDF's bytes, shown inline by the browser's own viewer. */
export async function documentFile(uid: string, id: string): Promise<Response> {
  const r = await owned(uid, id)
  if (r.kind !== 'pdf' || !r.file) throw new AppError('That document has no file', 404)
  const name = (r.sourceRef || `${r.title}.pdf`).replace(/[^\w .()-]+/g, '_')
  return new Response(new Uint8Array(r.file), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${name}"`,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

/** Renames it, keeps how far it was read, marks it finished (or not), or files it in a folder (null unfiles). */
export async function updateDocument(uid: string, id: string, b: Record<string, unknown>): Promise<DocumentSummary> {
  await owned(uid, id)
  const set: Partial<DocumentRow> = {}
  if (typeof b.title === 'string' && b.title.trim()) set.title = clean(b.title, 300)
  if (typeof b.progress === 'number' && Number.isFinite(b.progress)) set.progress = Math.min(1, Math.max(0, b.progress))
  if (typeof b.finished === 'boolean') {
    set.finishedAt = b.finished ? new Date() : null
    if (b.finished) set.progress = 1
  }
  if (b.filedIn === null) set.filedIn = null
  else if (typeof b.filedIn === 'string') {
    const folder = clean(b.filedIn, 60)
    if (!folder) throw new AppError('Name the folder to file it in')
    set.filedIn = folder
  }
  const [r] = await db.update(documents).set(set).where(eq(documents.id, id)).returning(listColumns)
  return summary(r)
}

export async function removeDocument(uid: string, id: string): Promise<{ ok: true }> {
  await owned(uid, id)
  await db.delete(documents).where(eq(documents.id, id))
  return { ok: true }
}

/** How many are still to read. */
export async function unreadCount(uid: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(documents).where(and(eq(documents.ownerUid, uid), isNull(documents.finishedAt), isNull(documents.filedIn)))
  return r?.n ?? 0
}

export type Folder = { name: string; count: number }

/**
 * Filed under a project: on the project's page (by the host), and filed here
 * in a folder named for it, so it is off To read and found under Filed.
 */
export async function fileUnderProject(uid: string, id: string, projectId: unknown): Promise<DocumentSummary> {
  await owned(uid, id)
  const host = readingHost()
  if (!host.projects || !host.attachToProject) throw new AppError('Projects are not available here')
  const project = (await host.projects(uid)).find((p) => p.id === projectId)
  if (!project) throw new AppError('That project is no longer there', 404)
  await host.attachToProject(uid, project.id, id)
  return updateDocument(uid, id, { filedIn: project.title })
}

/** The folders things are filed in, with how many in each, by name. */
export async function folders(uid: string): Promise<Folder[]> {
  const rows = await db.select({ name: documents.filedIn, count: sql<number>`count(*)::int` }).from(documents)
    .where(and(eq(documents.ownerUid, uid), isNotNull(documents.filedIn))).groupBy(documents.filedIn).orderBy(asc(documents.filedIn))
  return rows.map((r) => ({ name: r.name!, count: r.count }))
}

/** What a file is, from its name and type: the kinds Reading can show. */
export function kindOfFile(name: string, type: string): Kind | null {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  if (ext === 'pdf' || type === 'application/pdf') return 'pdf'
  if (['html', 'htm', 'xhtml'].includes(ext) || type === 'text/html') return 'html'
  if (['md', 'markdown', 'mdown'].includes(ext) || type === 'text/markdown') return 'markdown'
  if (['txt', 'text', 'org', 'rst', 'csv', 'log'].includes(ext) || type.startsWith('text/')) return 'text'
  return null
}

/** A title for a file: its HTML <title>, its first Markdown heading, or its name. */
export function titleOfFile(name: string, kind: Kind, body: string): string {
  if (kind === 'html') {
    const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(body)?.[1]
    const text = t?.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').trim()
    if (text) return text
  }
  if (kind === 'markdown') {
    const h = /^#\s+(.+)$/m.exec(body)?.[1]?.trim()
    if (h) return h
  }
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || name
}
