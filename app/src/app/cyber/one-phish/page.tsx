import type { Metadata } from 'next'
import { auth } from '@/auth'
import '@/lib/cyberHost'
import { storyPageData } from 'cyber/server'
import { ONE_PHISH } from 'cyber/story'
import { StoryPlayer } from 'cyber/ui'

export const metadata: Metadata = { title: 'One Phish · Cyber' }
export const dynamic = 'force-dynamic'

export default async function OnePhishPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const session = await auth()
  const { step } = await searchParams
  const n = Number(step)
  return <StoryPlayer story={ONE_PHISH} {...await storyPageData(session!.user.id, ONE_PHISH.id)} step={Number.isInteger(n) ? n : undefined} />
}
