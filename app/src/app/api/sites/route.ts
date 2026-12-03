/** Signed in: the sites you have published copy to, and the doc each shows now. */
import { asUser } from '@/lib/chains/route'
import { listSites } from '@/lib/sites/copy'

export const dynamic = 'force-dynamic'

export async function GET() {
  return asUser(async (uid) => ({ sites: await listSites(uid) }))
}
