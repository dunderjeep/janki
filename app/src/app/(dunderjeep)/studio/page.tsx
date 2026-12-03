import type { Metadata } from 'next'
import { auth } from '@/auth'
import { Studio } from 'dunderjeep/ui'

export const metadata: Metadata = { title: 'DunderJeep Studio' }

export default async function StudioPage() {
  const session = await auth()
  return <Studio signedIn={!!session?.user} />
}
