import type { Metadata } from 'next'
import { CultureClub } from 'dunderjeep/ui'

export const metadata: Metadata = { title: 'Culture Club' }

export default function CultureClubPage() {
  return <CultureClub />
}
