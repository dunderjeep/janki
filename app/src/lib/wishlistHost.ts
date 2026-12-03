/**
 * janki as Wishlist's host: janki's Postgres and its signed-in user; Next's
 * contacts (contacts.org) as the people a list can be for; and Porcupin's
 * fetcher for a link's page and picture, which only reaches public addresses
 * and checks every redirect. Pictures are kept as WebP, at most 900 px; one
 * sharp cannot read (some shops' AVIF) is kept as it came, for the browser.
 * Imported for its side effect by the Wishlist page and API, and the dashboard.
 */
import sharp from 'sharp'
import { AppError } from '@janki/app-kit/api'
import { auth } from '@/auth'
import { db } from '@/db'
import { listContacts } from '@/lib/contacts'
import { didForUser, syncNotes } from '@/lib/notesHost'
import { fetchPublicPageAt, fetchRemoteImage } from '@/lib/porcupin/fetchRemote'
import { sniffImageType } from '@/lib/porcupin/images'
import { setWishlistHost, type HostContact, type WishlistDb } from 'wishlist/server'

setWishlistHost({
  db: db as unknown as WishlistDb,
  userId: async () => (await auth())?.user?.id ?? null,
  contacts: async (uid): Promise<HostContact[]> => {
    const did = await didForUser(uid)
    if (!did) return []
    await syncNotes(did).catch(() => null)
    const { contacts } = await listContacts(did)
    return contacts.map((c) => {
      const next = c.upcoming.find((u) => u.kind === 'anniversary')
      return { id: c.id, name: c.name, relation: c.relation, next: next ? { title: next.title, date: next.date } : null }
    })
  },
  contactHref: (id) => `/next?tab=contacts&contact=${encodeURIComponent(id)}`,
  fetchPage: (url) => fetchPublicPageAt(url),
  // Asked for without AVIF: sharp's decoder refuses some shops' (IKEA's).
  fetchImage: async (url) => {
    const img = await fetchRemoteImage(url, { accept: 'image/webp,image/jpeg,image/png,image/*;q=0.8,text/html;q=0.7,*/*;q=0.5' })
    return { bytes: img.bytes, type: img.contentType }
  },
  prepareImage: async (bytes) => {
    try {
      return {
        bytes: await sharp(bytes).rotate().resize(900, 900, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer(),
        type: 'image/webp',
      }
    } catch (e) {
      const type = sniffImageType(bytes)
      if (type && bytes.length <= 5 * 1024 * 1024) return { bytes, type }
      throw new AppError(`That picture could not be read (${(e as Error).message.split('\n')[0]})`)
    }
  },
})
