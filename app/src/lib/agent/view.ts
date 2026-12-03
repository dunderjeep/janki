/**
 * What /api/agent hands an agent: the same projects, steps and next actions
 * the Dough and Next pages show, trimmed to what is needed to talk about them
 * and act on them (ids, titles, states), so a whole domain fits in a reply.
 */
import 'server-only'
import { domainFor } from '@/lib/chains/domains'
import { ChainError, domainView, overallView, type Waiting } from '@/lib/chains/store'
import { lastClosed, type ChainNode, type NextAction } from '@/lib/chains/tree'
import { doughView } from '@/lib/dough/view'

export type Step = {
  id: string
  todo: string | null
  title: string
  waits?: string[]
  links?: string[]
  scheduled?: string
  deadline?: string
  waitingOn?: string
  steps?: Step[]
  /** Done or cancelled steps left out under this one. */
  doneSteps?: number
}

export type Project = {
  id: string
  title: string
  purpose: string | null
  state: 'active' | 'parked' | 'someday' | 'done'
  area: boolean
  /** The last day anything was ticked off, money logged, etc. (Dough). */
  lastMoved: string | null
  /** Why Dough says it needs a move ("teed up for today", "stalled 19 days", "no moves yet"), or null. */
  needsMove: string | null
  /** The step Next would offer for it, if any. */
  next: string | null
  steps: Step[]
  doneSteps: number
}

const isDone = (n: ChainNode) => n.done

function stepsOf(nodes: ChainNode[], withDone: boolean): { steps: Step[]; doneSteps: number } {
  const steps: Step[] = []
  let doneSteps = 0
  for (const n of nodes) {
    if (isDone(n) && !withDone) { doneSteps++; continue }
    const s: Step = { id: n.id, todo: n.todo, title: n.title }
    if (n.waits.length) s.waits = n.waits
    if (n.links.length) s.links = n.links
    if (n.scheduled) s.scheduled = n.scheduled
    if (n.deadline) s.deadline = n.deadline
    if (n.waitingOn) s.waitingOn = n.waitingOn
    if (n.children.length) {
      const sub = stepsOf(n.children, withDone)
      if (sub.steps.length) s.steps = sub.steps
      if (sub.doneSteps) s.doneSteps = sub.doneSteps
    }
    steps.push(s)
  }
  return { steps, doneSteps }
}

const day = (ts: string | null) => (ts ? /(\d{4}-\d{2}-\d{2})/.exec(ts)?.[1] ?? null : null)

const nextAction = (a: NextAction) => ({ id: a.id, title: a.title, project: a.path[0] ?? null, path: a.path, then: a.then, needsStep: a.needsStep || undefined })
const waitingAction = (w: Waiting) => ({ ...nextAction(w.action), waitsOn: w.on, waitingFor: w.who })

export async function agentProjects(uid: string, key: string, withDone = false) {
  const domain = domainFor(key)
  if (!domain) throw new ChainError('domain is money or life', 404)
  const money = domain.key === 'money'
  const dough = money ? await doughView(uid) : null
  const view = dough ?? (await domainView(uid, domain))
  const moved = (f: ChainNode): string | null =>
    dough ? dough.signals.fronts[f.id]?.lastMoved ?? null : [lastClosed(f), day(f.touched)].filter((d): d is string => !!d).sort().pop() ?? null

  const projects: Project[] = view.fronts.map((f) => {
    const lastMoved = moved(f)
    const { steps, doneSteps } = stepsOf(f.children, withDone)
    return {
      id: f.id,
      title: f.title,
      purpose: f.purpose,
      state: f.done ? 'done' : f.parked ? 'parked' : f.someday ? 'someday' : 'active',
      area: f.tags.includes('area'),
      lastMoved,
      needsMove: dough?.needs.find((n) => n.frontId === f.id)?.reason ?? null,
      next: view.next.find((a) => a.frontId === f.id)?.title ?? null,
      steps,
      doneSteps,
    }
  })
  return {
    domain: domain.key,
    file: domain.file,
    projects,
    ...(dough ? { today: dough.today, needsMove: dough.needs } : {}),
    next: view.next.map(nextAction),
    waiting: view.waiting.map(waitingAction),
  }
}

/** Every domain's next actions in your order, as Next's Do tab has them. */
export async function agentNext(uid: string) {
  const v = await overallView(uid)
  return {
    next: v.next.map((a) => ({ ...nextAction(a), domain: a.domain, task: a.task ?? undefined })),
    waiting: v.waiting.map(waitingAction),
    upcoming: v.upcoming.slice(0, 30),
    problems: v.problems,
  }
}
