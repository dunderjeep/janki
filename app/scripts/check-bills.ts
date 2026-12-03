/**
 * Check of Next's Bills (lib/bills.ts): adding, the org it writes, pay-on
 * days, paying a one-off and a repeating bill, the Bokki link, and that a
 * stale ref is refused. Runs on a throwaway DID whose notes are removed after,
 * so the org mirror (your real files) is never touched.
 *
 *   cd app && set -a && . ./.env.local && set +a && npx tsx scripts/check-bills.ts
 */
import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { exportOrg, NOTE, setNotesHost, type NotesDb } from 'notes/server'
import { addBill, cleanAmount, listBills, payBill, setPayOn, updateBill } from '../src/lib/bills'

const DID = 'did:plc:billscheck0000sandbox'

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  setNotesHost({ db: drizzle(pool) as unknown as NotesDb, userId: async () => DID })
  const cleanup = () => pool.query(`delete from notes.records where did = $1`, [DID])
  await cleanup()
  try {
    assert.equal(cleanAmount('2 181,00'), '2181.00')
    assert.equal(cleanAmount('94.58'), '94.58')
    assert.equal(cleanAmount('1,234.50'), '1234.50')
    assert.throws(() => cleanAmount('abc'))

    await pool.query(`insert into notes.records (did, collection, rkey, value) values ($1, $3, 'billscheck1',
      $2::jsonb)`, [DID, JSON.stringify({ $type: NOTE, title: 'tasks', path: 'tasks.org', createdAt: new Date().toISOString(),
      headings: [{ level: 1, title: 'Bills' }, { level: 2, todo: 'TODO', title: 'Freedom Mobile', deadline: { active: true, date: '2026-11-24', day: 'Tue', repeat: '+1m', warning: '-3d' } }, { level: 1, title: 'Tasks' }] }), NOTE])
      .catch(async (e) => { throw new Error(`seed failed (${e.message}); columns: ${(await pool.query(`select column_name from information_schema.columns where table_schema='notes' and table_name='records'`)).rows.map((r) => r.column_name)}`) })

    await addBill(DID, { payee: 'Brønnøysundregistrene', what: 'ENK registration fee', amount: '2 181,00', currency: 'nok', due: '2026-12-13',
      kid: '1234 5678 9012 3456 7', account: '1234.56.78903', invoice: '900000001', books: 'bokki 7790', notes: 'Org.nr 999 999 999. 0% MVA.' })
    let v = await listBills(DID)
    assert.equal(v.open.length, 2)
    const brreg = v.open.find((b) => b.payee === 'Brønnøysundregistrene')!
    assert.equal(brreg.title, 'Brønnøysundregistrene — ENK registration fee NOK 2 181,00')
    assert.equal(brreg.kid, '12345678901234567')
    assert.equal(brreg.due, '2026-12-13')
    const org = await (await exportOrg(DID, 'billscheck1')).text
    console.log(org)
    assert.match(org, /\*\* TODO Brønnøysundregistrene — ENK registration fee NOK 2 181,00\nDEADLINE: <2026-12-13 Sun -7d>/)
    // The new bill went inside the Bills section, before * Tasks.
    assert.ok(org.indexOf('Brønnøysund') < org.indexOf('* Tasks'))

    await setPayOn(DID, { pos: brreg.pos, title: brreg.title }, '2026-12-05')
    v = await listBills(DID)
    assert.equal(v.open.find((b) => b.pos === brreg.pos)!.payOn, '2026-12-05')
    assert.match(await (await exportOrg(DID, 'billscheck1')).text, /DEADLINE: <2026-12-13 Sun -7d> SCHEDULED: <2026-12-05 Sat>/)

    // A stale ref is refused.
    await assert.rejects(setPayOn(DID, { pos: brreg.pos, title: 'Something else' }, null), /changed/)

    // Editing keeps the warning and rewrites the title.
    await updateBill(DID, { pos: brreg.pos, title: brreg.title }, { ...brreg, amount: '2181', due: '2026-12-14', payOn: '2026-12-05' })
    v = await listBills(DID)
    const edited = v.open.find((b) => b.pos === brreg.pos)!
    assert.equal(edited.due, '2026-12-14')
    assert.equal(edited.warnDays, 7)

    const paid = await payBill(DID, { pos: edited.pos, title: edited.title }, '2026-12-01')
    assert.ok(paid.bokkiUrl?.startsWith('/bokki/ny?'))
    const q = new URLSearchParams(paid.bokkiUrl!.split('?')[1])
    assert.equal(q.get('amount'), '2181,00'); assert.equal(q.get('account'), '7790'); assert.equal(q.get('mva'), '0'); assert.equal(q.get('date'), '2026-12-01')
    v = await listBills(DID)
    assert.equal(v.open.length, 1)
    assert.equal(v.paid[0]?.payee, 'Brønnøysundregistrene')
    assert.equal(v.paid[0]?.paidOn, '2026-12-01')
    await assert.rejects(payBill(DID, { pos: edited.pos, title: edited.title }, '2026-12-01'), /already paid/)

    // A repeating bill moves on a month and stays open.
    const fm = v.open[0]
    const r = await payBill(DID, { pos: fm.pos, title: fm.title }, '2026-11-23')
    assert.equal(r.bokkiUrl, null)
    v = await listBills(DID)
    assert.equal(v.open[0].due, '2026-12-24')
    assert.equal(v.open[0].paidOn, '2026-11-23')
    console.log(await (await exportOrg(DID, 'billscheck1')).text)
    console.log('bills: all checks passed')
  } finally {
    await cleanup()
    await pool.end()
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
