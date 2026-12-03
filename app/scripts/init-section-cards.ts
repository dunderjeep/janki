/**
 * Gives What I do and Freelance their own cards in the sites owner's layout
 * draft, started from what the published copy shows now (as the editor's
 * "Your own cards" does). Only a section that has no cards of its own yet is
 * touched; nothing is published. Run where the database is (on Railway):
 *
 *   railway ssh --service janki -- sh -c 'cd /repo/app && npx tsx scripts/init-section-cards.ts'
 *
 * The editor, if open, then says the draft changed elsewhere: reload it.
 */
import { copySectionCards, layoutState, saveLayout } from '../src/lib/sites/layout'
import { sitesOwner } from '../src/lib/sites/copy'
import { allBlocks, type Block, type CardBlock } from '../src/lib/sites/web/blocks'

async function main() {
  const owner = sitesOwner()
  if (!owner) throw new Error('No sites owner configured')
  const site = 'cc'
  const state = await layoutState(owner, site)
  const seeds = await copySectionCards(site)
  const taken = new Set(allBlocks(state.blocks).map((b) => b.id))
  const unique = (c: CardBlock): CardBlock => {
    let id = c.id
    for (let i = 2; taken.has(id); i++) id = `${c.id}-${i}`
    taken.add(id)
    return { ...c, id }
  }
  const done: string[] = []
  const withCards = (b: Block): Block => {
    if (b.type === 'columns') return { ...b, columns: b.columns.map((c) => ({ ...c, items: c.items.map((x) => withCards(x) as typeof x) })) }
    if (b.type !== 'section' || (b.section !== 'what-i-do' && b.section !== 'freelance') || b.cards) return b
    done.push(`${b.section}: ${seeds[b.section].map((c) => c.title).join(', ')}`)
    return { ...b, cards: seeds[b.section].map(unique) }
  }
  const blocks = state.blocks.map(withCards)
  if (!done.length) {
    console.log('Nothing to do: both already have cards of their own, or are not on the page.')
    return
  }
  const r = await saveLayout(owner, site, { blocks, version: state.version })
  if ('conflict' in r) throw new Error(r.message)
  console.log(`Draft saved as version ${r.version}:\n  ${done.join('\n  ')}`)
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  },
)
