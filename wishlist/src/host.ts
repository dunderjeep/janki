/**
 * The host: what Wishlist needs from the app it runs inside. The database and
 * who is asking; the people a list can be for (janki: Next's contacts); and
 * fetching a link's page and picture, which the host does because it knows
 * which addresses are safe to reach from its server.
 */
import { defineHost, type BaseHost, type HostDb } from '@janki/app-kit/host'

export type WishlistDb = HostDb

/** Someone a list or an item can be for, in the host's own words. */
export type HostContact = {
  id: string
  name: string
  relation: string | null
  /** Their next birthday or anniversary, if soon: what a list for them is likely for. */
  next: { title: string; date: string } | null
}

export type WishlistHost = BaseHost & {
  /** The people lists can be for; leave out when the host has none. */
  contacts?: (uid: string) => Promise<HostContact[]>
  /** Where a contact's own page is, to link to from a list. */
  contactHref?: (id: string) => string
  /** A web page's HTML and where it ended up after redirects. Throws an Error with a message for the person. */
  fetchPage: (url: string) => Promise<{ html: string; url: string }>
  /** A picture's bytes from a link: a picture's own, or a page's preview picture. */
  fetchImage: (url: string) => Promise<{ bytes: Buffer; type: string }>
  /** Makes a picture fit to keep (smaller, turned upright). Leave out to keep it as it came. */
  prepareImage?: (bytes: Buffer) => Promise<{ bytes: Buffer; type: string }>
}

const slot = defineHost<WishlistHost>('Wishlist')

export const setWishlistHost = slot.setHost
export const wishlistHost = slot.host
export const db: WishlistDb = slot.db
