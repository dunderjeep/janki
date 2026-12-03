import type { Metadata } from 'next'
import { auth } from '@/auth'
import '@/lib/cyberHost'
import { cyberPageData } from 'cyber/server'
import { CyberDashboard } from 'cyber/ui'

export const metadata: Metadata = { title: 'Cyber' }
export const dynamic = 'force-dynamic'

export default async function CyberPage() {
  const session = await auth()
  return <CyberDashboard {...await cyberPageData(session!.user.id)} />
}
