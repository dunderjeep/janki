import { domainFor } from '@/lib/chains/domains'
import { domainView, type DomainView } from '@/lib/chains/store'
import { today } from '@/lib/chains/route'
import { doughSignals } from './signals'
import { listLinks, type MoneyLink } from './links'
import type { DoughSignals } from './money'
import { needsMoves, type NeedsMove } from './rhythm'

export type DoughView = DomainView & {
  signals: DoughSignals
  links: MoneyLink[]
  /** The fronts behind the home badge: teed up for today or earlier, or stalled. */
  needs: NeedsMove[]
  today: string
}

export async function doughView(uid: string): Promise<DoughView> {
  const view = await domainView(uid, domainFor('money')!)
  const day = today()
  const [signals, links] = await Promise.all([doughSignals(uid, view.fronts, day), listLinks(uid)])
  const needs = needsMoves(view.fronts, (id) => signals.fronts[id]?.lastMoved ?? null, day)
  return { ...view, signals, links, needs, today: day }
}
