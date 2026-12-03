import type { Metadata } from 'next'
import { auth } from '@/auth'
import '@/lib/readingHost'
import { watchPageData } from 'reading/watch-api'
import { WatchApp } from 'reading/watch-ui'

export const metadata: Metadata = { title: 'Dude Watches' }
export const dynamic = 'force-dynamic'

export default async function WatchingPage() {
  const session = await auth()
  return <WatchApp {...await watchPageData(session!.user.id)} />
}
