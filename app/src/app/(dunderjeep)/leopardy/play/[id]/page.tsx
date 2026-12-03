import type { Metadata } from 'next'
import { LeopardyGame } from 'dunderjeep/ui'

export const metadata: Metadata = { title: 'Leopardy' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <LeopardyGame gameId={(await params).id} role="player" />
}
