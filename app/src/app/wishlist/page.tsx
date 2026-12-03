import type { Metadata } from 'next'
import { auth } from '@/auth'
import '@/lib/wishlistHost'
import { wishlistPageData } from 'wishlist/server'
import { WishlistApp } from 'wishlist/ui'

export const metadata: Metadata = { title: 'Wishlist' }
export const dynamic = 'force-dynamic'

export default async function WishlistPage({ searchParams }: { searchParams: Promise<{ list?: string }> }) {
  const session = await auth()
  const { list } = await searchParams
  return <WishlistApp {...await wishlistPageData(session!.user.id, list ?? null)} />
}
