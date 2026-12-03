import '@/lib/cyberHost'

export const dynamic = 'force-dynamic'
// Run checks probes the live site from outside: give slow answers time.
export const maxDuration = 120
export { GET, POST, PUT, PATCH, DELETE } from 'cyber/api'
