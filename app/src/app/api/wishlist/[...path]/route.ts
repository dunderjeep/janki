import '@/lib/wishlistHost'

export const dynamic = 'force-dynamic'
// Adding a link fetches its page and its picture: shops can be slow.
export const maxDuration = 60
export { GET, POST, PUT, PATCH, DELETE } from 'wishlist/api'
