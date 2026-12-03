import type { Metadata } from 'next'
import { FoodPairing } from 'dunderjeep/ui'

export const metadata: Metadata = { title: 'Food Pairing Lab' }

export default function FoodPairingPage() {
  return <FoodPairing />
}
