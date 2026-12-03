import type { Metadata } from 'next'
import { Leopardy, SAMPLE_BOARD } from 'dunderjeep/ui'

export const metadata: Metadata = { title: 'Leopardy' }

export default function LeopardyPage() {
  return <Leopardy data={SAMPLE_BOARD} />
}
