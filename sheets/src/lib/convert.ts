/**
 * Between Univer's workbook snapshot and spreadsheet files, through SheetJS.
 *
 * A workbook lives in the database as Univer's own snapshot, so nothing is
 * lost there. Files are the way in and out, and carry what every format can
 * hold: values, formulas, number formats, merged cells, column widths and row
 * heights. Fonts, colours and borders stay in janki (SheetJS's free edition
 * writes no cell styles).
 */
import * as XLSX from 'xlsx'

// The parts of Univer's IWorkbookData this reads and writes. Kept here so the
// server never has to load Univer itself.
export type UCell = {
  v?: string | number | boolean | null
  /** 1 string, 2 number, 3 boolean, 4 text that looks like a number. */
  t?: number | null
  /** A formula, with its leading '='. */
  f?: string | null
  /** A formula shared from another cell with the same id. */
  si?: string | null
  s?: string | UStyle | null
  /** Rich text: Univer keeps the words in p.body.dataStream. */
  p?: { body?: { dataStream?: string } } | null
}
export type UStyle = { n?: { pattern?: string } | null; [k: string]: unknown }
export type URange = { startRow: number; endRow: number; startColumn: number; endColumn: number }
export type USheet = {
  id: string
  name: string
  rowCount?: number
  columnCount?: number
  cellData?: Record<string, Record<string, UCell>>
  mergeData?: URange[]
  rowData?: Record<string, { h?: number; hd?: number }>
  columnData?: Record<string, { w?: number; hd?: number }>
  defaultColumnWidth?: number
  defaultRowHeight?: number
  [k: string]: unknown
}
export type UWorkbook = {
  id: string
  name: string
  appVersion?: string
  locale?: string
  styles?: Record<string, UStyle | null>
  sheetOrder: string[]
  sheets: Record<string, USheet>
  [k: string]: unknown
}

export type Format = 'xlsx' | 'ods' | 'csv'
export const FORMATS: Record<Format, { mime: string; label: string }> = {
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', label: 'Excel workbook' },
  ods: { mime: 'application/vnd.oasis.opendocument.spreadsheet', label: 'OpenDocument spreadsheet' },
  csv: { mime: 'text/csv; charset=utf-8', label: 'CSV (one sheet)' },
}

/** File endings Sheets reads. */
export const IMPORTS = /\.(xlsx|xlsm|xls|ods|csv|tsv|txt)$/i

const MIN_ROWS = 1000
const MIN_COLS = 26

/** A new, empty workbook: one sheet. */
export function blankWorkbook(id: string, name: string): UWorkbook {
  const sheet = 'sheet-1'
  return {
    id, name, sheetOrder: [sheet], styles: {},
    sheets: { [sheet]: { id: sheet, name: 'Sheet1', rowCount: MIN_ROWS, columnCount: MIN_COLS, cellData: {} } },
  }
}

// ── Shared formulas ────────────────────────────────────────────────────────
// Univer writes a formula once and gives the cells it was filled into only its
// id (si). A file needs each cell's own formula: the first one with its
// relative references moved by the distance between the cells.

/** Moves the relative A1 references in a formula by dr rows and dc columns. Quoted text is left alone. */
export function shiftFormula(f: string, dr: number, dc: number): string {
  if (!dr && !dc) return f
  return f.split(/("(?:[^"]|"")*")/).map((part, i) => i % 2 ? part : part.replace(
    /(?<![A-Za-z0-9_.$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/g,
    (m, cAbs: string, col: string, rAbs: string, row: string) => {
      const c = cAbs ? XLSX.utils.decode_col(col) : XLSX.utils.decode_col(col) + dc
      const r = rAbs ? Number(row) : Number(row) + dr
      if (c < 0 || r < 1) return '#REF!'
      return `${cAbs}${XLSX.utils.encode_col(c)}${rAbs}${r}`
    },
  )).join('')
}

type Master = { f: string; r: number; c: number }

function sharedMasters(sheet: USheet): Map<string, Master> {
  const masters = new Map<string, Master>()
  for (const [r, row] of Object.entries(sheet.cellData ?? {})) {
    for (const [c, cell] of Object.entries(row ?? {})) {
      if (cell?.si && cell.f && !masters.has(cell.si)) masters.set(cell.si, { f: cell.f, r: Number(r), c: Number(c) })
    }
  }
  return masters
}

// ── Out: Univer → file ─────────────────────────────────────────────────────

const styleOf = (wb: UWorkbook, s: UCell['s']): UStyle | null =>
  !s ? null : typeof s === 'string' ? wb.styles?.[s] ?? null : s

