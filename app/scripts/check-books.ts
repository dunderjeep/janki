/**
 * Check of Books: the catalogues (Open Library, Nasjonalbiblioteket) answer
 * and give covers, a book added from one keeps its cover, reads and shelves,
 * a second add of the same book adds a read instead, covers are only fetched
 * from the catalogues, and one owner never sees another's books. With
 * CHECK_PARSE=1 it also has Claude read a few lines of a hand-written list.
 * Needs the network. Runs as throwaway owners whose books are removed afterwards.
 *
 *   cd app && set -a && . ./.env.local && set +a && npx tsx scripts/check-books.ts
 */
import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { readingHost, setReadingHost, type ReadingDb } from 'reading/server'
import { fetchCover, lookup, naturalName } from '../../reading/src/books/lookup'
import { parseList } from '../../reading/src/books/parse'
import { addBook, addRead, coverResponse, getBook, listBooks, removeBook, setCover, updateBook, updateRead } from '../../reading/src/books/store'
import { complete } from '../src/lib/readingComplete'

const ME = 'books-check-0000-me'
const OTHER = 'books-check-0000-other'

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  setReadingHost({ db: drizzle(pool) as unknown as ReadingDb, userId: async () => ME, ...(process.env.CHECK_PARSE === '1' ? { complete } : {}) })
  const cleanup = () => pool.query(`delete from reading.books where owner_uid in ($1, $2)`, [ME, OTHER])
  await cleanup()
  try {
    assert.equal(naturalName('Kabíček, Ronald'), 'Ronald Kabíček')
    assert.equal(naturalName('Junji Itō'), 'Junji Itō')

    // The catalogues: an English comic from Open Library, a Norwegian one from NB.
    const remina = await lookup('Remina Junji Ito')
    assert.deepEqual(remina.failed, [])
    const ol = remina.candidates.find((c) => c.source === 'openlibrary' && /remina/i.test(c.title))
    assert.ok(ol, 'Open Library has Remina')
    assert.ok(ol.coverUrl && ol.isbn, 'with a cover and an ISBN')
    const krogh = await lookup('Brennpunkt Oslo Kabicek')
    const nb = krogh.candidates.find((c) => c.source === 'nb' && /brennpunkt/i.test(c.title))
    assert.ok(nb?.coverUrl, 'NB has Brennpunkt: Oslo with a cover')
    assert.ok(nb.authors.includes('Ronald Kabíček'))
    console.log(`lookup ok: ${remina.candidates.length} for Remina (best ${remina.candidates[0].title}, ${remina.candidates[0].match}); NB: ${nb.title} ${nb.year}`)

    // Covers only from the catalogues' hosts.
    await assert.rejects(fetchCover('https://example.com/x.jpg'), /Covers come from/)
    await assert.rejects(fetchCover('http://covers.openlibrary.org/b/id/1-L.jpg'), /Covers come from/)
    assert.equal(await fetchCover('https://covers.openlibrary.org/b/id/999999999-L.jpg?default=false'), null, 'no cover is null, not a placeholder')

    // Added from Open Library: cover kept, description fetched, read on its shelf.
    const added = await addBook(ME, { candidate: ol, read: { status: 'read', format: 'graphic', finishedOn: '2026-10-01', precision: 'month', rating: 4, notes: 'Alien planet eats the earth.' } })
    assert.equal(added.existed, false)
    const b = added.book
    assert.ok(b.cover, 'cover kept')
    assert.equal(b.latest?.status, 'read')
    assert.equal(b.latest?.precision, 'month')
    assert.equal(b.latest?.notes, 'Alien planet eats the earth.')
    const img = await coverResponse(ME, b.id)
    assert.match(img.headers.get('content-type')!, /^image\//)
    assert.ok((await img.arrayBuffer()).byteLength > 1500)
    console.log(`added: ${b.title} by ${b.authors.join(', ')}, ${b.pages ?? '?'} pages, description ${b.description.length} chars`)

    // From NB too.
    const n = (await addBook(ME, { candidate: nb, read: { status: 'want' } })).book
    assert.ok(n.cover, 'NB cover kept')
    assert.equal(n.latest?.status, 'want')
    assert.equal(n.latest?.finishedOn, null)

    // The same book again: a second read on it, no second copy.
    const again = await addBook(ME, { candidate: ol, read: { status: 'reading' } })
    assert.equal(again.existed, true)
    assert.equal(again.book.id, b.id)
    assert.equal(again.book.reads.length, 2)
    assert.equal(again.book.latest?.status, 'reading', 'a re-read moves it back to Reading')
    assert.ok(again.book.latest?.startedOn, 'started today')
    assert.equal((await listBooks(ME)).length, 2)

    // Reading it: finishing gives today; rating in halves.
    const r = again.book.latest!
    let v = await updateRead(ME, r.id, { status: 'read', rating: 3.7 })
    const done = v.reads.find((x) => x.id === r.id)!
    assert.equal(done.finishedOn, new Date().toISOString().slice(0, 10))
    assert.equal(done.rating, 3.5)
    await assert.rejects(updateRead(ME, r.id, { finishedOn: '31/10/2026' }), /Dates are written/)
    await assert.rejects(updateRead(ME, r.id, { status: 'binned' }), /wanted, reading, read or dropped/)

    // Typed in, with no catalogue: no cover until one is given.
    const typed = (await addBook(ME, { title: '  Tits &  Clits ', authors: ['Joyce Farmer', 'Lyn Chevli'], read: { status: 'read', finishedOn: '2025-08-01', precision: 'month' } })).book
    assert.equal(typed.title, 'Tits & Clits')
    assert.equal(typed.cover, null)
    await assert.rejects(setCover(ME, typed.id, { bytes: Buffer.from('nope'), type: 'text/html' }), /JPEG, PNG/)
    v = await setCover(ME, typed.id, { url: ol.coverUrl! })
    assert.ok(v.cover)
    v = await setCover(ME, typed.id, null)
    assert.equal(v.cover, null)
    v = await updateBook(ME, typed.id, { series: 'Tits & Clits', seriesNo: 1, year: 1972 })
    assert.equal(v.seriesNo, 1)
    assert.equal(v.year, 1972)
    v = await addRead(ME, typed.id, { status: 'dropped', finishedOn: null })
    assert.equal(v.reads.length, 2)

    // Someone else sees none of it.
    assert.equal((await listBooks(OTHER)).length, 0)
    await assert.rejects(getBook(OTHER, b.id), /no longer here/)
    await assert.rejects(coverResponse(OTHER, b.id), /no cover/)

    await removeBook(ME, typed.id)
    assert.equal((await listBooks(ME)).length, 2)
    const { rows } = await pool.query('select count(*)::int n from reading.book_reads where book_id = $1', [typed.id])
    assert.equal(rows[0].n, 0, 'its reads go with it')

    // Without a model: a book per line.
    if (!readingHost().complete) {
      const { entries, by } = await parseList('* Read\r\n** 2026\r\n*** October\r\n09) Ito, Junji. (2020) Remina.  Alien planet eats the earth.\r\n2. Heath, C. (2007). [[id:abc][Make it Stick]]. 3/5.\r\n*** Sept\r\n**** Salem\'s Lot, Stephen King. 3/5  Vampires go wild\r\n**** Supernova in the East, Dan Carlin, podcast.\r\n* Want to Read\r\n** Birnham Wood, Elanor Cattan\r\n')
      assert.equal(by, 'line')
      assert.deepEqual(entries.map((e) => e.title), ['Remina', 'Make it Stick', "Salem's Lot", 'Supernova in the East', 'Birnham Wood'])
      const [remina, stick, salem, supernova, birnam] = entries
      assert.deepEqual([remina.authors, remina.year, remina.finishedYear, remina.finishedMonth, remina.notes], [['Junji Ito'], 2020, 2026, 10, 'Alien planet eats the earth.'])
      assert.deepEqual([stick.orgId, stick.rating, stick.authors], ['abc', 3, ['C. Heath']])
      assert.deepEqual([salem.authors, salem.finishedMonth, salem.rating, salem.notes], [['Stephen King'], 9, 3, 'Vampires go wild'])
      assert.equal(supernova.isBook, false)
      assert.deepEqual([birnam.status, birnam.finishedYear], ['want', null])
    } else {
      const { entries, by } = await parseList(`* Read
** 2026
*** October
09) Ito, Junji. (2020) Remina.  Alien planet eats the earth.
06) Vaughan, Brian K. () Paper Girls 6. The end.  all gets put back in place.
** 2025
*** Oct (31 books)
**** Palahniuk, C. (2010).  Tell-All. 2.5/5.  assistant manipulates actors
**** Supernova in the East IV-VI, Dan Carlin, podcast.  5/5.  Pacific War with Japan.
*** Nov
5. Heath, C. (2007). [[id:3174a26a-4587-4fb4-9428-f499b7a7df14][Make it Stick]].
* Want to Read
** Birnham Wood, Elanor Cattan`)
      assert.equal(by, 'model')
      console.log(JSON.stringify(entries, null, 1))
      const t = (s: string) => entries.find((e) => e.title.includes(s))!
      assert.equal(t('Remina').finishedYear, 2026)
      assert.equal(t('Remina').finishedMonth, 10)
      assert.equal(t('Remina').format, 'graphic')
      assert.equal(t('Paper Girls').seriesNo, 6)
      assert.equal(t('Tell-All').rating, 2.5)
      assert.equal(t('Supernova').isBook, false)
      assert.equal(t('Make it Stick').orgId, '3174a26a-4587-4fb4-9428-f499b7a7df14')
      assert.equal(t('Make it Stick').finishedMonth, 11)
      assert.equal(entries.find((e) => /Birnam|Birnham/.test(e.title))?.status, 'want')
    }
    console.log('books check ok')
  } finally {
    await cleanup()
    await pool.end()
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
