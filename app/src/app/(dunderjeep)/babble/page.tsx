import type { Metadata } from 'next'
import { BabbleLobby } from 'dunderjeep/ui'

export const metadata: Metadata = { title: 'Babble' }

export default function BabblePage() {
  return <BabbleLobby />
}
