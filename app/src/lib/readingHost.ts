/**
 * janki as Reading's host: janki's Postgres and its signed-in user, and Next's
 * projects (Life's and Money's) to file a document under: it goes on the
 * project page's Documents tab. Mail puts emails on the list through this too
 * (see lib/mailHost).
 * Claude reads a hand-written reading list into books for Books' import, and
 * a watch list into titles for Watching's. Listening keeps uploaded music in
 * the media bucket.
 * Imported for its side effect by the Reading page and API, and by Mail's host.
 */
import { auth } from '@/auth'
import { db } from '@/db'
import { overallView } from '@/lib/chains/store'
import { addAttachment } from '@/lib/dough/frontAttachments'
import { setReadingHost, type HostProject, type ReadingDb } from 'reading/server'
import { fetchPublicPageAt, fetchRemoteImage } from '@/lib/porcupin/fetchRemote'
import { complete } from './readingComplete'
import '@/lib/joblowskiHost'
import { fileDocument, jobsToFileTo } from 'joblowski/server'
import { sql } from 'drizzle-orm'
import { MEDIA_BUCKET, s3 } from '@/lib/storage'

setReadingHost({
  db: db as unknown as ReadingDb,
  userId: async () => (await auth())?.user?.id ?? null,
  // A project is a top-level heading that is not a task, done, or a list (:area:), as on Next's board; parked ones too.
  projects: async (uid) => {
    const { outline } = await overallView(uid)
    return outline.flatMap(({ domain, fronts }): HostProject[] => fronts
      .filter((f) => !f.todo && !f.done && !f.tags.includes('area'))
      .map((f) => ({ id: f.id, title: f.title, group: domain.title })))
      // The jobs in Joblowski: a block of their own, found by typing.
      .concat((await jobsToFileTo(uid)).map((j) => ({ id: `job:${j.id}`, title: j.label, group: 'Joblowski', section: 'job' })))
  },
  attachToProject: async (uid, projectId, docId) => {
    if (projectId.startsWith('job:')) {
      // Linked from the job's Documents; the document stays in Reading.
      const r = await db.execute(sql`select title, byline from reading.documents where id = ${docId} and owner_uid = ${uid}`)
      const d = r.rows[0] as { title: string; byline: string | null } | undefined
      if (!d) throw new Error('That document is not there')
      await fileDocument(uid, projectId.slice(4), { title: d.title, byline: d.byline, url: `/reading?d=${encodeURIComponent(docId)}` })
      return
    }
    await addAttachment(uid, projectId, { kind: 'reading', refId: docId })
  },
  ...(process.env.JANKI_ANTHROPIC_KEY ? { complete } : {}),
  // Watching reads a pasted link's page for its title, and a poster from it: Porcupin's public-only fetcher.
  fetchPage: (url) => fetchPublicPageAt(url),
  fetchImage: async (url) => {
    const img = await fetchRemoteImage(url, { accept: 'image/webp,image/jpeg,image/png,image/*;q=0.8,text/html;q=0.7,*/*;q=0.5' })
    return { bytes: img.bytes, type: img.contentType }
  },
  // Listening's uploaded music: the media bucket, under listen/<uid>/.
  bucket: { client: s3, name: MEDIA_BUCKET },
})
