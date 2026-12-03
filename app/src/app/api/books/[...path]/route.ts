import '@/lib/readingHost'

export const dynamic = 'force-dynamic'
// Covers are fetched from the catalogues when a book is added, and a long list is read by Claude: both take a while.
export const maxDuration = 300
export { GET, POST, PUT, PATCH, DELETE } from 'reading/books-api'
