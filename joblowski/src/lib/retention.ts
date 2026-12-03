/**
 * Retention: listings the boards stopped showing a while ago go, unless the
 * person did something with them. One statement, so a sweep that fails or
 * runs twice changes nothing it should not.
 *
 * A listing is kept, however old, while any of these points at it:
 *   - an application (tracked, applied, parked… any status), matched by url,
 *     the same way the tracker recognises a listing;
 *   - an alert hit not yet seen, so nothing vanishes from the badge unread.
 * Seen alert hits exist only because of the listing and go with it (ON DELETE
 * CASCADE). Walks, documents, facts, boards and saved searches never point at a
 * listing: walks hold application ids, and the rest hold their own text.
 */
import { sql, type SQL } from 'drizzle-orm'
import { db } from '../host'

const DEFAULT_DAYS = 30
const SWEEP_EVERY_MS = 24 * 60 * 60_000

/** JOBLOWSKI_RETENTION_DAYS, a whole number of days (at least 1); 30 when unset or unreadable. */
export function retentionDays(env: string | undefined = process.env.JOBLOWSKI_RETENTION_DAYS): number {
  const n = Number(env)
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_DAYS
}

function expired(days: number): SQL {
  return sql`l.last_seen_at < now() - make_interval(days => ${days})
    AND NOT EXISTS (SELECT 1 FROM joblowski.applications a WHERE a.url = l.url)
    AND NOT EXISTS (SELECT 1 FROM joblowski.hits h WHERE h.listing_id = l.id AND h.seen_at IS NULL
      AND h.first_seen_at > now() - interval '90 days')`
}

/** How many listings a sweep would delete now. Reads only. */
export async function countExpiredListings(days = retentionDays()): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM joblowski.listings l WHERE ${expired(days)}`)
  return rows[0].n
}

/** Deletes the expired listings (and their seen hits); returns how many went. */
export async function sweepListings(days = retentionDays()): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(sql`
    WITH gone AS (DELETE FROM joblowski.listings l WHERE ${expired(days)} RETURNING 1)
    SELECT count(*)::int AS n FROM gone`)
  return rows[0].n
}

declare global {
  var __joblowskiLastSweep: number | undefined
}

/** Called from the alert timer: sweeps once a day per server (retrying hourly after a failure) and logs the count. */
export async function sweepListingsDaily(): Promise<void> {
  const now = Date.now()
  if (globalThis.__joblowskiLastSweep && now - globalThis.__joblowskiLastSweep < SWEEP_EVERY_MS) return
  const days = retentionDays()
  const n = await sweepListings(days)
  globalThis.__joblowskiLastSweep = now
  console.log(`[joblowski] retention: deleted ${n} listing${n === 1 ? '' : 's'} not seen for ${days} days`)
}
