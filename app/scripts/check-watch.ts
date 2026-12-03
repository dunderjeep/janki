/**
 * Check of Watching: IMDb and TVmaze answer with posters, links of each kind
 * are read for the title they name, a title added keeps its poster and gets
 * its description (a film's from Wikipedia, a series' from TVmaze), a second
 * add of the same film adds a watch instead (but not a second "want"), and one
 * owner never sees another's. The by-line import reads the org watch list's
 * shapes. Needs the network. Runs as throwaway owners removed afterwards.
 *
 *   cd app && set -a && . ./.env.local && set +a && npx tsx scripts/check-watch.ts
 */
import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { setReadingHost, type ReadingDb } from 'reading/server'
import { lookup, titleFromHeadline } from '../../reading/src/watch/lookup'
import { parseList } from '../../reading/src/watch/parse'
import { addTitle, addWatch, getTitle, listTitles, posterResponse, removeTitle, updateWatch } from '../../reading/src/watch/store'

const ME = 'watch-check-0000-me'
const OTHER = 'watch-check-0000-other'

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  setReadingHost({
    db: drizzle(pool) as unknown as ReadingDb, userId: async () => ME,
    fetchPage: async (url) => { const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }); return { html: await r.text(), url: r.url } },
  })
  const cleanup = () => pool.query(`delete from reading.watch_titles where owner_uid in ($1, $2)`, [ME, OTHER])
  await cleanup()
  try {
    assert.equal(titleFromHeadline('‘They Wait in the Dark’ Review: A Mother on the Run'), 'They Wait in the Dark')
    assert.equal(titleFromHeadline('MOJAVE | Official Trailer | Starring Oscar Isaac'), 'MOJAVE')

    const jox = await lookup('robot jox')
    assert.deepEqual(jox.failed, [])
    const rj = jox.candidates[0]
    assert.equal(rj.imdbId, 'tt0102800', 'Robot Jox first')
    assert.ok(rj.posterUrl?.includes('media-amazon'), 'with its IMDb poster')
    console.log('search:', jox.candidates.slice(0, 4).map((c) => `${c.title} ${c.year} ${c.kind} ${c.source}`).join(' | '))

    const owl = await lookup('the owl house')
    const oh = owl.candidates.find((c) => c.imdbId === 'tt8050756')
    assert.ok(oh && oh.kind === 'series' && oh.description, 'The Owl House: IMDb with TVmaze description')

    // Links.
    const byImdb = await lookup('https://www.imdb.com/title/tt1837687/')
    assert.equal(byImdb.candidates[0]?.imdbId, 'tt1837687')
    assert.equal(byImdb.candidates[0]?.link, 'https://www.imdb.com/title/tt1837687/')
    console.log('imdb link:', byImdb.candidates[0].title, byImdb.candidates[0].year, !!byImdb.candidates[0].posterUrl)
    const yt = await lookup('https://www.youtube.com/watch?v=KNrrEmLeSVk&ab_channel=YouTubeMovies')
    console.log('youtube:', yt.title, '→', yt.candidates.slice(0, 3).map((c) => `${c.title} ${c.year} ${c.source}`).join(' | '))
    assert.ok(yt.candidates.some((c) => c.source === 'youtube'), 'the video itself is offered')
    assert.ok(yt.candidates.some((c) => /mojave/i.test(c.title) && c.source === 'imdb'), 'and the film')
    const wiki = await lookup('https://en.wikipedia.org/wiki/Hausu')
    console.log('wikipedia:', wiki.candidates.slice(0, 2).map((c) => `${c.title} ${c.imdbId} ${c.source}`).join(' | '))
    assert.ok(wiki.candidates[0]?.imdbId, 'Wikipedia gives the IMDb id')
    const lb = await lookup('https://letterboxd.com/film/robot-jox/')
    console.log('letterboxd:', lb.candidates.slice(0, 2).map((c) => `${c.title} ${c.imdbId}`).join(' | '))
    assert.ok(lb.candidates.some((c) => c.imdbId === 'tt0102800'))
    const tvm = await lookup('https://www.tvmaze.com/shows/35073/the-owl-house')
    assert.equal(tvm.candidates[0]?.title, 'The Owl House')

    // Adding: poster kept, description from Wikipedia.
    const a = await addTitle(ME, { candidate: rj, recommendedBy: 'Kostanski', tags: ['Mecha'], watch: { status: 'watched', finishedOn: '2026-05-24', rating: 3.5 } })
    assert.equal(a.existed, false)
    assert.ok(a.title.poster, 'poster kept')
    assert.ok(a.title.description.length > 50, 'description from Wikipedia')
    console.log('added:', a.title.title, a.title.runtime, 'min ·', a.title.description.slice(0, 80))
    const img = await posterResponse(ME, a.title.id)
    assert.equal(img.headers.get('content-type'), 'image/jpeg')

    // Same film again: a second watch, not a second title; a "want" on it is left out.
    const again = await addTitle(ME, { candidate: rj, watch: { status: 'watched', finishedOn: '2026-11-01' } })
    assert.equal(again.existed, true)
    assert.equal(again.title.watches.length, 2)
    const want = await addTitle(ME, { candidate: rj, watch: { status: 'want' } })
    assert.equal(want.title.watches.length, 2, 'no second want')

    // A series from IMDb gets TVmaze details on add.
    const s = await addTitle(ME, { candidate: { ...oh!, description: '', seasons: null }, watch: { status: 'watching', season: 2 } })
    assert.ok(s.title.description && s.title.seasons === 3, 'series enriched from TVmaze')
    assert.equal(s.title.latest?.season, 2)
    const w = await updateWatch(ME, s.title.latest!.id, { status: 'watched' })
    assert.ok(w.latest?.finishedOn, 'watched today')
    await addWatch(ME, s.title.id, { status: 'watching', season: 3 })

    // Typed in, and the same typed in again.
    const m = await addTitle(ME, { title: 'Buffet Infinity', watch: { status: 'want', notes: 'weird looking horror' } })
    const m2 = await addTitle(ME, { title: 'buffet infinity', watch: { status: 'want' } })
    assert.equal(m2.existed, true)
    assert.equal(m.title.source, 'manual')

    // Owners.
    assert.equal((await listTitles(OTHER)).length, 0)
    await assert.rejects(getTitle(OTHER, a.title.id), /no longer here/)
    assert.equal((await listTitles(ME)).length, 3)

    // The import without Claude, on the org list's shapes.
    const { entries } = await parseList([
      '* DONE Steal - sophie turner amazon prime thriller', 'CLOSED: [2026-03-09 Mon 16:24]',
      '* TODO scarpetta - nicole kidman is a medical examiner',
      '* scanners: the showdown (scanner cop 2) - kostanski rec',
      '* [[https://www.imdb.com/title/tt1837687/][The Man with Kaleidescope Eyes]] Joe Dante movie',
      '* Halloween/horror movies', '** martin', '** hausu', '* the human voice',
    ].join('\n'), { byLine: true })
    console.log('by line:', entries.map((e) => `${e.title}[${e.status}${e.finishedYear ? ' ' + e.finishedYear : ''}${e.tags.length ? ' #' + e.tags : ''}${e.recommendedBy ? ' via ' + e.recommendedBy : ''}]`).join(' '))
    assert.equal(entries[0].status, 'watched')
    assert.equal(entries[0].finishedMonth, 3)
    assert.equal(entries[2].recommendedBy.toLowerCase(), 'kostanski')
    assert.equal(entries[3].link, 'https://www.imdb.com/title/tt1837687/')
    assert.equal(entries[3].title, 'The Man with Kaleidescope Eyes')
    assert.equal(entries[3].notes, 'Joe Dante movie')
    assert.deepEqual(entries.find((e) => e.title === 'hausu')?.tags, ['Halloween/horror'])
    assert.deepEqual(entries.find((e) => e.title === 'the human voice')?.tags, [])

    await removeTitle(ME, m.title.id)
    assert.equal((await listTitles(ME)).length, 2)
    console.log('All Watching checks passed.')
  } finally {
    await cleanup()
    await pool.end()
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