const textOf = (cell: UCell): string | null => {
  const stream = cell.p?.body?.dataStream
  return typeof stream === 'string' ? stream.replace(/\r?\n$/, '').replace(/\r/g, '\n') : null
}

function toSheet(wb: UWorkbook, sheet: USheet): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {}
  const masters = sharedMasters(sheet)
  let maxR = 0, maxC = 0, any = false

  for (const [rk, row] of Object.entries(sheet.cellData ?? {})) {
    const r = Number(rk)
    for (const [ck, cell] of Object.entries(row ?? {})) {
      if (!cell) continue
      const c = Number(ck)
      let f = cell.f ?? null
      if (!f && cell.si) {
        const m = masters.get(cell.si)
        if (m) f = shiftFormula(m.f, r - m.r, c - m.c)
      }
      const rich = textOf(cell)
      const v = cell.v ?? rich
      if ((v === null || v === undefined || v === '') && !f) continue

      const out: XLSX.CellObject = { t: 's', v: '' }
      if (cell.t === 3 || typeof v === 'boolean') { out.t = 'b'; out.v = v === true || v === 1 || v === '1' || v === 'TRUE' }
      else if ((cell.t === 2 || cell.t === undefined || cell.t === null) && typeof v === 'number') { out.t = 'n'; out.v = v }
      else if (cell.t === 2 && typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) { out.t = 'n'; out.v = Number(v) }
      else if (typeof v === 'string' && /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!)$/.test(v)) { out.t = 'e'; out.v = ({ '#NULL!': 0, '#DIV/0!': 7, '#VALUE!': 15, '#REF!': 23, '#NAME?': 29, '#NUM!': 36, '#N/A': 42 } as Record<string, number>)[v] ?? 15; out.w = v }
      else { out.t = 's'; out.v = v === null || v === undefined ? '' : String(v) }
      if (f) out.f = f.replace(/^=/, '')
      const pattern = styleOf(wb, cell.s)?.n?.pattern
      if (pattern && pattern !== 'General') out.z = pattern
      ws[XLSX.utils.encode_cell({ r, c })] = out
      any = true
      maxR = Math.max(maxR, r); maxC = Math.max(maxC, c)
    }
  }

  const merges = (sheet.mergeData ?? []).map((m) => ({ s: { r: m.startRow, c: m.startColumn }, e: { r: m.endRow, c: m.endColumn } }))
  for (const m of merges) {
    maxR = Math.max(maxR, m.e.r); maxC = Math.max(maxC, m.e.c)
    // ODS writes a merge on the cell at its corner, so there has to be one.
    const corner = XLSX.utils.encode_cell(m.s)
    if (!ws[corner]) ws[corner] = { t: 's', v: '' }
  }
  if (merges.length) ws['!merges'] = merges

  const cols: XLSX.ColInfo[] = []
  for (const [ck, col] of Object.entries(sheet.columnData ?? {})) {
    if (col?.w || col?.hd) cols[Number(ck)] = { ...(col.w ? { wpx: col.w } : {}), ...(col.hd ? { hidden: true } : {}) }
  }
  if (cols.length) ws['!cols'] = Array.from(cols, (c) => c ?? {})
  const rows: XLSX.RowInfo[] = []
  for (const [rk, row] of Object.entries(sheet.rowData ?? {})) {
    if (row?.h || row?.hd) rows[Number(rk)] = { ...(row.h ? { hpx: row.h } : {}), ...(row.hd ? { hidden: true } : {}) }
  }
  if (rows.length) ws['!rows'] = Array.from(rows, (r) => r ?? {})

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: any || merges.length ? maxR : 0, c: any || merges.length ? maxC : 0 } })
  return ws
}

/** Sheet names a file accepts: at most 31 characters, none of []:*?/\ and each one different. */
function fileSheetName(name: string, taken: Set<string>): string {
  const base = (name.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim() || 'Sheet').slice(0, 31)
  let n = base, i = 2
  while (taken.has(n.toLowerCase())) n = `${base.slice(0, 28)} (${i++})`
  taken.add(n.toLowerCase())
  return n
}

/**
 * The workbook as a file. A CSV holds one sheet: `sheetId`, or else the first.
 */
export function exportWorkbook(wb: UWorkbook, format: Format, sheetId?: string): Buffer {
  const order = wb.sheetOrder.filter((id) => wb.sheets[id])
  if (format === 'csv') {
    const sheet = wb.sheets[sheetId && wb.sheets[sheetId] ? sheetId : order[0]]
    if (!sheet) return Buffer.from('')
    // A byte-order mark, so Excel reads the file as UTF-8.
    return Buffer.from('﻿' + XLSX.utils.sheet_to_csv(toSheet(wb, sheet), { blankrows: true, rawNumbers: true }), 'utf8')
  }
  const book = XLSX.utils.book_new()
  const taken = new Set<string>()
  for (const id of order) XLSX.utils.book_append_sheet(book, toSheet(wb, wb.sheets[id]), fileSheetName(wb.sheets[id].name, taken))
  if (!order.length) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[]]), 'Sheet1')
  book.Props = { Title: wb.name }
  return XLSX.write(book, { type: 'buffer', bookType: format, compression: true }) as Buffer
}

