/**
 * Check of THINKi (lib/thinki/store.ts): a thought into the hopper, one pulled
 * from Next's inbox, items on the steps with tools, keeping, removing, moving
 * down the steps, sending a GO action to the inbox, and the org it writes.
 * Runs on a throwaway DID whose notes are removed after.
 *
 *   cd app && set -a && . ./.env.local && set +a && npx tsx scripts/check-thinki.ts
 *
 * THINKI_SPAR=1 also asks Claude once (a few cents on JANKI_ANTHROPIC_KEY).
 */
import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { noteAt, orgText, setNotesHost, updateNoteAt, type NotesDb, type NoteRecord } from 'notes/server'
import { capture, INBOX } from '../src/lib/chains/gtd'
import { addItem, addThought, changeItem, defineCode, deleteThought, fromInbox, fromSource, fromTask, inboxInputs, listCodes, listThoughts, sendAction, setCodes, setPlace, THINKI_NOTE, toInbox } from '../src/lib/thinki/store'
import { itemLine, parseItem, poCapture } from '../src/lib/thinki/tools'

const DID = 'did:plc:thinkicheck000sandbox'

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  setNotesHost({ db: drizzle(pool) as unknown as NotesDb, userId: async () => DID })
  const cleanup = () => pool.query(`delete from notes.records where did = $1`, [DID])
  await cleanup()
  try {
    // Item lines round-trip.
    for (const l of ['- [ ] CAF: money first', '- [X] RANDOM(kite): let it fly', '- [ ] plain thing', '- [X] C&S: a year on']) {
      assert.equal(itemLine(parseItem(l)!), l)
    }
    assert.equal(parseItem('not an item'), null)

    const { id } = await addThought(DID, 'Should I take the contract?', 'It came up on Monday.\n* not a heading')
    let [t] = await listThoughts(DID)
    assert.equal(t.place, 'IN')
    assert.equal(t.detail, 'It came up on Monday.\n * not a heading')

    await setPlace(DID, id, 'TO')
    await addItem(DID, id, 'PO', { tool: 'RANDOM', word: 'kite', text: 'let it fly on its own' })
    await addItem(DID, id, 'TO', { tool: 'AGO', text: 'know by Friday' })
    await addItem(DID, id, 'LO', { tool: 'CAF', text: 'the lease ends in March' })
    await addItem(DID, id, 'LO', { tool: 'OPV', text: 'what the kids want' })
    await addItem(DID, id, 'LO', { tool: 'NOPE', text: 'unknown tool is dropped' })
    await changeItem(DID, id, 'LO', 0, { kept: true })
    await changeItem(DID, id, 'LO', 2, { remove: true })
    await addItem(DID, id, 'SO', { tool: 'CHOICE', text: 'take it if remote' })
    await changeItem(DID, id, 'SO', 0, { kept: true })
    await addItem(DID, id, 'GO', { tool: 'ACTION', text: 'Email Anna by Friday' })
    ;[t] = await listThoughts(DID)
    assert.deepEqual(t.steps.LO.map((x) => [x.kept, x.tool, x.text]), [[true, 'CAF', 'the lease ends in March'], [false, 'OPV', 'what the kids want']])
    assert.equal(t.steps.PO[0].word, 'kite')

    // Steps sit under the thought in TO…GO order, whatever order they were made in.
    const note = (await noteAt(DID, THINKI_NOTE))!.note
    assert.deepEqual(note.headings.filter((h) => h.level === 2).map((h) => h.title), ['TO', 'LO', 'PO', 'SO', 'GO'])

    // GO → Next's inbox, with the conclusion under it; sent once only.
    await sendAction(DID, id, 0)
    await assert.rejects(sendAction(DID, id, 0))
    const inbox = (await noteAt(DID, INBOX))!.note
    const sent = inbox.headings.find((h) => h.title === 'Email Anna by Friday')!
    assert.match(sent.body ?? '', /From THINKi: Should I take the contract\?/)
    assert.match(sent.body ?? '', /- take it if remote/)
    ;[t] = await listThoughts(DID)
    assert.equal(t.steps.GO[0].kept, true)

    // An inbox item pulled into the hopper leaves the inbox.
    const inboxId = await capture(DID, 'Idea: a pipe for thoughts', 'saw the de Bono cover')
    assert.ok((await inboxInputs(DID)).some((i) => i.id === inboxId))
    const pulled = await fromInbox(DID, inboxId)
    assert.ok(!(await inboxInputs(DID)).some((i) => i.id === inboxId))
    const p = (await listThoughts(DID)).find((x) => x.id === pulled.id)!
    assert.equal(p.from, 'inbox')
    assert.equal(p.detail, 'saw the de Bono cover')

    // Po capture.
    assert.equal(poCapture('Po: the bus drives itself'), 'the bus drives itself')
    assert.equal(poCapture('po:x'), 'x')
    assert.equal(poCapture('Post office'), null)
    assert.equal(poCapture('Po:   '), null)

    // Pins and reading items: a link back, and they stay put.
    const pin = await fromSource(DID, 'porcupin', 'abc-123', 'A drawing of a staircase')
    const pt = (await listThoughts(DID)).find((x) => x.id === pin.id)!
    assert.equal(pt.ref, '/porcupin?pin=abc-123')
    assert.equal(pt.from, 'porcupin')
    await assert.rejects(fromSource(DID, 'reading', '../etc', 'x'))

    // The code book.
    await assert.rejects(setCodes(DID, id, ['3/1']))  // new code, no meaning
    await setCodes(DID, id, ['3/1'], { '3/1': 'Get more information first' })
    await setCodes(DID, pin.id, ['3/1'])
    await defineCode(DID, '7', 'A decision with people in it')
    assert.deepEqual(await listCodes(DID), [{ code: '3/1', meaning: 'Get more information first' }, { code: '7', meaning: 'A decision with people in it' }])
    await defineCode(DID, '7', 'Decide with people')
    assert.equal((await listCodes(DID)).find((c) => c.code === '7')!.meaning, 'Decide with people')
    assert.deepEqual((await listThoughts(DID)).filter((x) => x.codes.includes('3/1')).length, 2)
    await assert.rejects(setCodes(DID, id, ['no spaces']))
    await setCodes(DID, pin.id, [])
    assert.deepEqual((await listThoughts(DID)).find((x) => x.id === pin.id)!.codes, [])
    await deleteThought(DID, pin.id)

    if (process.env.THINKI_SPAR === '1') {
      const { spar } = await import('../src/lib/thinki/spar')
      const r = await spar(DID, id, 'SO', 'BLACK')
      console.log('Claude, black hat:', r.items)
      assert.ok(r.items.length >= 1)
      await assert.rejects(spar(DID, id, 'SO', 'CAF'))  // a LO tool on SO
    }

    // A task into the hopper: it stays in its list, the thought links to its project; twice opens the same one.
    const made: NoteRecord = {
      $type: 'com.dunderjeep.janki.note', title: 'Tasks', path: 'tasks.org', properties: [], createdAt: new Date().toISOString(),
      headings: [
        { level: 1, title: 'Insurance', properties: [{ key: 'CHAIN_ID', value: 'front-1' }] },
        { level: 2, title: 'Cancel insurance', todo: 'TODO', properties: [{ key: 'CHAIN_ID', value: 'task-1' }] },
      ],
    }
    await updateNoteAt(DID, 'tasks.org', () => undefined, { create: () => made })
    const tk = await fromTask(DID, 'life', 'task-1')
    const tt = (await listThoughts(DID)).find((x) => x.id === tk.id)!
    assert.equal(tt.title, 'Cancel insurance')
    assert.equal(tt.ref, '/project/front-1#task=task-1')
    assert.equal((await fromTask(DID, 'life', 'task-1')).id, tk.id)
    assert.ok((await noteAt(DID, 'tasks.org'))!.note.headings.some((h) => h.title === 'Cancel insurance'))
    await assert.rejects(fromTask(DID, 'life', 'nope'))
    // Back out of the hopper to the inbox, to process there; not once it is on the steps.
    const { inboxId: backId } = await toInbox(DID, tk.id)
    assert.ok((await inboxInputs(DID)).some((i) => i.id === backId && i.title === 'Cancel insurance'))
    assert.ok(!(await listThoughts(DID)).some((x) => x.id === tk.id))
    await assert.rejects(toInbox(DID, id))

    await assert.rejects(setPlace(DID, id, 'NOWHERE'))
    await setPlace(DID, id, 'DONE')
    console.log(orgText((await noteAt(DID, THINKI_NOTE))!.note))
    await deleteThought(DID, pulled.id)
    assert.equal((await listThoughts(DID)).length, 1)
    console.log('thinki: all checks passed')
  } finally {
    await cleanup()
    await pool.end()
  }
}
main().catch((e) => { console.error(e); process.exit(1) })
