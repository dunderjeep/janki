/**
 * Agent (scope "sites"): the site's copy doc (SITE-COPY.md), the one it shows now.
 *
 *   GET                          the doc's id and title, its Markdown and sha, and the published rev
 *   PUT  {markdown, expectedSha} saves the doc (an auto snapshot keeps the old text); 409 when it changed since
 *   POST {}                      publishes the doc's current text as the site's next rev
 */
import { NextResponse, type NextRequest } from 'next/server'
import { asAgent, jsonBody } from '@/lib/agent/route'
import { ChainError } from '@/lib/chains/errors'
import { listSites, publishCopy } from '@/lib/sites/copy'
import { readBody, saveBody } from '@/lib/scatterbrain/store'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ site: string }> }

/** The doc the site currently shows. Choosing another doc is left to the editor. */
async function currentDoc(uid: string, site: string) {
  const current = (await listSites(uid)).find((s) => s.site === site)?.current
  if (!current?.docId) throw new ChainError(`Nothing is published to ${site}: publish a doc from its project's Docs first`, 404)
  return current as typeof current & { docId: string }
}

export function GET(req: NextRequest, { params }: Ctx) {
  return asAgent(req, 'sites', async (uid) => {
    const site = (await params).site
    const doc = await currentDoc(uid, site)
    const body = await readBody(uid, doc.docId)
    return {
      site,
      doc: { id: doc.docId, title: doc.title },
      published: { rev: doc.rev, publishedAt: doc.publishedAt },
      markdown: body.markdown,
      sha: body.sha,
      missing: body.missing,
    }
  })
}

export function PUT(req: NextRequest, { params }: Ctx) {
  return asAgent(req, 'sites', async (uid) => {
    const doc = await currentDoc(uid, (await params).site)
    const body = await jsonBody(req)
    if (typeof body.markdown !== 'string') throw new ChainError('markdown is the whole doc, as text')
    // force is never passed: a doc changed since it was read is refused, not overwritten
    const result = await saveBody(uid, doc.docId, { markdown: body.markdown, expectedSha: body.expectedSha })
    return 'conflict' in result ? NextResponse.json(result, { status: 409, headers: { 'Cache-Control': 'no-store' } }) : { ok: true, sha: result.sha }
  })
}

export function POST(req: NextRequest, { params }: Ctx) {
  return asAgent(req, 'sites', async (uid) => {
    const site = (await params).site
    const doc = await currentDoc(uid, site)
    return publishCopy(uid, site, doc.docId)
  })
}
