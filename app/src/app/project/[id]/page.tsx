import type { Metadata } from 'next'
import { NotePanels } from '@/components/org/NotePanels'
import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import FrontWorkspace from '@/app/dough/front/[id]/FrontWorkspace'
import { domainFor } from '@/lib/chains/domains'
import { domainView } from '@/lib/chains/store'
import { doughView } from '@/lib/dough/view'
// The Sheets tab edits workbooks in place, in Univer.
import '@univerjs/preset-sheets-core/lib/index.css'
import '@/app/sheets/sheets.css'

export const metadata: Metadata = { title: 'Project' }
export const dynamic = 'force-dynamic'

/**
 * Every project's one page, Life's and Money's alike: its steps beside its
 * workspace, documents, links and recipes. Which file it is in (tasks.org or
 * dough.org) is its type; the page finds it in either.
 */
export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) redirect('/login')
  const uid = session.user.id
  const { id } = await params
  try {
    const life = await domainView(uid, domainFor('life')!)
    if (life.fronts.some((f) => f.id === id)) {
      return <NotePanels><FrontWorkspace initial={life} frontId={id} place="life" /></NotePanels>
    }
    // Not in Life: Money's page, which also says so if it is not there either.
    return <NotePanels><FrontWorkspace initial={await doughView(uid)} frontId={id} place="money" /></NotePanels>
  } catch (err) {
    return (
      <p className="mx-auto max-w-2xl px-4 py-10 text-sm text-amber-900">
        Projects live in the notes tasks.org and dough.org. {err instanceof Error ? err.message : ''}
      </p>
    )
  }
}
