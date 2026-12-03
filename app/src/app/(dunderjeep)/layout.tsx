/**
 * The DunderJeep apps (Leopardy, Babble, Food Pairing Lab, NaNoKingORamaThon,
 * Culture Club), moved here from the Firebase dunderjeep project. Their code is
 * the dunderjeep workspace package; these routes only mount its pages.
 */
import type { ReactNode } from 'react'
import 'dunderjeep/ui.css'

export default function DunderjeepLayout({ children }: { children: ReactNode }) {
  return children
}
