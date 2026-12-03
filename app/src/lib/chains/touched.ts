/**
 * Stamps a project with when it was last changed: a TOUCHED property on the
 * top-level heading, set whenever anything in its subtree changes (a step
 * added, ticked, renamed, moved in or out, a document filed). It is done as
 * tasks.org or dough.org is saved, so every writer counts, not only Next and
 * Dough. Org itself keeps no such time per heading.
 *
 * Loose top-level TODOs in Life are tasks, not projects, and get no stamp.
 */
import { getProperty, nowStamp, onNoteWrite, setProperty, timestampText, type Heading, type NoteRecord } from 'notes/server'
import { CONTACTS_NOTE } from '../contacts'
import { DOMAINS } from './domains'

export const TOUCHED = 'TOUCHED'

/** Projects in Next's files, and people in contacts.org (for who is most active). */
const FILES = new Set([...DOMAINS.map((d) => d.file), CONTACTS_NOTE])

type Subtree = { front: Heading; text: string; place: number }

/** Its properties without the ones that are bookkeeping, not content. */
const content = (h: Heading, drop: string[]) =>
  ({ ...h, properties: (h.properties ?? []).filter((p) => !drop.includes(p.key.toUpperCase())) })

/**
 * Each top-level heading's subtree, keyed by its CHAIN_ID (or its place, if it
 * has none yet). Its text leaves out the project's own stamp, so stamping is
 * not a change, and every CHAIN_ID, so handing out ids is not one either.
 */
function subtrees(headings: Heading[]): Map<string, Subtree> {
  const out = new Map<string, Subtree>()
  const top = Math.min(...headings.map((h) => h.level))
  let i = 0
  while (i < headings.length) {
    const front = headings[i]
    let end = i + 1
    while (end < headings.length && headings[end].level > top) end++
    const text = JSON.stringify([content(front, [TOUCHED, 'CHAIN_ID']), ...headings.slice(i + 1, end).map((h) => content(h, ['CHAIN_ID']))])
    out.set(getProperty(front, 'CHAIN_ID') ?? `#${out.size}`, { front, text, place: out.size })
    i = end
  }
  return out
}

export function stampTouched(before: NoteRecord | null, after: NoteRecord, now = new Date()): void {
  if (!after.headings?.length) return
  const was = subtrees(before?.headings ?? [])
  const wasByPlace = [...was.values()]
  const stamp = timestampText(nowStamp(now))
  for (const [key, { front, text, place }] of subtrees(after.headings)) {
    if (front.todo) continue
    // A front that had no CHAIN_ID before is matched by where it stands.
    const prev = wasByPlace[place]
    const old = was.get(key) ?? (prev && !getProperty(prev.front, 'CHAIN_ID') ? prev : undefined)
    if (!old || old.text !== text) {
      // A brand-new file gets no stamps: nothing was touched, it was made.
      if (before) setProperty(front, TOUCHED, stamp)
    } else if (!getProperty(front, TOUCHED)) {
      // A whole-file save (the org editor) that did not know about the stamp keeps it.
      const kept = getProperty(old.front, TOUCHED)
      if (kept) setProperty(front, TOUCHED, kept)
    }
  }
}

/** Called once at server start. */
export function registerTouched(): void {
  onNoteWrite('chains:touched', { wants: (path) => FILES.has(path), beforeWrite: stampTouched })
}
