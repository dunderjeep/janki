import type { Metadata } from 'next'
import { ListenPopout } from 'reading/listen-player'

export const metadata: Metadata = { title: 'Dude Listens' }

/** The player in a window of its own (Pop out, in the header's player). */
export default function ListenPlayerPage() {
  return <ListenPopout />
}
