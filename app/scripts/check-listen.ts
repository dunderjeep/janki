/**
 * Check of Listening: links of each kind are read into tracks (YouTube,
 * Spotify, SoundCloud, an audio file, a page with a player), songs are found
 * by name with previews (a Norwegian one too), a list of names is looked up
 * line by line, a file goes up to the bucket in parts and comes back whole
 * and in ranges, playlists keep their order, a preview is swapped for a link,
 * and one owner never sees another's. Needs the network and the bucket.
 * Runs as throwaway owners removed afterwards.
 *
 *   cd app && set -a && . ./.env.local && set +a && npx tsx scripts/check-listen.ts
 */
import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { setReadingHost, type ReadingDb } from 'reading/server'
import { s3, MEDIA_BUCKET } from '../src/lib/storage'
import { lookup, search, searchList, splitTitle, deezerPreview } from '../../reading/src/listen/lookup'
import { beginUpload, uploadPart, PART_SIZE } from '../../reading/src/listen/files'
import {
  addFile, addLink, addToPlaylist, audioResponse, createPlaylist, getTrack, listPlaylists, listTracks, orderPlaylist,
  played, relink, removeTracks, updateTrack,
} from '../../reading/src/listen/store'

const ME = 'listen-check-0000-me'
const OTHER = 'listen-check-0000-other'

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  setReadingHost({
    db: drizzle(pool) as unknown as ReadingDb, userId: async () => ME,
    fetchPage: async (url) => { const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }); return { html: await r.text(), url: r.url } },
    fetchImage: async (url) => { const r = await fetch(url); return { bytes: Buffer.from(await r.arrayBuffer()), type: (r.headers.get('content-type') ?? '').split(';')[0] } },
    bucket: { client: s3, name: MEDIA_BUCKET },
  })
  const cleanup = async () => {
    const r = await pool.query(`select id, owner_uid from reading.listen_tracks where owner_uid in ($1, $2)`, [ME, OTHER])
    for (const uid of [ME, OTHER]) await removeTracks(uid, r.rows.filter((x) => x.owner_uid === uid).map((x) => x.id))
    await pool.query(`delete from reading.listen_playlists where owner_uid in ($1, $2)`, [ME, OTHER])
  }
  await cleanup()
  try {
    assert.deepEqual(splitTitle('Kaizers Orchestra - Hjerteknuser (Official Video)'), { artist: 'Kaizers Orchestra', title: 'Hjerteknuser' })
    assert.equal(splitTitle('Rick Astley - Never Gonna Give You Up (4K Remaster)').title, 'Never Gonna Give You Up')
    assert.deepEqual(splitTitle('Hjerteknuser', 'KaizersVEVO - Topic'), { artist: 'KaizersVEVO', title: 'Hjerteknuser' })

    // ── Links ──
    const yt = await lookup('https://youtu.be/dQw4w9WgXcQ?si=abc')
    assert.equal(yt.kind, 'youtube'); assert.equal(yt.ref, 'dQw4w9WgXcQ')
    assert.match(yt.title, /never gonna give you up/i)
    console.log('youtube:', yt.artist, '–', yt.title)
    const ytm = await lookup('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM')
    assert.equal(ytm.ref, 'dQw4w9WgXcQ', 'YouTube Music link')

    const sp = await lookup('https://open.spotify.com/intl-de/track/4cOdK2wGLETKBW3PvgPWqT?si=x')
    assert.equal(sp.kind, 'spotify'); assert.equal(sp.ref, 'spotify:track:4cOdK2wGLETKBW3PvgPWqT')
    assert.ok(sp.title, 'Spotify names it'); assert.ok(sp.artUrl, 'with a cover')
    console.log('spotify:', sp.artist, '–', sp.title)
    assert.equal((await lookup('spotify:album:4LH4d3cOWNNsVw41Gqt2kv')).ref, 'spotify:album:4LH4d3cOWNNsVw41Gqt2kv')

    const sc = await lookup('https://soundcloud.com/forss/flickermood')
    assert.equal(sc.kind, 'soundcloud'); assert.ok(sc.title && sc.artist)
    console.log('soundcloud:', sc.artist, '–', sc.title)

    const mp3 = await lookup('https://example.org/music/03_Some_Band_-_A_Song.mp3')
    assert.equal(mp3.kind, 'url'); assert.equal(mp3.artist, '03 Some Band'); assert.equal(mp3.title, 'A Song')

    const bc = await lookup('<iframe style="border: 0;" src="https://bandcamp.com/EmbeddedPlayer/album=1234567/size=large/bgcol=ffffff/tracklist=false/transparent=true/" seamless></iframe>')
    assert.equal(bc.kind, 'embed'); assert.match(bc.ref, /^https:\/\/bandcamp\.com\/EmbeddedPlayer\/album=1234567/, 'Bandcamp embed code')

    // ── By name ──
    const hits = await search('Kaizers Orchestra Hjerteknuser')
    assert.ok(hits.length > 0, 'found by name')
    assert.ok(hits.some((h) => /hjerteknuser/i.test(h.title) && /kaizers/i.test(h.artist)), 'the Norwegian song is among them')
    console.log('search:', hits.slice(0, 4).map((h) => `${h.artist} – ${h.title} [${h.kind}]`).join(' | '))
    const dz = hits.find((h) => h.kind === 'deezer')!
    assert.ok(dz, 'a Deezer hit')
    assert.match(await deezerPreview(dz.ref), /^https:\/\/.*dzcdn\.net\//, 'a fresh Deezer preview')
    const it = (await search('Cezinando')).find((h) => h.kind === 'url')
    if (it) assert.match(it.ref, /^https:\/\/audio-ssl\.itunes\.apple\.com\//)

    const listed = await searchList('Kaizers Orchestra - Hjerteknuser\n- Strangers by Sigrid\nKarpe\nzzqqxx qqzzvv')
    assert.equal(listed.length, 4)
    assert.ok(listed[0].matches.length && /kaizers/i.test(listed[0].matches[0].artist), 'first line matched')
    assert.equal(listed[1].line, 'Strangers by Sigrid', 'the bullet is dropped')
    assert.match(listed[1].matches[0]?.artist ?? '', /sigrid/i, 'the named artist first')
    assert.match(listed[1].matches[0]?.title ?? '', /strangers/i, 'and the named song')
    assert.equal(listed[3].matches.length, 0, 'nonsense finds nothing')
    console.log('list:', listed.map((l) => `${l.line} → ${l.matches[0] ? `${l.matches[0].artist} – ${l.matches[0].title}` : '∅'}`).join(' | '))

    // ── Adding links ──
    const tYt = await addLink(ME, { candidate: yt })
    assert.equal(tYt.kind, 'youtube'); assert.ok(tYt.art, 'YouTube thumbnail kept')
    assert.equal((await addLink(ME, { candidate: yt })).id, tYt.id, 'the same link twice is one track')
    const tDz = await addLink(ME, { candidate: dz, tags: ['to listen'] })
    assert.deepEqual(tDz.tags, ['to listen']); assert.ok(tDz.duration)
    await assert.rejects(addLink(ME, { candidate: { ...yt, kind: 'embed', ref: 'javascript:alert(1)' } }), /address|https/i, 'no script links')
    await assert.rejects(addLink(ME, { candidate: { ...yt, kind: 'file' } }), /kind/i)

    // A preview swapped for the whole song keeps its names.
    const swapped = await relink(ME, tDz.id, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    assert.equal(swapped.kind, 'youtube'); assert.equal(swapped.title, tDz.title); assert.equal(swapped.artist, tDz.artist)

    // ── A file, in parts ──
    // Not real audio: the bucket and ranges are what is checked. Two parts: one full, one short.
    const size = PART_SIZE + 12345
    const bytes = Buffer.alloc(size)
    for (let i = 0; i < size; i++) bytes[i] = i % 251
    const up = await beginUpload(ME, '07 - Testers - Song.mp3', '', size)
    assert.ok(up.key.startsWith(`listen/${ME}/`))
    await assert.rejects(uploadPart(OTHER, up.key, up.uploadId, 1, bytes.subarray(0, 10)), /not yours/)
    const p1 = await uploadPart(ME, up.key, up.uploadId, 1, bytes.subarray(0, PART_SIZE))
    const p2 = await uploadPart(ME, up.key, up.uploadId, 2, bytes.subarray(PART_SIZE))
    const tf = await addFile(ME, { key: up.key, uploadId: up.uploadId, parts: [{ n: 2, ...p2 }, { n: 1, ...p1 }], name: '07 - Testers - Song.mp3', type: '', size, title: 'Song', artist: 'Testers', trackNo: 7, duration: 201.4 })
    assert.equal(tf.kind, 'file'); assert.equal(tf.fileType, 'audio/mpeg'); assert.equal(tf.fileSize, size); assert.equal(tf.trackNo, 7)
    const whole = await audioResponse(ME, tf.id, null)
    assert.equal(whole.status, 200); assert.equal(whole.headers.get('accept-ranges'), 'bytes')
    assert.ok(Buffer.from(await whole.arrayBuffer()).equals(bytes), 'the file comes back whole')
    const mid = await audioResponse(ME, tf.id, `bytes=${PART_SIZE - 5}-${PART_SIZE + 4}`)
    assert.equal(mid.status, 206); assert.equal(mid.headers.get('content-range'), `bytes ${PART_SIZE - 5}-${PART_SIZE + 4}/${size}`)
    assert.ok(Buffer.from(await mid.arrayBuffer()).equals(bytes.subarray(PART_SIZE - 5, PART_SIZE + 5)), 'a range across the parts')
    const tail = await audioResponse(ME, tf.id, 'bytes=-100')
    assert.equal(tail.headers.get('content-range'), `bytes ${size - 100}-${size - 1}/${size}`)
    assert.equal((await audioResponse(ME, tf.id, `bytes=${size + 10}-`)).status, 416)
    await assert.rejects(audioResponse(OTHER, tf.id, null), /not here/)

    // ── Changing, counting, playlists ──
    assert.equal((await updateTrack(ME, tf.id, { album: 'Check', tags: ['a', 'a', ' b '] })).tags.join(','), 'a,b')
    await played(ME, tf.id)
    assert.equal((await getTrack(ME, tf.id)).plays, 1)
    const pl = await createPlaylist(ME, 'Mix', [tYt.id, tf.id])
    await addToPlaylist(ME, pl.id, [tDz.id])
    await assert.rejects(addToPlaylist(OTHER, pl.id, [tYt.id]), /not here/)
    let mine = (await listPlaylists(ME))[0]
    assert.deepEqual(mine.items.map((i) => i.trackId), [tYt.id, tf.id, tDz.id])
    await orderPlaylist(ME, pl.id, [...mine.items].reverse().map((i) => i.id))
    mine = (await listPlaylists(ME))[0]
    assert.deepEqual(mine.items.map((i) => i.trackId), [tDz.id, tf.id, tYt.id], 'reordered')

    // ── Owners ──
    assert.equal((await listTracks(OTHER)).length, 0)
    assert.equal((await listTracks(ME)).length, 3)

    // ── Removing takes the file from the bucket ──
    await removeTracks(ME, [tf.id])
    assert.equal((await listPlaylists(ME))[0].items.length, 2, 'off the playlist too')
    const { GetObjectCommand } = await import('@aws-sdk/client-s3')
    await assert.rejects(s3.send(new GetObjectCommand({ Bucket: MEDIA_BUCKET, Key: up.key })), 'the object is gone')
    console.log('listen check: all good')
  } finally {
    await cleanup()
    await pool.end()
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
