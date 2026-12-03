/**
 * Check of the Org app's note functions (read, save, conflicts, links in and
 * out, new notes), against a throwaway identity whose notes are removed afterwards.
 *
 *   cd app && set -a && . ./.env.local && set +a && npx tsx scripts/check-org.ts
 */
import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import pg from 'pg'
import { createNote, fileMeta, newFile, placeOf, readFile, rkeyAt, saveFile, setNotesHost, type NotesDb } from 'notes/server'

const A = 'aaaaaaaa-0000-0000-0000-000000000001'
const B = 'bbbbbbbb-0000-0000-0000-000000000002'
const BH = 'bbbbbbbb-0000-0000-0000-0000000000a1'

async function main() {
  const did = 'did:plc:jankinotestest00000000org'
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const db = drizzle(pool) as unknown as NotesDb
  setNotesHost({ db, userId: async () => did })
  try {
    await createNote(did, 'alpha.org', `:PROPERTIES:\n:ID: ${A}\n:END:\n#+title: Alpha\n#+filetags: :one:\nSee [[id:${B}][Beta]] and [[id:${BH}][its plan]].\n* Part\n- cause :: [[id:${B}][Beta]] again\n* Dangling\n[[id:99999999-0000-0000-0000-000000000000][gone]]\n`)
    await createNote(did, 'beta.org', `:PROPERTIES:\n:ID: ${B}\n:END:\n#+title: Beta\nBody.\n* TODO Plan\n:PROPERTIES:\n:ID: ${BH}\n:END:\nSteps.\n`)

    const a = await rkeyAt(did, 'alpha.org')
    const b = await rkeyAt(did, 'beta.org')

    const f = await readFile(did, b)
    assert.equal(f.title, 'Beta'); assert.equal(f.path, 'beta.org'); assert.match(f.text, /\* TODO Plan/)

    // Saves: a stale sha is refused with the note as it is; a good one lands.
    const refused = await saveFile(did, b, f.text + 'x\n', 'stale', false)
    assert.equal(refused.ok, false); assert.equal(refused.text, f.text)
    const ok = await saveFile(did, b, f.text.replace('Body.', 'Body, edited.'), f.sha, false)
    assert.equal(ok.ok, true)
    assert.match((await readFile(did, b)).text, /Body, edited\./)
    assert.equal((await readFile(did, b)).sha, ok.sha, 'the sha a save returns is the note as stored')

    // Where links land.
    assert.deepEqual(await placeOf(did, BH).then((p) => [p.rkey, p.idx, p.title]), [b, 1, 'Plan'])
    assert.equal((await placeOf(did, B)).idx, 0)
    await assert.rejects(placeOf(did, '99999999-0000-0000-0000-000000000000'), /No note has that ID/)

    // Alpha's links out: Beta (twice), Beta's Plan heading, and one that resolves to nothing.
    const ma = await fileMeta(did, a)
    assert.deepEqual(ma.tags, ['one'])
    assert.deepEqual(ma.outline.map((h) => h.title), ['Part', 'Dangling'])
    const beta = ma.links.find((l) => l.orgId === B)!
    assert.equal(beta.count, 2); assert.equal(beta.rkey, b); assert.equal(beta.idx, 0)
    assert.equal(ma.links.find((l) => l.orgId === BH)!.title, 'Plan')
    assert.equal(ma.links.find((l) => l.orgId.startsWith('9999'))!.resolved, false)
    assert.equal(ma.backlinks.length, 0)

    // Beta's backlinks: Alpha's top text (to Beta and to Plan), and Alpha's Part (labelled).
    const mb = await fileMeta(did, b)
    assert.equal(mb.backlinks.length, 3)
    assert.ok(mb.backlinks.every((l) => l.rkey === a && l.noteTitle === 'Alpha'))
    assert.deepEqual(mb.backlinks.map((l) => [l.idx, l.to]).sort(), [[0, 'Beta'], [0, 'Plan'], [1, 'Beta']])
    assert.equal(mb.backlinks.find((l) => l.idx === 1)!.label, 'cause')
    assert.equal(mb.outline[0].orgId, BH); assert.equal(mb.outline[0].todo, 'TODO')

    // New notes get an ID and a path of their own.
    const n1 = await newFile(did, '  Ideas:   for Spring  ')
    const n2 = await newFile(did, 'Ideas for spring', 'garden/beds')
    const n3 = await newFile(did, 'ideas for spring')
    assert.equal(n1.path, 'ideas_for_spring.org'); assert.equal(n2.path, 'garden/beds/ideas_for_spring.org'); assert.equal(n3.path, 'ideas_for_spring_2.org')
    const nf = await readFile(did, n1.rkey)
    assert.equal(nf.title, 'Ideas: for Spring'); assert.match(nf.text, new RegExp(`:ID: ${n1.id}`))
    assert.equal((await placeOf(did, n1.id)).rkey, n1.rkey, 'a new note is linkable at once')
    await assert.rejects(newFile(did, '   '), /needs a title/)
    await assert.rejects(newFile(did, 'x', '../up'), /folder/)
    console.log('all Org note checks passed')
  } finally {
    await db.execute(sql`delete from notes.records where did = ${did}`)
    await db.execute(sql`delete from notes.headings where did = ${did}`)
    await db.execute(sql`delete from notes.links where did = ${did}`)
    await pool.end()
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
