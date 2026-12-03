import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import OrgApp from './OrgApp'

export const metadata: Metadata = { title: 'Org' }
export const dynamic = 'force-dynamic'

/** Every note, to search and edit as org text: ?n=<record key> opens that one, else the one edited last. */
export default async function OrgPage({ searchParams }: { searchParams: Promise<{ n?: string }> }) {
  const session = await auth()
  if (!session?.user?.id) redirect('/login?callbackUrl=/org')
  const { n } = await searchParams
  return <OrgApp initial={n && /^[a-z2-7]{13}$/.test(n) ? n : null} />
}
