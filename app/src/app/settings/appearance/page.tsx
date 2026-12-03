import type { Metadata } from 'next'
import Appearance from './Appearance'

export const metadata: Metadata = { title: 'Appearance' }

export default function AppearancePage() {
  return <Appearance />
}
