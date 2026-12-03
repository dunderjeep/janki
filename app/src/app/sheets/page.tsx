import type { Metadata } from 'next'
import { auth } from '@/auth'
import '@/lib/sheetsHost'
import { sheetsPageData } from 'sheets/server'
import { SheetsApp } from 'sheets/ui'
import '@univerjs/preset-sheets-core/lib/index.css'
import './sheets.css'

export const metadata: Metadata = { title: 'Sheets' }
export const dynamic = 'force-dynamic'

export default async function SheetsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const session = await auth()
  const { id } = await searchParams
  return <SheetsApp {...await sheetsPageData(session!.user.id)} openId={id ?? null} />
}
