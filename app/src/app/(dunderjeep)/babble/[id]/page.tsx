import type { Metadata } from 'next'
import { BabbleGame } from 'dunderjeep/ui'

export const metadata: Metadata = { title: 'Babble' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <BabbleGame gameId={(await params).id} />
}
