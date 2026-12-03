import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { auth } from '@/auth'
import { bucketUsage, databaseUsage, formatBytes } from '@/lib/storageUsage'

export const metadata: Metadata = { title: 'Storage' }
export const dynamic = 'force-dynamic'

/** Railway Hobby: the database's volume holds 5 GB. */
const DB_VOLUME_BYTES = 5 * 1024 ** 3

export default async function StoragePage() {
  if (!(await auth())?.user?.id) redirect('/login')
  const usage = await databaseUsage()
  const share = Math.round((usage.bytes / DB_VOLUME_BYTES) * 100)
  return (
    <div className="max-w-xl mx-auto px-6 py-8">
      <h1 className="text-xl font-semibold text-gray-900">Storage</h1>

      <section className="mt-5">
        <p className="text-sm text-gray-800">
          <span className="font-medium">Database</span> {formatBytes(usage.bytes)}
          <span className="text-gray-500"> · {share}% of the 5 GB volume on Railway Hobby</span>
        </p>
        <ul className="mt-2 divide-y divide-gray-100 text-sm">
          {usage.tables.map((t) => (
            <li key={t.name} className="flex justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate font-mono text-gray-600">{t.name}</span>
              <span className="shrink-0 tabular-nums text-gray-800">{formatBytes(t.bytes)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6">
        <Suspense fallback={<p className="text-sm text-gray-500">Counting files…</p>}>
          <Buckets />
        </Suspense>
      </section>
    </div>
  )
}

async function Buckets() {
  const buckets = await bucketUsage()
  return (
    <ul className="divide-y divide-gray-100 text-sm">
      {buckets.map((b) => {
        const atLeast = b.capped ? '≥ ' : ''
        return (
          <li key={b.bucket} className="flex justify-between gap-3 py-1.5">
            <span className="min-w-0 truncate">
              <span className="font-medium text-gray-800">Files</span> <span className="font-mono text-gray-600">{b.bucket}</span>
            </span>
            <span className="shrink-0 tabular-nums text-gray-800">
              {b.error ? (
                <span className="text-red-700">{b.error}</span>
              ) : (
                <>
                  {atLeast}{b.objects.toLocaleString('en')} {b.objects === 1 ? 'file' : 'files'} · {atLeast}{formatBytes(b.bytes)}
                  {b.capped && <span className="text-gray-500"> (stopped counting)</span>}
                </>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
