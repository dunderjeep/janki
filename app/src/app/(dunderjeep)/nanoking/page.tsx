import type { Metadata } from 'next'
import { NaNo } from 'dunderjeep/ui'

export const metadata: Metadata = { title: 'NaNoKingORamaThon' }

export default function NaNoPage() {
  return <NaNo />
}
