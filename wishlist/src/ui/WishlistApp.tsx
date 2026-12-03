'use client'
/**
 * Wishlist: things you want, or want to give someone.
 *
 *   Lists down the side: yours, and those for people in your contacts.
 *   A list in collections (Kitchen, Books, Sam), each a grid of pictures.
 *
 * Paste a link in the box (or anywhere on the page, or drag one onto a
 * collection) and its page gives the name, price and picture. Drag a thing
 * onto another to put it before it, or onto a collection to file it there.
 *
 * Keys: / or n the add box, Esc close.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import ItemPanel from './ItemPanel'
import {
  api, btn, field, fieldBase, looksLikeUrl, money, msg, Picture, primary, statusLabel, totals, whenText,
  type CollectionView, type HostContact, type ItemView, type ListSummary, type ListView,
} from './bits'

export type WishlistAppProps = {
  lists: ListSummary[]
  list: ListView | null
  contacts: HostContact[]
  /** Where each contact's page is, by id. */
  contactHrefs: Record<string, string>
}

type Show = 'open' | 'got' | 'all'
const ITEM = 'application/x-wishlist-item'

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)
}
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/** A list's summary from the whole of it. */
const summaryOf = (l: ListView): ListSummary => {
  const { collections: _c, items: _i, ...s } = l
  return s
}

function Card({ item, forOthers, who, onOpen, onDragStart, onDropBefore, onStatus }: {
  item: ItemView; forOthers: boolean; who: string | null
  onOpen: () => void; onDragStart: (e: DragEvent) => void; onDropBefore: (e: DragEvent) => void; onStatus: () => void
}) {
  const [over, setOver] = useState(false)
  const done = item.status === 'got'
  return (
    <li draggable onDragStart={onDragStart}
      onDragOver={(e) => { if (e.dataTransfer.types.includes(ITEM)) { e.preventDefault(); e.stopPropagation(); setOver(true) } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); onDropBefore(e) }}
      className={`group relative ${over ? 'before:absolute before:-left-2 before:top-0 before:h-full before:w-0.5 before:rounded before:bg-rose-500' : ''}`}>
      <button onClick={onOpen} className={`block w-full text-left ${done ? 'opacity-55' : ''}`}>
        <span className="relative block">
          <Picture item={item} className="transition group-hover:-translate-y-0.5 group-hover:shadow-md" />
          {item.priority > 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-white/90 px-1.5 text-xs text-rose-600 shadow-sm" title="Really want">♥</span>}
          {item.status !== 'want' && (
            <span className={`absolute bottom-1.5 left-1.5 rounded-full px-1.5 py-px text-[10px] font-medium shadow-sm ${done ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-900'}`}>
              {statusLabel(item.status, forOthers)}
            </span>
          )}
        </span>
        <span className={`mt-1.5 line-clamp-2 block text-[13px] font-medium leading-tight text-gray-900 ${done ? 'line-through decoration-gray-400' : ''}`}>{item.title}</span>
        <span className="flex items-baseline gap-1.5 text-[11px] text-gray-500">
          {item.price != null && <span className="font-medium text-gray-700">{money(item.price, item.currency)}{item.quantity > 1 ? ` × ${item.quantity}` : ''}</span>}
          {item.site && <span className="truncate">{item.site}</span>}
        </span>
        {who && <span className="block truncate text-[11px] text-rose-700">for {who}</span>}
      </button>
      <button onClick={onStatus} title={item.status === 'got' ? 'Back to wanted' : statusLabel('got', forOthers)}
        className="absolute right-1.5 top-1.5 hidden h-6 w-6 rounded-full bg-white/90 text-xs text-gray-600 shadow-sm ring-1 ring-black/10 hover:text-emerald-700 group-hover:block">
        {item.status === 'got' ? '↺' : '✓'}
      </button>
    </li>
  )
}

const grid = 'grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'

