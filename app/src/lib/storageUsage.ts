/**
 * How much janki keeps: the database's size and its largest tables, and the
 * objects in the storage buckets. For Settings → Storage.
 */
import { ListObjectsV2Command, type ListObjectsV2CommandOutput } from '@aws-sdk/client-s3'
import { sql } from 'drizzle-orm'
import { db } from '@/db'
import { s3 } from '@/lib/storage'

export type DbUsage = { bytes: number; tables: { name: string; bytes: number }[] }
export type BucketUsage = { bucket: string; objects: number; bytes: number; capped: boolean; error: string | null }

export async function databaseUsage(): Promise<DbUsage> {
  const [size, tables] = await Promise.all([
    db.execute<{ bytes: string }>(sql`SELECT pg_database_size(current_database())::text AS bytes`),
    db.execute<{ name: string; bytes: string }>(sql`
      SELECT n.nspname || '.' || c.relname AS name, pg_total_relation_size(c.oid)::text AS bytes
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'm', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
      ORDER BY pg_total_relation_size(c.oid) DESC
      LIMIT 5`),
  ])
  return { bytes: Number(size.rows[0].bytes), tables: tables.rows.map((t) => ({ name: t.name, bytes: Number(t.bytes) })) }
}

/** The buckets janki writes to, each once: on Railway all five names are the same bucket. */
export function bucketNames(env: Record<string, string | undefined> = process.env): string[] {
  return [
    ...new Set([
      env.MINIO_BUCKET ?? 'janki-media',
      env.NOTES_BUCKET ?? 'notes-blobs',
      env.DOUGH_DOCUMENTS_BUCKET ?? 'dough-documents',
      env.PORCUPIN_BUCKET ?? 'porcupin-images',
      env.BOKKI_RECEIPTS_BUCKET ?? 'bokki-receipts',
    ]),
  ]
}

/**
 * Counts every bucket's objects and bytes, page by page, until `budgetMs` is
 * spent; a bucket left unfinished is `capped`, so its numbers are a floor.
 */
export async function bucketUsage(budgetMs = 8000): Promise<BucketUsage[]> {
  const deadline = Date.now() + budgetMs
  const out: BucketUsage[] = []
  for (const bucket of bucketNames()) {
    const u: BucketUsage = { bucket, objects: 0, bytes: 0, capped: false, error: null }
    out.push(u)
    let token: string | undefined
    try {
      do {
        if (Date.now() >= deadline) {
          u.capped = true
          break
        }
        const page: ListObjectsV2CommandOutput = await s3.send(
          new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token, MaxKeys: 1000 }),
          { abortSignal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) },
        )
        for (const o of page.Contents ?? []) {
          u.objects += 1
          u.bytes += o.Size ?? 0
        }
        token = page.IsTruncated ? page.NextContinuationToken : undefined
      } while (token)
    } catch (err) {
      if (Date.now() >= deadline) u.capped = true
      else u.error = err instanceof Error && err.name === 'NoSuchBucket' ? 'no such bucket' : 'could not be listed'
    }
  }
  return out
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ['kB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`
}
