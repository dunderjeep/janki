import type { Metadata } from 'next'
import { LeopardyGames } from 'dunderjeep/ui'

export const metadata: Metadata = { title: 'Leopardy games' }

export default function LeopardyGamesPage() {
  return <LeopardyGames signInHref="/login?callbackUrl=%2Fleopardy%2Fgames" />
}
