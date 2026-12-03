import type { Metadata } from 'next'
import { auth } from '@/auth'
import { listGallery } from '@/lib/sketch/art'
import GalleryList from './GalleryList'

export const metadata: Metadata = { title: 'Sketch · Gallery' }
export const dynamic = 'force-dynamic'

export default async function GalleryPage() {
  const session = await auth()
  return <GalleryList initial={await listGallery(session!.user.id)} />
}
