/**
 * Joblowski's listing retention by hand. The server sweeps once a day from the
 * alert timer (only where JOBLOWSKI_ALERTS is not 'off'); this shows what it
 * would do, or does it.
 *
 *   npx dotenv -e .env.local -- tsx scripts/joblowski-retention.ts --dry-run
 *   npx dotenv -e .env.local -- tsx scripts/joblowski-retention.ts --delete
 *
 * The rule is in joblowski/src/lib/retention.ts. JOBLOWSKI_RETENTION_DAYS sets the age (30).
 */
import { sql } from 'drizzle-orm'
import { db } from '@/db'
import { countExpiredListings, retentionDays, setJoblowskiHost, sweepListings } from 'joblowski/server'

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  if (dryRun === args.includes('--delete')) {
    console.error('Say --dry-run (count only) or --delete')
    process.exit(2)
  }
  setJoblowskiHost({ db, userId: async () => null })
  const days = retentionDays()
  const { rows } = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM joblowski.listings`)
  if (dryRun) {
    const n = await countExpiredListings(days)
    console.log(`${n} of ${rows[0].n} listings would go (not seen for ${days} days, and nothing refers to them)`)
  } else {
    const n = await sweepListings(days)
    console.log(`deleted ${n} of ${rows[0].n} listings (not seen for ${days} days, and nothing refers to them)`)
  }
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
