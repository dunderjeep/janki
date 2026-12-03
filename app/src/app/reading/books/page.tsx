import type { Metadata } from 'next'
import { auth } from '@/auth'
import '@/lib/readingHost'
import { booksPageData } from 'reading/books-api'
import { BooksApp } from 'reading/books-ui'

export const metadata: Metadata = { title: 'Dude Reads' }
export const dynamic = 'force-dynamic'

export default async function BooksPage() {
  const session = await auth()
  return <BooksApp {...await booksPageData(session!.user.id)} />
}
