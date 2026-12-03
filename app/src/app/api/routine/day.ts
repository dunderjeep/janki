import { todayString } from '@/lib/orgDailies'

/** A YYYY-MM-DD from the client, which knows the local day; today on the server otherwise. */
export const dayParam = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : todayString())
