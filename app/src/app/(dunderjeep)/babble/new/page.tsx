import type { Metadata } from 'next'
import { BabbleNew } from 'dunderjeep/ui'

export const metadata: Metadata = { title: 'Babble' }

export default function BabbleNewPage() {
  return <BabbleNew />
}
