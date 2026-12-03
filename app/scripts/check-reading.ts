/**
 * Check of Reading's store: adding each kind, the plain text kept for search,
 * search (whole words, part words, phrases, exclusions, snippets, ranking),
 * shelves, progress, finishing, PDFs, and that one owner never sees another's.
 * Runs as throwaway owners whose documents are removed afterwards.
 *
 *   cd app && set -a && . ./.env.local && set +a && npx tsx scripts/check-reading.ts
 */
import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { setReadingHost, type ReadingDb } from 'reading/server'
import {
  addDocument, documentFile, getDocument, kindOfFile, listDocuments, plainOf, removeDocument, titleOfFile, unreadCount, updateDocument,
} from '../../reading/src/lib/store'

const ME = 'reading-check-0000-me'
const OTHER = 'reading-check-0000-other'

const EMAIL = `<html><head><style>.x{color:red}</style><title>ignored</title></head><body>
<table width="600"><tr><td><h1>The Fjord Letter</h1></td></tr>
<tr><td><p>Rain fell on the fjordside village &amp; the ferry was late&nbsp;again.</p>
<p>Caf&eacute; &#8220;Nordlys&#8221; opened at eight.</p></td></tr></table>
<img src="https://track.example/p.gif" width="1" height="1"></body></html>`

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  setReadingHost({ db: drizzle(pool) as unknown as ReadingDb, userId: async () => ME })
  const cleanup = () => pool.query(`delete from reading.documents where owner_uid in ($1, $2)`, [ME, OTHER])
  await cleanup()
  try {
    // Plain text: markup, styles and entities out; lines kept.
    const plain = plainOf('html', EMAIL)
    assert.doesNotMatch(plain, /<|color:red|ignored|&amp;|&nbsp;/)
    assert.match(plain, /village & the ferry was late again\./)
    assert.match(plain, /“Nordlys”/)
    assert.equal(plainOf('markdown', '# Title\n\nSee [the link](https://x.example) and **bold**.'), 'Title\nSee the link and bold.')

    const mail = await addDocument(ME, { title: 'The Fjord Letter', byline: 'Ola Nordmann <ola@example.no>', source: 'mail', sourceRef: '<m1@example>', kind: 'html', body: EMAIL, writtenAt: new Date('2026-11-01T10:00:00Z') })
    const md = await addDocument(ME, { title: 'Notes on ferries', source: 'paste', kind: 'markdown', body: '# Ferries\n\nThe ferry schedule changes in winter. Fjords freeze rarely.' })
    const txt = await addDocument(ME, { title: 'Plain thoughts', source: 'upload', sourceRef: 'thoughts.txt', kind: 'text', body: 'Mountains.\n\nA quoted phrase lives here.' })
    const pdf = await addDocument(ME, { title: 'A paper', source: 'upload', sourceRef: 'paper.pdf', kind: 'pdf', file: Buffer.from('%PDF-1.4\n%fake\n') })
    await addDocument(OTHER, { title: 'Someone else’s fjord', source: 'paste', kind: 'text', body: 'fjord fjord fjord' })

    // Refusals.
    await assert.rejects(addDocument(ME, { title: 'x', source: 'paste', kind: 'text', body: '   ' }), /nothing in it/)
    await assert.rejects(addDocument(ME, { title: 'x', source: 'upload', kind: 'pdf' }), /nothing in it/)
    await assert.rejects(addDocument(ME, { title: 'x', source: 'paste', kind: 'docx' as never, body: 'x' }), /keeps HTML/)

    // The list: newest first, only mine.
    const all = await listDocuments(ME)
    assert.deepEqual(all.map((d) => d.id), [pdf, txt, md, mail])
    assert.equal(await unreadCount(ME), 4)
    const m = all.find((d) => d.id === mail)!
    assert.ok(m.words >= 15 && m.words <= 25, `words counted from the text, not the markup (${m.words})`)
    assert.equal(all.find((d) => d.id === pdf)!.words, 0)

    // Search: a whole word, in the body; the snippet marks it; nobody else's documents.
    const ferry = await listDocuments(ME, { q: 'ferry' })
    assert.deepEqual(new Set(ferry.map((d) => d.id)), new Set([mail, md]))
    for (const d of ferry) assert.match(d.snippet ?? '', /\u0001ferry\u0002/i)
    // A part of a word still finds it, marked by hand.
    const part = await listDocuments(ME, { q: 'ordly' })
    assert.deepEqual(part.map((d) => d.id), [mail])
    assert.match(part[0].snippet ?? '', /\u0001ordly\u0002/)
    // A title match ranks first.
    const fjord = await listDocuments(ME, { q: 'fjord' })
    assert.equal(fjord[0].id, mail)
    assert.ok(!fjord.some((d) => d.title.includes('Someone')))
    // Byline, phrase, exclusion, the PDF by its title.
    assert.deepEqual((await listDocuments(ME, { q: 'nordmann' })).map((d) => d.id), [mail])
    assert.deepEqual((await listDocuments(ME, { q: '"quoted phrase"' })).map((d) => d.id), [txt])
    assert.deepEqual((await listDocuments(ME, { q: 'ferry -winter' })).map((d) => d.id), [mail])
    assert.deepEqual((await listDocuments(ME, { q: 'paper' })).map((d) => d.id), [pdf])
    // Characters that mean something to LIKE or to the search syntax are just characters.
    assert.deepEqual(await listDocuments(ME, { q: '100%_\\' }), [])
    assert.deepEqual(await listDocuments(ME, { q: '"' }), [])

    // Opening notes when; progress and finishing move it between shelves.
    const opened = await getDocument(ME, mail)
    assert.ok(opened.openedAt); assert.equal(opened.body, EMAIL); assert.equal(opened.sourceRef, '<m1@example>')
    assert.equal((await updateDocument(ME, mail, { progress: 0.4 })).progress, 0.4)
    assert.equal((await updateDocument(ME, mail, { progress: 7 })).progress, 1, 'clamped')
    const done = await updateDocument(ME, mail, { finished: true })
    assert.ok(done.finishedAt)
    assert.equal(await unreadCount(ME), 3)
    assert.deepEqual((await listDocuments(ME, { shelf: 'finished' })).map((d) => d.id), [mail])
    assert.ok(!(await listDocuments(ME)).some((d) => d.id === mail))
    assert.equal((await listDocuments(ME, { shelf: 'all' })).length, 4)
    assert.equal((await updateDocument(ME, mail, { finished: false })).finishedAt, null)
    assert.equal((await updateDocument(ME, mail, { title: '  Renamed   letter ' })).title, 'Renamed letter')

    // The PDF comes back as a PDF; nobody else can open it, or anything of mine.
    const res = await documentFile(ME, pdf)
    assert.equal(res.headers.get('content-type'), 'application/pdf')
    assert.equal(Buffer.from(await res.arrayBuffer()).toString(), '%PDF-1.4\n%fake\n')
    await assert.rejects(documentFile(OTHER, pdf), /no longer here/)
    await assert.rejects(getDocument(OTHER, mail), /no longer here/)
    await assert.rejects(removeDocument(OTHER, mail), /no longer here/)
    await assert.rejects(documentFile(ME, md), /no file/)

    // Files: what kind, and a title from inside them.
    assert.equal(kindOfFile('a.PDF', ''), 'pdf'); assert.equal(kindOfFile('a.htm', ''), 'html'); assert.equal(kindOfFile('a.md', ''), 'markdown')
    assert.equal(kindOfFile('a.org', ''), 'text'); assert.equal(kindOfFile('a.docx', 'application/vnd.openxmlformats'), null)
    assert.equal(titleOfFile('x.html', 'html', '<title>Hello &amp; bye</title>'), 'Hello & bye')
    assert.equal(titleOfFile('x.md', 'markdown', 'intro\n# The Heading\n'), 'The Heading')
    assert.equal(titleOfFile('my_long-file.txt', 'text', 'body'), 'my long file')

    await removeDocument(ME, txt)
    assert.equal(await unreadCount(ME), 3)
    console.log('Reading: all checks passed')
  } finally {
    await cleanup()
    await pool.end()
  }
}

main().catch((err) => { console.error(err); process.exit(1) })