export default function WishlistApp({ lists: initialLists, list: initialList, contacts, contactHrefs }: WishlistAppProps) {
  const [lists, setLists] = useState(initialLists)
  const [list, setList] = useState(initialList)
  const [show, setShow] = useState<Show>('open')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState('')
  const [target, setTarget] = useState<string>('')
  const [pending, setPending] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [newList, setNewList] = useState(initialLists.length === 0)
  const [newCollection, setNewCollection] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const addRef = useRef<HTMLInputElement>(null)

  const people = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts])
  const forOthers = !!list && list.contactIds.length > 0
  const flash = (s: string) => { setNote(s); window.setTimeout(() => setNote((n) => (n === s ? '' : n)), 6000) }

  const setWhole = useCallback((l: ListView) => {
    setList(l)
    setLists((ls) => (ls.some((x) => x.id === l.id) ? ls.map((x) => (x.id === l.id ? summaryOf(l) : x)) : [...ls, summaryOf(l)]))
  }, [])

  const select = async (id: string) => {
    setOpen(null); setQ(''); setTarget('')
    try {
      setWhole(await api<ListView>(`lists/${id}`))
      window.history.replaceState(null, '', `?list=${id}`)
    } catch (e) { flash(msg(e)) }
  }

  /** The list again from the server: its counts and cover follow its items. */
  const refresh = useCallback(async () => {
    if (!list) return
    try { setWhole(await api<ListView>(`lists/${list.id}`)) } catch { /* the local copy stands */ }
  }, [list, setWhole])

  const patchItem = (v: ItemView) => setList((l) => (l ? { ...l, items: l.items.map((i) => (i.id === v.id ? v : i)) } : l))

  const add = useCallback(async (raw: string, collectionId: string | null) => {
    if (!list || !raw.trim()) return
    const isLink = looksLikeUrl(raw)
    const key = `${Date.now()}${Math.random()}`
    setPending((p) => [...p, key])
    try {
      const r = await api<{ item: ItemView; imageError?: string }>(`lists/${list.id}/items`, 'POST', isLink ? { url: raw.trim(), collectionId } : { title: raw.trim(), collectionId })
      setList((l) => (l && l.id === r.item.listId ? { ...l, items: [...l.items, r.item] } : l))
      if (isLink && r.imageError) flash(`Added “${r.item.title}”, without a picture: ${r.imageError}. Open it to add one.`)
      else if (isLink && !r.item.image) flash(`Added “${r.item.title}”. Its page names no picture: open it to add one.`)
      refresh()
    } catch (e) {
      flash(msg(e))
    } finally {
      setPending((p) => p.filter((k) => k !== key))
    }
  }, [list, refresh])

  // Keys, and a link pasted anywhere outside a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || open) return
      if (e.key === '/' || e.key === 'n') { e.preventDefault(); addRef.current?.focus() }
    }
    const onPaste = (e: ClipboardEvent) => {
      if (typing(e.target) || open || !list) return
      const t = e.clipboardData?.getData('text/plain') ?? ''
      if (looksLikeUrl(t)) { e.preventDefault(); add(t, target || null) }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('paste', onPaste) }
  }, [open, list, add, target])

  const visible = useMemo(() => {
    if (!list) return []
    const needle = fold(q.trim())
    return list.items.filter((i) =>
      (needle ? fold(`${i.title} ${i.site} ${i.notes} ${people.get(i.contactId ?? '')?.name ?? ''}`).includes(needle) : true)
      && (show === 'all' || needle ? true : show === 'got' ? i.status === 'got' : i.status !== 'got'))
  }, [list, q, show, people])

  const sections = useMemo(() => {
    if (!list) return []
    const by = (cid: string | null) => visible.filter((i) => i.collectionId === cid).sort((a, b) => a.sort - b.sort)
    const loose = by(null)
    const out: { c: CollectionView | null; items: ItemView[] }[] = []
    if (loose.length || list.collections.length === 0 || (pending.length > 0 && !target)) out.push({ c: null, items: loose })
    for (const c of list.collections) out.push({ c, items: by(c.id) })
    return out
  }, [list, visible, pending.length, target])

  // ── Drag and drop ─────────────────────────────────────────────────────────
  const dragStart = (i: ItemView) => (e: DragEvent) => {
    e.dataTransfer.setData(ITEM, i.id)
    e.dataTransfer.setData('text/uri-list', i.url ?? '')
    e.dataTransfer.effectAllowed = 'move'
  }
  const place = async (id: string, collectionId: string | null, sort: number) => {
    if (!list) return
    const before = list
    setList({ ...list, items: list.items.map((i) => (i.id === id ? { ...i, collectionId, sort } : i)) })
    try { patchItem(await api<ItemView>(`items/${id}`, 'PATCH', { collectionId, sort })) } catch (e) { setList(before); flash(msg(e)) }
  }
  /** Dropped on a collection: an item of ours goes to its end; a link from elsewhere is added there. */
  const dropOn = (c: CollectionView | null) => (e: DragEvent) => {
    e.preventDefault()
    if (!list) return
    const id = e.dataTransfer.getData(ITEM)
    if (id) {
      const cid = c?.id ?? null
      const last = Math.max(0, ...list.items.filter((i) => i.collectionId === cid && i.id !== id).map((i) => i.sort))
      return place(id, cid, last + 1)
    }
    const link = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')).split('\n').find((l) => l && !l.startsWith('#'))
    if (link && looksLikeUrl(link)) add(link, c?.id ?? null)
  }
  /** Dropped on another item: put before it, in its collection. */
  const dropBefore = (target: ItemView) => (e: DragEvent) => {
    const id = e.dataTransfer.getData(ITEM)
    if (!id || !list) return
    e.preventDefault(); e.stopPropagation()
    if (id === target.id) return
    const row = list.items.filter((i) => i.collectionId === target.collectionId && i.id !== id).sort((a, b) => a.sort - b.sort)
    const at = row.findIndex((i) => i.id === target.id)
    const prev = at > 0 ? row[at - 1].sort : target.sort - 2
    place(id, target.collectionId, (prev + target.sort) / 2)
  }
  const acceptDrop = (e: DragEvent) => {
    if (e.dataTransfer.types.includes(ITEM) || e.dataTransfer.types.includes('text/uri-list')) e.preventDefault()
  }

  // ── Lists and collections ─────────────────────────────────────────────────
  const saveList = async (patch: Record<string, unknown>) => {
    if (!list) return
    try { setWhole(await api<ListView>(`lists/${list.id}`, 'PATCH', patch)) } catch (e) { flash(msg(e)) }
  }
  const moveCollection = async (c: CollectionView, dir: -1 | 1) => {
    if (!list) return
    const cs = list.collections
    const at = cs.findIndex((x) => x.id === c.id)
    const other = cs[at + dir]
    if (!other) return
    try {
      await Promise.all([api(`collections/${c.id}`, 'PATCH', { sort: other.sort }), api(`collections/${other.id}`, 'PATCH', { sort: c.sort })])
      await refresh()
    } catch (e) { flash(msg(e)) }
  }

  const mine = lists.filter((l) => !l.archived && l.contactIds.length === 0)
  const theirs = lists.filter((l) => !l.archived && l.contactIds.length > 0)
  const archived = lists.filter((l) => l.archived)
  const names = (ids: string[]) => ids.map((id) => people.get(id)?.name ?? 'someone').join(', ')

  const ListLink = ({ l }: { l: ListSummary }) => (
    <li>
      <button onClick={() => select(l.id)} aria-current={list?.id === l.id}
        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left ${list?.id === l.id ? 'bg-rose-50 text-rose-900' : 'text-gray-700 hover:bg-gray-50'}`}>
        {l.cover
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={`/api/wishlist/items/${l.cover.itemId}/image?v=${l.cover.v}`} alt="" className="h-8 w-8 shrink-0 rounded bg-white object-contain ring-1 ring-black/10" />
          : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-gray-100 text-sm">{l.contactIds.length ? '🎁' : '✨'}</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{l.title}</span>
          <span className="block truncate text-[11px] text-gray-500">
            {l.contactIds.length ? `for ${names(l.contactIds)} · ` : ''}{l.wanted} wanted{l.occasionOn ? ` · ${whenText(l.occasionOn)}` : ''}
          </span>
        </span>
      </button>
    </li>
  )

  const occasion = list?.contactIds.map((id) => people.get(id)).find((c) => c?.next)
  const opened = list?.items.find((i) => i.id === open) ?? null
  const sum = list ? totals(list.items) : ''
  const counts = list ? { open: list.items.filter((i) => i.status !== 'got').length, got: list.items.filter((i) => i.status === 'got').length, all: list.items.length } : { open: 0, got: 0, all: 0 }

  return (
    <div className="mx-auto max-w-7xl px-4 py-5">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Wishlist</h1>
        {note && <span className="text-xs text-emerald-700">{note}</span>}
      </header>

      <div className="grid gap-6 md:grid-cols-[15rem_1fr]">
        <aside className="space-y-4">
          {mine.length > 0 && <div><h2 className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Yours</h2><ul>{mine.map((l) => <ListLink key={l.id} l={l} />)}</ul></div>}
          {theirs.length > 0 && <div><h2 className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">For people</h2><ul>{theirs.map((l) => <ListLink key={l.id} l={l} />)}</ul></div>}
          {newList ? (
            <NewList contacts={contacts} onCancel={lists.length ? () => setNewList(false) : undefined}
              onMade={(l) => { setNewList(false); setWhole(l); window.history.replaceState(null, '', `?list=${l.id}`); setTimeout(() => addRef.current?.focus(), 50) }} />
          ) : (
            <button className={`${btn} w-full`} onClick={() => setNewList(true)}>+ New list</button>
          )}
          {archived.length > 0 && (
            <div>
              <button className="px-2 text-[11px] text-gray-500 hover:text-gray-800" onClick={() => setShowArchived(!showArchived)}>{showArchived ? '▾' : '▸'} Archived {archived.length}</button>
              {showArchived && <ul className="mt-1 opacity-70">{archived.map((l) => <ListLink key={l.id} l={l} />)}</ul>}
            </div>
          )}
        </aside>

        <main className="min-w-0">
          {!list ? (
            <div className="rounded-xl border border-dashed border-gray-300 p-10 text-center text-sm text-gray-500">
              Start a list: yours, or one for someone in your contacts. Then paste links into it.
            </div>
          ) : (
            <>
              <div className="mb-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input key={`t${list.id}`} defaultValue={list.title} aria-label="List name"
                    className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 text-xl font-semibold text-gray-900 hover:border-gray-200 focus:border-rose-600 focus:outline-none"
                    onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== list.title) saveList({ title: e.target.value }) }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
                  {sum && <span className="text-sm text-gray-600" title="What is still wanted, added up">{sum}</span>}
                  <button className={btn} onClick={() => saveList({ archived: !list.archived })}>{list.archived ? 'Unarchive' : 'Archive'}</button>
                  <button className="text-xs text-gray-400 hover:text-red-700" onClick={async () => {
                    if (!window.confirm(`Delete “${list.title}” and the ${list.items.length} things on it?`)) return
                    try {
                      await api(`lists/${list.id}`, 'DELETE')
                      const rest = lists.filter((l) => l.id !== list.id)
                      setLists(rest); setList(null)
                      window.history.replaceState(null, '', '?')
                      const next = rest.find((l) => !l.archived)
                      if (next) select(next.id)
                    } catch (e) { flash(msg(e)) }
                  }}>Delete list</button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                  {contacts.length > 0 && <>
                    <span className="text-gray-500">For</span>
                    {list.contactIds.length === 0 && <span className="rounded-full bg-gray-100 px-2 py-0.5">you</span>}
                    {list.contactIds.map((id) => (
                      <span key={id} className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-rose-900">
                        {contactHrefs[id] ? <a href={contactHrefs[id]} className="hover:underline">{people.get(id)?.name ?? 'someone'}</a> : people.get(id)?.name ?? 'someone'}
                        <button aria-label={`Not for ${people.get(id)?.name ?? 'them'}`} className="text-rose-400 hover:text-rose-900"
                          onClick={() => saveList({ contactIds: list.contactIds.filter((x) => x !== id) })}>×</button>
                      </span>
                    ))}
                    <select className="rounded-lg border border-gray-200 bg-white px-1.5 py-0.5 text-xs" value="" aria-label="Add someone it is for"
                      onChange={(e) => { if (e.target.value) saveList({ contactIds: [...list.contactIds, e.target.value] }) }}>
                      <option value="">+ someone</option>
                      {contacts.filter((c) => !list.contactIds.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}{c.relation ? ` (${c.relation})` : ''}</option>)}
                    </select>
                  </>}
                  <span className="ml-2 text-gray-500">By</span>
                  <input type="date" key={`d${list.id}`} defaultValue={list.occasionOn ?? ''} className="rounded-lg border border-gray-200 bg-white px-1.5 py-0.5 text-xs"
                    onChange={(e) => saveList({ occasionOn: e.target.value || null })} aria-label="By when" />
                  {list.occasionOn && <span>{whenText(list.occasionOn)}</span>}
                  {occasion?.next && !list.occasionOn && (
                    <button className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-900 hover:bg-amber-100" title="Set it as the date this list is for"
                      onClick={() => saveList({ occasionOn: occasion.next!.date })}>
                      🎂 {occasion.next.title} {whenText(occasion.next.date)}
                    </button>
                  )}
                </div>
                <textarea key={`n${list.id}`} defaultValue={list.notes} rows={list.notes ? 2 : 1} placeholder="Notes: sizes, what they already have…"
                  className={`${field} text-xs`} onBlur={(e) => { if (e.target.value !== list.notes) saveList({ notes: e.target.value }) }} />
              </div>

              <form className="mb-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const v = adding; setAdding(''); add(v, target || null) }}>
                <input ref={addRef} className={`${fieldBase} min-w-0 flex-1 py-1.5`} value={adding} onChange={(e) => setAdding(e.target.value)}
                  placeholder="Paste a link, or type what you want  /"
                  onKeyDown={(e) => { if (e.key === 'Escape') { setAdding(''); (e.target as HTMLInputElement).blur() } }} />
                {list.collections.length > 0 && (
                  <select className={`${fieldBase} w-auto`} value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Into which collection">
                    <option value="">Unsorted</option>
                    {list.collections.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                  </select>
                )}
                <button className={primary} disabled={!adding.trim()}>Add</button>
              </form>

              <div className="mb-5 flex flex-wrap items-center gap-3">
                <span role="group" aria-label="Show" className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
                  {(['open', 'got', 'all'] as Show[]).map((s) => (
                    <button key={s} onClick={() => setShow(s)} aria-pressed={show === s}
                      className={`rounded-md px-2.5 py-1 text-xs ${show === s ? 'bg-gray-800 text-white' : 'text-gray-600 hover:text-gray-900'}`}>
                      {s === 'open' ? 'Still to get' : s === 'got' ? (forOthers ? 'Given' : 'Got') : 'All'} {counts[s] || ''}
                    </button>
                  ))}
                </span>
                {list.items.length > 8 && <input className={`${fieldBase} w-full max-w-[14rem]`} placeholder="Search this list" value={q} onChange={(e) => setQ(e.target.value)} />}
                {newCollection === null ? (
                  <button className={btn} onClick={() => setNewCollection('')}>+ Collection</button>
                ) : (
                  <form className="flex gap-1" onSubmit={async (e) => {
                    e.preventDefault()
                    if (!newCollection.trim()) return
                    try {
                      const c = await api<CollectionView>(`lists/${list.id}/collections`, 'POST', { title: newCollection })
                      setList({ ...list, collections: [...list.collections, c] })
                      setNewCollection(null); setTarget(c.id)
                    } catch (x) { flash(msg(x)) }
                  }}>
                    <input autoFocus className={`${fieldBase} w-44`} placeholder={forOthers ? 'Sam, Books, Stocking…' : 'Kitchen, Books, Someday…'} value={newCollection}
                      onChange={(e) => setNewCollection(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNewCollection(null) }} />
                    <button className={btn}>Add</button>
                  </form>
                )}
              </div>

              <div className="space-y-7">
                {sections.map(({ c, items }) => {
                  const pendingHere = (target || null) === (c?.id ?? null) ? pending : []
                  return (
                  <section key={c?.id ?? 'loose'} onDragOver={acceptDrop} onDrop={dropOn(c)}>
                    {(c || list.collections.length > 0) && (
                      <Heading c={c} count={items.length} first={c?.id === list.collections[0]?.id} last={c?.id === list.collections[list.collections.length - 1]?.id}
                        onAddHere={() => { setTarget(c?.id ?? ''); addRef.current?.focus() }}
                        onRename={async (title) => { if (!c) return; try { await api(`collections/${c.id}`, 'PATCH', { title }); setList({ ...list, collections: list.collections.map((x) => (x.id === c.id ? { ...x, title } : x)) }) } catch (e) { flash(msg(e)) } }}
                        onMove={(d) => c && moveCollection(c, d)}
                        onRemove={async () => {
                          if (!c) return
                          const n = list.items.filter((i) => i.collectionId === c.id).length
                          if (!window.confirm(n ? `Remove the collection “${c.title}”? Its ${n} things go to Unsorted.` : `Remove the collection “${c.title}”?`)) return
                          try { await api(`collections/${c.id}`, 'DELETE'); if (target === c.id) setTarget(''); await refresh() } catch (e) { flash(msg(e)) }
                        }} />
                    )}
                    {items.length === 0 && pendingHere.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-gray-200 px-3 py-4 text-center text-xs text-gray-400">
                        {list.items.length === 0 && !c ? 'Nothing yet. Paste a link above, or anywhere on the page; a picture and price come with it if the shop allows.' : show !== 'all' && list.items.some((i) => i.collectionId === (c?.id ?? null)) ? 'Nothing here on this tab.' : 'Drag things here, or a link from another tab.'}
                      </p>
                    ) : (
                      <ul className={grid}>
                        {items.map((i) => (
                          <Card key={i.id} item={i} forOthers={forOthers}
                            who={i.contactId && !(list.contactIds.length === 1 && list.contactIds[0] === i.contactId) ? people.get(i.contactId)?.name ?? null : null}
                            onOpen={() => setOpen(i.id)} onDragStart={dragStart(i)} onDropBefore={dropBefore(i)}
                            onStatus={async () => { try { patchItem(await api<ItemView>(`items/${i.id}`, 'PATCH', { status: i.status === 'got' ? 'want' : 'got' })); refresh() } catch (e) { flash(msg(e)) } }} />
                        ))}
                        {pendingHere.map((k) => (
                          <li key={k} aria-busy className="animate-pulse">
                            <span className="flex aspect-square w-full items-center justify-center rounded-lg bg-gray-100 text-xs text-gray-400">Reading the link…</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                  )
                })}
              </div>
            </>
          )}
        </main>
      </div>

      {opened && list && (
        <ItemPanel key={opened.id} item={opened} collections={list.collections} lists={lists} contacts={contacts} forOthers={forOthers}
          onClose={() => { setOpen(null); refresh() }}
          onChanged={patchItem}
          onRemoved={(id) => { setOpen(null); setList({ ...list, items: list.items.filter((i) => i.id !== id) }); refresh() }}
          onMoved={(v) => {
            setOpen(null)
            setList({ ...list, items: list.items.filter((i) => i.id !== v.id) })
            flash(`Moved “${v.title}” to ${lists.find((l) => l.id === v.listId)?.title ?? 'the other list'}.`)
            api<{ lists: ListSummary[] }>('lists').then((r) => setLists(r.lists)).catch(() => undefined)
          }} />
      )}
    </div>
  )
}

function Heading({ c, count, first, last, onAddHere, onRename, onMove, onRemove }: {
  c: CollectionView | null; count: number; first: boolean; last: boolean
  onAddHere: () => void; onRename: (t: string) => void; onMove: (d: -1 | 1) => void; onRemove: () => void
}) {
  const [editing, setEditing] = useState(false)
  return (
    <div className="group/h mb-2 flex items-baseline gap-2 border-b border-gray-200 pb-1">
      {editing && c ? (
        <input autoFocus defaultValue={c.title} className="rounded border border-gray-200 px-1 text-base font-semibold text-gray-900 focus:border-rose-600 focus:outline-none"
          onBlur={(e) => { setEditing(false); if (e.target.value.trim() && e.target.value.trim() !== c.title) onRename(e.target.value.trim()) }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(false) }} />
      ) : (
        <h2 className="text-base font-semibold text-gray-900" onDoubleClick={() => c && setEditing(true)}>{c?.title ?? 'Unsorted'}</h2>
      )}
      <span className="text-xs text-gray-400">{count || ''}</span>
      <span className="ml-auto flex gap-2 text-xs text-gray-400 opacity-0 transition focus-within:opacity-100 group-hover/h:opacity-100">
        <button className="hover:text-rose-700" onClick={onAddHere}>+ add here</button>
        {c && <>
          <button className="hover:text-gray-800" onClick={() => setEditing(true)}>rename</button>
          <button className="hover:text-gray-800 disabled:opacity-30" disabled={first} onClick={() => onMove(-1)} aria-label="Move up">↑</button>
          <button className="hover:text-gray-800 disabled:opacity-30" disabled={last} onClick={() => onMove(1)} aria-label="Move down">↓</button>
          <button className="hover:text-red-700" onClick={onRemove} aria-label="Remove collection">×</button>
        </>}
      </span>
    </div>
  )
}

function NewList({ contacts, onMade, onCancel }: { contacts: HostContact[]; onMade: (l: ListView) => void; onCancel?: () => void }) {
  const [title, setTitle] = useState('')
  const [who, setWho] = useState('')
  const [err, setErr] = useState('')
  const person = contacts.find((c) => c.id === who)
  return (
    <form className="space-y-2 rounded-xl border border-gray-200 bg-white p-3" onSubmit={async (e) => {
      e.preventDefault()
      const t = title.trim() || (person ? `For ${person.name}` : '')
      if (!t) return setErr('Give it a name')
      try {
        onMade(await api<ListView>('lists', 'POST', { title: t, contactIds: who ? [who] : [], occasionOn: person?.next?.date ?? null }))
      } catch (x) { setErr(msg(x)) }
    }}>
      <input autoFocus className={field} placeholder={person ? `For ${person.name}` : 'Name: Mine, Christmas, House…'} value={title} onChange={(e) => setTitle(e.target.value)} />
      {contacts.length > 0 && (
        <select className={field} value={who} onChange={(e) => setWho(e.target.value)} aria-label="Who it is for">
          <option value="">For you</option>
          {contacts.map((c) => <option key={c.id} value={c.id}>For {c.name}{c.next ? ` · ${c.next.title} ${whenText(c.next.date)}` : ''}</option>)}
        </select>
      )}
      {err && <p className="text-xs text-red-700">{err}</p>}
      <div className="flex gap-2">
        <button className={primary}>Start the list</button>
        {onCancel && <button type="button" className={btn} onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  )
}
