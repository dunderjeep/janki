import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { auth } from '@/auth'
import { getDrawing, SketchError } from '@/lib/sketch/store'
import EditorLoader from './EditorLoader'

export const metadata: Metadata = { title: 'Sketch' }
export const dynamic = 'force-dynamic'

export default async function SketchPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  const uid = session!.user.id
  const { id } = await params
  try {
    const drawing = await getDrawing(uid, id)
    return <EditorLoader drawing={drawing} />
  } catch (err) {
    if (err instanceof SketchError && err.status === 404) notFound()
    throw err
  }
}
