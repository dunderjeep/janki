/**
 * Round trips through the file formats: npx tsx sheets/test/check-convert.ts
 * Values, formulas (shared ones too), number formats, merges and sizes go out
 * and come back.
 */
import assert from 'node:assert/strict'
import { exportWorkbook, importWorkbook, shiftFormula, type UWorkbook } from '../src/lib/convert'

assert.equal(shiftFormula('=A1+$B$2+B$3+$C4', 2, 1), '=B3+$B$2+C$3+$C6')
assert.equal(shiftFormula('=SUM(A1:A3)&"A1"', 1, 0), '=SUM(A2:A4)&"A1"')
assert.equal(shiftFormula("=Sheet2!A1+LOG10(A1)", 1, 0), '=Sheet2!A2+LOG10(A2)')

const wb: UWorkbook = {
  id: 'x', name: 'Test', styles: { money: { n: { pattern: '#,##0.00' } } }, sheetOrder: ['s1', 's2'],
  sheets: {
    s1: {
      id: 's1', name: 'Budget', rowCount: 100, columnCount: 10,
      cellData: {
        0: { 0: { v: 'Item', t: 1 }, 1: { v: 'Cost', t: 1 }, 2: { v: 'Doubled', t: 1 } },
        1: { 0: { v: 'Rent', t: 1 }, 1: { v: 9500, t: 2, s: 'money' }, 2: { f: '=B2*2', si: 'a', v: 19000, t: 2 } },
        2: { 0: { v: 'Food', t: 1 }, 1: { v: 3200.5, t: 2, s: 'money' }, 2: { si: 'a', v: 6401, t: 2 } },
        3: { 0: { p: { body: { dataStream: 'Rich æøå\r\n' } } }, 1: { f: '=SUM(B2:B3)', v: 12700.5, t: 2 }, 3: { v: 1, t: 3 } },
      },
      mergeData: [{ startRow: 5, endRow: 5, startColumn: 0, endColumn: 2 }],
      columnData: { 0: { w: 180 } },
      rowData: { 0: { h: 40 } },
    },
    s2: { id: 's2', name: 'Notes: [draft]', cellData: { 0: { 0: { v: 'hello', t: 1 } } } },
  },
}

for (const format of ['xlsx', 'ods'] as const) {
  const bytes = exportWorkbook(wb, format)
  const back = importWorkbook(bytes, `t.${format}`, 'y', 'Back')
  assert.equal(back.sheetOrder.length, 2, format)
  const [a, b] = back.sheetOrder.map((id) => back.sheets[id])
  assert.equal(a.name, 'Budget')
  assert.equal(b.name, 'Notes draft', `${format} sheet name cleaned`)
  const c = a.cellData!
  assert.equal(c[1][1].v, 9500)
  assert.equal(c[2][2].f, '=B3*2', `${format} shared formula expanded`)
  assert.equal(c[3][1].f, '=SUM(B2:B3)')
  assert.equal(c[3][0].v, 'Rich æøå')
  assert.equal(c[3][3].v, 1); assert.equal(c[3][3].t, 3)
  assert.deepEqual(a.mergeData, [{ startRow: 5, endRow: 5, startColumn: 0, endColumn: 2 }])
  if (format === 'xlsx') {
    assert.equal(back.styles![c[1][1].s as string]?.n?.pattern, '#,##0.00')
    assert.ok(Math.abs((a.columnData![0].w ?? 0) - 180) < 8, `width ${a.columnData![0].w}`)
    assert.equal(a.rowData![0].h, 40)
  }
  console.log(format, 'ok', bytes.length, 'bytes')
}

const csv = exportWorkbook(wb, 'csv', 's1').toString('utf8')
assert.ok(csv.startsWith('﻿Item,Cost,Doubled'))
const fromCsv = importWorkbook(Buffer.from(csv), 'b.csv', 'z', 'CSV')
assert.equal(fromCsv.sheets[fromCsv.sheetOrder[0]].cellData![1][0].v, 'Rent')
assert.equal(fromCsv.sheets[fromCsv.sheetOrder[0]].cellData![0][0].v, 'Item', 'BOM stripped')
console.log('csv ok\n' + csv.slice(1).split('\n').slice(0, 5).join('\n'))
