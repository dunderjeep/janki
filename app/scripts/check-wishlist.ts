/**
 * Check of Wishlist: a product page's name, price and picture are read
 * (JSON-LD, Open Graph, Amazon's landing image), prices in Norwegian and
 * English spellings, a link whose page will not load still makes an item,
 * lists for contacts, collections and moving between them, a picture kept
 * once and served back, and one owner never reaching another's lists.
 * Pages are served by a fake host, so it needs no network; CHECK_NET=1 also
 * reads a few real shops through janki's own fetcher.
 *
 *   cd app && set -a && . ./.env.local && set +a && npx tsx scripts/check-wishlist.ts
 */
import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { parsePrice, previewOf, setWishlistHost, titleFromUrl, type WishlistDb } from 'wishlist/server'
import {
  addCollection, addItem, createList, forContact, getList, imageResponse, lastTouched, listLists, moveItem, removeCollection,
  removeList, setImage, updateItem, updateList,
} from '../../wishlist/src/store'
import { notTheProduct } from '../../wishlist/src/preview'

const ME = 'wishlist-check-0000-me'
const OTHER = 'wishlist-check-0000-other'

// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

const PAGES: Record<string, string> = {
  'https://shop.example/p/kaffekopp-hvit-12345': `<html><head>
    <title>Kaffekopp | Shop</title>
    <meta property="og:title" content="Kaffekopp hvit &amp; blank">
    <meta property="og:site_name" content="Shop">
    <meta property="og:image" content="/img/kopp.png">
    </head><body>
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},
      {"@type":"Product","name":"Kaffekopp hvit 35 cl","image":["https://shop.example/img/kopp-big.png"],
       "offers":{"@type":"Offer","price":"149.00","priceCurrency":"NOK"}}]}</script></body></html>`,
  'https://www.amazon.example/dp/B000': `<html><head><title>Amazon.example: Headphones</title></head><body>
    <img id="landingImage" data-old-hires="https://img.example/hp.png" src="https://img.example/hp-small.png"></body></html>`,
  'https://meta.example/thing': `<html><head><meta property="og:title" content="Lamp">
    <meta property="product:price:amount" content="1 299,00"><meta property="product:price:currency" content="nok"></head></html>`,
}

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const fetched: string[] = []
  setWishlistHost({
    db: drizzle(pool) as unknown as WishlistDb,
    userId: async () => ME,
    contacts: async () => [{ id: 'sam', name: 'Sam', relation: 'son', next: { title: 'Birthday (7)', date: '2026-12-14' } }],
    fetchPage: async (url) => {
      const html = PAGES[url]
      if (!html) throw new Error('That site answered 403')
      return { html, url }
    },
    fetchImage: async (url) => {
      fetched.push(url)
      if (!url.startsWith('https://shop.example/') && !url.startsWith('https://img.example/')) throw new Error('No such picture')
      return { bytes: PNG, type: 'image/png' }
    },
  })
  const cleanup = () => pool.query(`delete from wishlist.lists where owner_uid in ($1, $2)`, [ME, OTHER])
  await cleanup()
  try {
    // Prices however they are written.
    assert.equal(parsePrice('1 299,00'), 1299)
    assert.equal(parsePrice('1,299.50'), 1299.5)
    assert.equal(parsePrice('kr 499,-'), 499)
    assert.equal(parsePrice('12,5'), 12.5)
    assert.equal(parsePrice('1.299'), 1299)
    assert.equal(parsePrice(49.9), 49.9)
    assert.equal(parsePrice('gratis'), null)
    assert.equal(titleFromUrl('https://www.ikea.com/no/no/p/kallax-hylle-hvit-80275887/'), 'Kallax hylle hvit')

    // A page read: JSON-LD's product beats og:title; og:image is made absolute and comes first.
    const kopp = previewOf(PAGES['https://shop.example/p/kaffekopp-hvit-12345'], 'https://shop.example/p/kaffekopp-hvit-12345')
    assert.deepEqual([kopp.title, kopp.site, kopp.price, kopp.currency, kopp.image], ['Kaffekopp hvit 35 cl', 'Shop', 149, 'NOK', 'https://shop.example/img/kopp.png'])
    const amz = previewOf(PAGES['https://www.amazon.example/dp/B000'], 'https://www.amazon.example/dp/B000')
    assert.equal(amz.image, 'https://img.example/hp.png')
    assert.equal(amz.site, 'amazon.example')
    const lamp = previewOf(PAGES['https://meta.example/thing'], 'https://meta.example/thing')
    assert.deepEqual([lamp.price, lamp.currency], [1299, 'NOK'])
    console.log('previews ok')

    // A list for Sam, with collections to start.
    const l = await createList(ME, { title: 'For Sam', contactIds: ['sam', 'sam'], occasionOn: '2026-12-14', collections: ['Lego', 'Books'] })
    assert.deepEqual(l.contactIds, ['sam'])
    assert.deepEqual(l.collections.map((c) => c.title), ['Lego', 'Books'])
    const [lego, booksC] = l.collections

    // A link alone fills in the rest, picture kept.
    const a = await addItem(ME, l.id, { url: 'shop.example/p/kaffekopp-hvit-12345', collectionId: lego.id })
    assert.equal(a.item.url, 'https://shop.example/p/kaffekopp-hvit-12345')
    assert.deepEqual([a.item.title, a.item.price, a.item.currency, a.item.site], ['Kaffekopp hvit 35 cl', 149, 'NOK', 'Shop'])
    assert.ok(a.item.image, 'picture kept')
    assert.equal(a.item.imageFrom, 'https://shop.example/img/kopp.png')
    const img = await imageResponse(ME, a.item.id)
    assert.equal(img.status, 200)
    assert.equal(img.headers.get('content-type'), 'image/png')
    assert.equal((await imageResponse(OTHER, a.item.id)).status, 404, 'not another owner’s')

    // A shop that refuses: still an item, named from its address, the reason said.
    const b = await addItem(ME, l.id, { url: 'https://www.ikea.com/no/no/p/kallax-hylle-hvit-80275887/' })
    assert.equal(b.item.title, 'Kallax hylle hvit')
    assert.equal(b.item.site, 'ikea.com')
    assert.equal(b.item.image, null)
    assert.match(b.imageError ?? '', /403/)
    // Typed, no link; given fields win over the page.
    const c = await addItem(ME, l.id, { title: 'Pokémon cards', price: '99,5', currency: 'nok', priority: 1, contactId: 'sam', collectionId: booksC.id })
    assert.deepEqual([c.item.price, c.item.currency, c.item.priority, c.item.url], [99.5, 'NOK', 1, null])
    const d = await addItem(ME, l.id, { url: 'https://meta.example/thing', title: 'Desk lamp' })
    assert.deepEqual([d.item.title, d.item.price], ['Desk lamp', 1299])
    await assert.rejects(addItem(ME, l.id, { url: 'javascript:alert(1)' }), /http/)
    await assert.rejects(addItem(ME, l.id, {}), /name/)
    console.log('adding ok')

    // Status, collections, order.
    const bought = await updateItem(ME, b.item.id, { status: 'bought', collectionId: lego.id, sort: 0.5, notes: 'the white one' })
    assert.deepEqual([bought.status, bought.collectionId, bought.notes], ['bought', lego.id, 'the white one'])
    await assert.rejects(updateItem(ME, b.item.id, { status: 'stolen' }), /status/)
    let whole = await getList(ME, l.id)
    assert.deepEqual(whole.items.filter((i) => i.collectionId === lego.id).map((i) => i.title), ['Kallax hylle hvit', 'Kaffekopp hvit 35 cl'])
    assert.equal(whole.count, 4)
    assert.equal(whole.wanted, 3)
    assert.equal(whole.cover?.itemId, a.item.id)

    // A collection removed: its things go back to Unsorted.
    await removeCollection(ME, lego.id, false)
    whole = await getList(ME, l.id)
    assert.deepEqual(whole.collections.map((x) => x.title), ['Books'])
    assert.equal(whole.items.filter((i) => i.collectionId === null).length, 3)
    const kitchen = await addCollection(ME, l.id, { title: 'Kitchen' })

    // Another list, and moving a thing to it; a collection there must be that list's.
    const mine = await createList(ME, { title: 'Mine' })
    await assert.rejects(moveItem(ME, a.item.id, mine.id, kitchen.id), /another list/)
    const moved = await moveItem(ME, a.item.id, mine.id, null)
    assert.equal(moved.listId, mine.id)
    assert.equal((await getList(ME, l.id)).count, 3)

    // Pictures: uploaded, from a picture's address, from its own link again, none.
    const up = await setImage(ME, c.item.id, { bytes: PNG, type: 'image/png' })
    assert.equal(up.imageFrom, 'upload')
    await assert.rejects(setImage(ME, c.item.id, { bytes: Buffer.from('<svg/>'), type: 'image/svg+xml' }), /JPEG/)
    await assert.rejects(setImage(ME, b.item.id, { fromLink: true }), /403/)
    const again = await setImage(ME, moved.id, { fromLink: true })
    assert.equal(again.imageFrom, 'https://shop.example/img/kopp.png')
    assert.equal((await setImage(ME, c.item.id, null)).image, null)
    assert.ok((await lastTouched(ME))?.image.includes(moved.id))

    // For a contact: their list, and the thing for them on it is not repeated.
    const fc = await forContact(ME, 'sam')
    assert.deepEqual(fc.lists.map((x) => x.title), ['For Sam'])
    assert.equal(fc.items.length, 0)
    await moveItem(ME, c.item.id, mine.id, null)
    assert.deepEqual((await forContact(ME, 'sam')).items.map((i) => [i.title, i.listTitle]), [['Pokémon cards', 'Mine']])

    // One owner only.
    await assert.rejects(getList(OTHER, l.id), /No such list/)
    await assert.rejects(updateItem(OTHER, b.item.id, { title: 'x' }), /No such item/)
    await assert.rejects(addItem(OTHER, l.id, { title: 'x' }), /No such list/)
    assert.equal((await listLists(OTHER)).length, 0)
    assert.equal((await updateList(ME, l.id, { archived: true, occasionOn: 'soon' })).occasionOn, null)
    assert.deepEqual((await listLists(ME)).map((x) => [x.title, x.archived]), [['For Sam', true], ['Mine', false]])
    await removeList(ME, mine.id)
    assert.equal((await pool.query(`select count(*)::int n from wishlist.items where list_id = $1`, [mine.id])).rows[0].n, 0, 'its items go with it')
    console.log('store ok')

    if (process.env.CHECK_NET === '1') {
      const { fetchPublicPageAt } = await import('../src/lib/porcupin/fetchRemote')
      for (const url of process.argv.slice(2)) {
        try {
          const page = await fetchPublicPageAt(url)
          const wrong = notTheProduct(page.html, url, page.url)
          if (wrong) throw new Error(`${wrong} (${page.url})`)
          const p = previewOf(page.html, page.url)
          console.log(`${url}\n  → ${p.title} | ${p.site} | ${p.price ?? '-'} ${p.currency} | ${p.image ?? 'no picture'}`)
        } catch (e) {
          console.log(`${url}\n  → refused: ${(e as Error).message}`)
        }
      }
      await assert.rejects(fetchPublicPageAt('http://127.0.0.1:5433/'), /public internet/)
    }
    console.log('all ok')
  } finally {
    await cleanup()
    await pool.end()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
