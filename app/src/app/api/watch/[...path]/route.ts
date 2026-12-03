import '@/lib/readingHost'

export const dynamic = 'force-dynamic'
// Posters are fetched when a title is added, and a long list is read by Claude: both take a while.
export const maxDuration = 300
export { GET, POST, PUT, PATCH, DELETE } from 'reading/watch-api'
