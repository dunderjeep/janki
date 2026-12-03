import type { Metadata } from 'next'
import { auth } from '@/auth'
import '@/lib/readingHost'
import { readingPageData } from 'reading/server'
import { ReadingApp } from 'reading/ui'

export const metadata: Metadata = { title: 'Reading' }
export const dynamic = 'force-dynamic'

export default async function ReadingPage() {
  const session = await auth()
  return <ReadingApp {...await readingPageData(session!.user.id)} />
}
