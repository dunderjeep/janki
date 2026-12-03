/**
 * Sheets' HTTP API. A host mounts it at /api/sheets/[...path]:
 *
 *   export { GET, POST, PUT, PATCH, DELETE } from 'sheets/api'
 */
import { createApi, AppError, type Route } from '@janki/app-kit/api'
import { sheetsHost } from './host'
import { exportWorkbook, FORMATS, importWorkbook, IMPORTS, type Format, type UWorkbook } from './lib/convert'
import {
  copyWorkbook, createWorkbook, getWorkbook, listWorkbooks, MAX_FILE, removeWorkbook, renameWorkbook, saveWorkbook,
} from './lib/store'

/** Everything the Sheets page starts with. */
export async function sheetsPageData(uid: string) {
  return { workbooks: await listWorkbooks(uid) }
}

/** A name safe to put in Content-Disposition, plus the full one for browsers that read filename*. */
function disposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

const routes: Route[] = [
  ['GET', 'books', async ({ uid, q }) => ({ workbooks: await listWorkbooks(uid, q.get('q') ?? undefined) })],
  // body: { title?, data? } — data to keep a copy of an editor's workbook (after a clash, say).
  ['POST', 'books', async ({ uid, body }) => {
    const b = await body()
    return { id: await createWorkbook(uid, { title: b.title, data: b.data ? (b.data as UWorkbook) : undefined }) }
  }],
  // A file, as multipart form data: file.
  ['POST', 'books/import', async ({ uid, req }) => {
    const form = await req.formData().catch(() => null)
    const file = form?.get('file')
    if (!file || typeof file === 'string') throw new AppError('Choose a file to open')
    if (file.size > MAX_FILE) throw new AppError('That file is over 20 MB')
    if (!IMPORTS.test(file.name)) throw new AppError('Sheets opens .xlsx, .xls, .ods, .csv and .tsv files')
    const title = file.name.replace(IMPORTS, '').trim() || 'Imported'
    let data
    try {
      data = importWorkbook(Buffer.from(await file.arrayBuffer()), file.name, 'import', title)
    } catch (e) {
      console.warn('[sheets] import', file.name, e)
      throw new AppError('That file could not be read as a spreadsheet')
    }
    return { id: await createWorkbook(uid, { title, data, sourceName: file.name }) }
  }],
  ['GET', 'books/:id', async ({ uid, p }) => getWorkbook(uid, p.id)],
  // body: { data, version }. 409 if it changed elsewhere since `version`.
  ['PUT', 'books/:id', async ({ uid, p, body }) => saveWorkbook(uid, p.id, await body())],
  // body: { title }
  ['PATCH', 'books/:id', async ({ uid, p, body }) => renameWorkbook(uid, p.id, await body())],
  ['POST', 'books/:id/copy', async ({ uid, p }) => ({ id: await copyWorkbook(uid, p.id) })],
  ['DELETE', 'books/:id', async ({ uid, p }) => removeWorkbook(uid, p.id)],
  // ?format=xlsx|ods|csv, and for csv &sheet=<sheet id> (else the first).
  ['GET', 'books/:id/export', async ({ uid, p, q }) => {
    const format = q.get('format') as Format
    if (!(format in FORMATS)) throw new AppError('Export as xlsx, ods or csv')
    const wb = await getWorkbook(uid, p.id, { touch: false })
    const sheet = q.get('sheet') ?? undefined
    const bytes = exportWorkbook(wb.data, format, sheet)
    const base = wb.title.replace(/[/\\?%*:|"<>]/g, '-').trim() || 'workbook'
    const sheetName = format === 'csv' ? wb.data.sheets[sheet ?? '']?.name ?? wb.data.sheets[wb.data.sheetOrder[0]]?.name : null
    const name = `${base}${sheetName && wb.data.sheetOrder.length > 1 ? ` - ${sheetName.replace(/[/\\?%*:|"<>]/g, '-')}` : ''}.${format}`
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': FORMATS[format].mime, 'Content-Disposition': disposition(name), 'Cache-Control': 'no-store' },
    })
  }],
]

export const { GET, POST, PUT, PATCH, DELETE } = createApi('sheets', sheetsHost, routes)
