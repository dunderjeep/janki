import '@/lib/readingHost'

export const dynamic = 'force-dynamic'
// Cover art is fetched when a link is added, and a list of songs is looked up one by one: both take a while.
export const maxDuration = 300
export { GET, POST, PUT, PATCH, DELETE } from 'reading/listen-api'
