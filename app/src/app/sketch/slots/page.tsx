import type { Metadata } from 'next'
import { auth } from '@/auth'
import { listSlots } from '@/lib/sketch/art'
import SlotsWall from './SlotsWall'

export const metadata: Metadata = { title: 'Sketch · Slots' }
export const dynamic = 'force-dynamic'

export default async function SlotsPage() {
  const session = await auth()
  const uid = session!.user.id
  return <SlotsWall initial={await listSlots(uid)} isArtOwner={process.env.SKETCH_ART_OWNER?.trim() === uid} />
}
