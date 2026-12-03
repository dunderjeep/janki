import type { Metadata } from 'next'
import { auth } from '@/auth'
import '@/lib/readingHost'
import { listenPageData } from 'reading/listen-api'
import { ListenApp } from 'reading/listen-ui'

export const metadata: Metadata = { title: 'Dude Listens' }
export const dynamic = 'force-dynamic'

export default async function ListeningPage() {
  const session = await auth()
  return <ListenApp {...await listenPageData(session!.user.id)} />
}