// ── In: file → Univer ──────────────────────────────────────────────────────

const ERROR_TEXT: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' }

/** A text file's words: UTF-8 (without its byte-order mark), or else Windows-1252, which old Excel CSVs are. */
function decodeText(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** Reads a spreadsheet file (xlsx, xls, ods, csv, tsv) into a Univer workbook. */
export function importWorkbook(bytes: Buffer, fileName: string, id: string, name: string): UWorkbook {
  const opts: XLSX.ParsingOptions = { cellFormula: true, cellNF: true, cellStyles: true, cellDates: false }
  const book = /\.(csv|tsv|txt)$/i.test(fileName)
    ? XLSX.read(decodeText(bytes), { ...opts, type: 'string', ...(/\.tsv$/i.test(fileName) ? { FS: '\t' } : {}) })
    : XLSX.read(bytes, { ...opts, type: 'buffer' })
  const wb: UWorkbook = { id, name, sheetOrder: [], sheets: {}, styles: {} }
  const styleIds = new Map<string, string>()
  const numFmt = (pattern: string) => {
    let sid = styleIds.get(pattern)
    if (!sid) {
      sid = `n${styleIds.size + 1}`
      styleIds.set(pattern, sid)
      wb.styles![sid] = { n: { pattern } }
    }
    return sid
  }

  book.SheetNames.forEach((sheetName, i) => {
    const ws = book.Sheets[sheetName]
    const sid = `sheet-${i + 1}`
    const cellData: Record<string, Record<string, UCell>> = {}
    const range = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } }

    for (const [addr, raw] of Object.entries(ws)) {
      if (addr[0] === '!') continue
      const cell = raw as XLSX.CellObject
      const { r, c } = XLSX.utils.decode_cell(addr)
      const out: UCell = {}
      switch (cell.t) {
        case 'n': out.v = cell.v as number; out.t = 2; break
        case 'b': out.v = cell.v ? 1 : 0; out.t = 3; break
        case 'e': out.v = ERROR_TEXT[cell.v as number] ?? cell.w ?? '#VALUE!'; out.t = 1; break
        case 'd': out.v = cell.v instanceof Date ? cell.v.toISOString() : String(cell.v); out.t = 1; break
        case 'z': break
        default: if (cell.v !== undefined && cell.v !== null) { out.v = String(cell.v); out.t = 1 }
      }
      if (cell.f) {
        out.f = '=' + cell.f
        // A formula saved without its result reads as an error: let Univer work it out.
        if (cell.t === 'e' || cell.t === 'z') { delete out.v; delete out.t }
      }
      const z = typeof cell.z === 'string' ? cell.z : null
      if (z && z !== 'General' && (cell.t === 'n' || cell.f)) out.s = numFmt(z)
      if (out.v === undefined && !out.f) continue
      ;(cellData[r] ??= {})[c] = out
    }

    const columnData: USheet['columnData'] = {}
    ws['!cols']?.forEach((col, c) => {
      if (!col) return
      const w = col.wpx ?? (col.wch ? Math.round(col.wch * 7 + 5) : col.width ? Math.round(col.width * 7 + 5) : undefined)
      if (w || col.hidden) columnData[c] = { ...(w ? { w } : {}), ...(col.hidden ? { hd: 1 } : {}) }
    })
    const rowData: USheet['rowData'] = {}
    ws['!rows']?.forEach((row, r) => {
      if (!row) return
      const h = row.hpx ?? (row.hpt ? Math.round(row.hpt * 4 / 3) : undefined)
      if (h || row.hidden) rowData[r] = { ...(h ? { h } : {}), ...(row.hidden ? { hd: 1 } : {}) }
    })

    wb.sheetOrder.push(sid)
    wb.sheets[sid] = {
      id: sid,
      name: sheetName,
      rowCount: Math.max(MIN_ROWS, range.e.r + 101),
      columnCount: Math.max(MIN_COLS, range.e.c + 11),
      cellData,
      mergeData: (ws['!merges'] ?? []).map((m) => ({ startRow: m.s.r, endRow: m.e.r, startColumn: m.s.c, endColumn: m.e.c })),
      columnData,
      rowData,
    }
  })
  if (!wb.sheetOrder.length) return blankWorkbook(id, name)
  return wb
}
