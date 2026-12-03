/**
 * Cyber's HTTP API. A host mounts it at /api/cyber/[...path]:
 *
 *   export { GET, POST, PUT, PATCH, DELETE } from 'cyber/api'
 */
import { createApi, type Route } from '@janki/app-kit/api'
import { cyberHost } from './host'
import { runLive } from './live'
import { addResults, gradesFor, history, latestResults, markManual, resetGrades, setGrade } from './store'

/** Everything the dashboard starts with. */
export async function cyberPageData(uid: string) {
  const host = cyberHost()
  const [results, grades] = await Promise.all([latestResults(uid), gradesFor(uid, 'one-phish')])
  return { results, grades, probing: host.selfUrl(), where: host.where() }
}

/** Everything a story page starts with. */
export async function storyPageData(uid: string, story: string) {
  return { grades: await gradesFor(uid, story) }
}

const routes: Route[] = [
  ['GET', 'state', async ({ uid }) => ({ results: await latestResults(uid), grades: await gradesFor(uid, 'one-phish') })],
  // Probes the site from outside and records what it saw.
  ['POST', 'run', async ({ uid }) => {
    await addResults(uid, await runLive())
    return { results: await latestResults(uid) }
  }],
  ['GET', 'checks/:id/history', async ({ uid, p }) => ({ history: await history(uid, p.id) })],
  // body: { status: ok|warn|fail|na, note? }
  ['POST', 'checks/:id', async ({ uid, p, body }) => ({ result: await markManual(uid, p.id, await body()) })],
  ['GET', 'grades/:story', async ({ uid, p }) => ({ grades: await gradesFor(uid, p.story) })],
  // body: { story, step, grade: 0|1|2 }
  ['POST', 'grades', async ({ uid, body }) => ({ grade: await setGrade(uid, await body()) })],
  ['DELETE', 'grades/:story', async ({ uid, p }) => resetGrades(uid, p.story)],
]

export const { GET, POST, PUT, PATCH, DELETE } = createApi('cyber', cyberHost, routes)
