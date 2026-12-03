/**
 * Inputs for THINKi's hopper from other apps: the newest pins on your
 * Porcupin board and what is waiting on your Reading list. These are keyed by
 * account, where thoughts are keyed by notes identity, so the route gives both.
 * One taken already (a thought links back to it) is not offered again.
 */
import '@/lib/readingHost'
import { listDocuments } from 'reading/server'
import { listPins } from '@/lib/porcupin/store'
import { imageSrc } from '@/lib/porcupin/types'
import type { Input, Thought } from './store'

const EACH = 8

export async function otherInputs(uid: string, thoughts: Thought[]): Promise<Input[]> {
  const taken = new Set(thoughts.map((t) => t.ref).filter(Boolean))
  const [pins, docs] = await Promise.all([listPins(uid).catch(() => []), listDocuments(uid, { shelf: 'unread' }).catch(() => [])])
  const fromPins: Input[] = pins
    .filter((p) => !taken.has(`/porcupin?pin=${p.id}`))
    .slice(0, EACH)
    .map((p) => ({
      id: p.id, title: p.title || p.description?.slice(0, 120) || p.filename, created: p.createdAt.slice(0, 10), source: 'porcupin',
      // NSFW pins come without their picture here.
      ...(p.nsfw ? {} : { thumb: imageSrc(p.id, 'thumb') }),
    }))
  const fromReading: Input[] = docs
    .filter((d) => !taken.has(`/reading?d=${d.id}`))
    .slice(0, EACH)
    .map((d) => ({ id: d.id, title: d.title, created: d.addedAt.slice(0, 10), source: 'reading' }))
  return [...fromPins, ...fromReading]
}
