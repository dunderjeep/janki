/**
 * Adds the slots listed under "First slots" in an art manifest spec (by
 * default app/src/lib/sketch/ART-MANIFEST.md) for the art owner. Idempotent:
 * a slot that already exists is left exactly as it is (its label, alt text
 * and published art included).
 *
 *   cd app && set -a && . ./.env.local && set +a && npx tsx scripts/seed-sketch-slots.ts [spec.md] [--dry-run]
 *
 * The owner is SKETCH_ART_OWNER (a user id), the same one the public art
 * endpoints serve.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { nanoid } from 'nanoid'
import { sketchSlots } from '../src/db/schema/sketch'

const ASPECT = /^[1-9]\d{0,2}:[1-9]\d{0,2}$/
const KEY = /^([a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?)\/[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/

/** The rows of the markdown table under the "First slots" heading. */
export function firstSlots(md: string): { key: string; site: string; aspect: string; label: string }[] {
  const at = md.search(/^##+\s+First slots/m)
  if (at < 0) throw new Error('No "First slots" section in the spec')
  const out: { key: string; site: string; aspect: string; label: string }[] = []
  for (const line of md.slice(at).split('\n').slice(1)) {
    if (/^##/.test(line)) break
    const cells = line.split('|').map((c) => c.trim())
    if (cells.length < 5) continue
    const [, key, aspect, label] = cells
    const m = KEY.exec(key)
    if (!m || !ASPECT.test(aspect) || !label) continue
    out.push({ key, site: m[1], aspect, label })
  }
  if (!out.length) throw new Error('The "First slots" table has no rows')
  return out
}

async function main() {
  const args = process.argv.slice(2)
  const dry = args.includes('--dry-run')
  const spec = args.find((a) => !a.startsWith('--')) ?? path.join(__dirname, '../src/lib/sketch/ART-MANIFEST.md')
  const owner = process.env.SKETCH_ART_OWNER?.trim()
  if (!owner) throw new Error('Set SKETCH_ART_OWNER to the user id whose slots these are')
  const rows = firstSlots(readFileSync(spec, 'utf8'))
  const sorts = new Map<string, number>()
  const values = rows.map((r) => {
    const sort = sorts.get(r.site) ?? 0
    sorts.set(r.site, sort + 1)
    return { id: nanoid(), ownerUid: owner, key: r.key, site: r.site, label: r.label, aspect: r.aspect, sort }
  })
  if (dry) {
    for (const v of values) console.log(`${v.key.padEnd(24)} ${v.aspect.padEnd(5)} ${v.label}`)
    return
  }
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  try {
    const db = drizzle(pool)
    const added = await db.insert(sketchSlots).values(values).onConflictDoNothing().returning({ key: sketchSlots.key })
    console.log(`${added.length} slot(s) added, ${values.length - added.length} already there.`)
    for (const a of added) console.log('  +', a.key)
  } finally {
    await pool.end()
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
