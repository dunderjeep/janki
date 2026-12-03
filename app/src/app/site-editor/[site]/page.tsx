import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { auth } from '@/auth'
import { layoutState } from '@/lib/sites/layout'
import { isSiteOwner } from '@/lib/sites/web/data'
import { webSite } from '@/lib/sites/web/where'
import SiteEditor from './SiteEditor'

export const metadata: Metadata = { title: 'Page layout' }
export const dynamic = 'force-dynamic'

/** The sites owner's layout editor for a site's front page (lib/sites/layout.ts). Anyone else: a 404. */
export default async function SiteEditorPage({ params }: { params: Promise<{ site: string }> }) {
  const { site } = await params
  const uid = (await auth())?.user?.id
  if (!webSite(site) || !isSiteOwner(uid)) notFound()
  const state = await layoutState(uid!, site)
  return <SiteEditor initial={state} siteName={webSite(site)!.name} />
}
