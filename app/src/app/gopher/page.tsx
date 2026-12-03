import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import GopherApp from '@/components/gopher/GopherApp'

export const metadata: Metadata = { title: 'Gopher' }
export const dynamic = 'force-dynamic'

export default async function GopherPage() {
  const session = await auth()
  if (!session?.user?.id) redirect('/login')
  return <GopherApp />
}
