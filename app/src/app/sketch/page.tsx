import type { Metadata } from 'next'
import { auth } from '@/auth'
import { listDrawings } from '@/lib/sketch/store'
import SketchList from './SketchList'

export const metadata: Metadata = { title: 'Sketch' }
export const dynamic = 'force-dynamic'

export default async function SketchIndex() {
  const session = await auth()
  const drawings = await listDrawings(session!.user.id)
  return <SketchList initial={drawings} />
}
