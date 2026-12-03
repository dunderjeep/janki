'use client'
/**
 * One thing on a list: its picture (fetched from its link, uploaded, pasted,
 * or from a picture's address), name, link, price, who it is for, where it
 * sits, and how far along it is. Each field saves when you leave it.
 */
import { useEffect, useRef, useState } from 'react'
import { api, btn, field, fieldBase, Modal, msg, Picture, statusLabel, type CollectionView, type HostContact, type ItemView, type ListSummary, type Status } from './bits'

export default function ItemPanel({ item: initial, collections, lists, contacts, forOthers, onChanged, onRemoved, onMoved, onClose }: {
  item: ItemView
  collections: CollectionView[]
  lists: ListSummary[]
  contacts: HostContact[]
  forOthers: boolean
  onChanged: (i: ItemView) => void
  onRemoved: (id: string) => void
  onMoved: (i: ItemView) => void
  onClose: () => void
}) {
  const [item, setItem] = useState(initial)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [picUrl, setPicUrl] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const save = async (patch: Partial<Record<keyof ItemView, unknown>>) => {
    setErr('')
    try {
      const v = await api<ItemView>(`items/${item.id}`, 'PATCH', patch)
      setItem(v)
      onChanged(v)
    } catch (e) {
      setErr(msg(e))
    }
  }

  const picture = async (body: FormData | Record<string, unknown>, what: string) => {
    setBusy(what)
    setErr('')
    try {
      const v = await api<ItemView>(`items/${item.id}/image`, 'PUT', body)
      setItem(v)
      onChanged(v)
      setPicUrl(null)
    } catch (e) {
      setErr(msg(e))
    } finally {
      setBusy('')
    }
  }
  const upload = (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return picture(fd, 'upload')
  }

  // A picture pasted anywhere in the panel becomes its picture.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      if (file) { e.preventDefault(); upload(file) }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id])

  const text = (k: 'title' | 'url' | 'site' | 'notes' | 'description', v: string) => { if (v !== (item[k] ?? '')) save({ [k]: v }) }

  return (
    <Modal title={item.title} onClose={onClose} wide>
      <div className="grid gap-5 sm:grid-cols-[minmax(0,15rem)_1fr]">
        <div>
          <Picture item={item} className={busy ? 'opacity-50' : ''} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button className={btn} disabled={!!busy} onClick={() => fileRef.current?.click()}>{busy === 'upload' ? 'Uploading…' : 'Upload'}</button>
            {item.url && <button className={btn} disabled={!!busy} onClick={() => picture({ fromLink: true }, 'link')}>{busy === 'link' ? 'Fetching…' : 'From its link'}</button>}
            <button className={btn} disabled={!!busy} onClick={() => setPicUrl(picUrl === null ? '' : null)}>Picture address</button>
            {item.image && <button className={btn} disabled={!!busy} onClick={() => picture({ none: true }, 'none')}>Remove</button>}
          </div>
          {picUrl !== null && (
            <form className="mt-2 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (picUrl.trim()) picture({ url: picUrl.trim() }, 'url') }}>
              <input autoFocus className={field} placeholder="https://… a picture or a page" value={picUrl} onChange={(e) => setPicUrl(e.target.value)} />
              <button className={btn} disabled={!!busy}>{busy === 'url' ? '…' : 'Use'}</button>
            </form>
          )}
          <p className="mt-1.5 text-[11px] text-gray-400">Or paste a picture here.</p>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = '' }} />
        </div>

        <div className="space-y-3">
          <label className="block">
            <span className="text-xs text-gray-500">Name</span>
            <input className={field} defaultValue={item.title} onBlur={(e) => text('title', e.target.value)} />
          </label>
          <label className="block">
            <span className="flex items-baseline justify-between text-xs text-gray-500">
              Link {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-rose-700 hover:underline">Open {item.site || 'it'} ↗</a>}
            </span>
            <input className={field} defaultValue={item.url ?? ''} placeholder="https://" onBlur={(e) => text('url', e.target.value)} />
          </label>
          <div className="grid grid-cols-[1fr_5rem_4.5rem] gap-2">
            <label className="block">
              <span className="text-xs text-gray-500">Price</span>
              <input className={field} inputMode="decimal" defaultValue={item.price ?? ''}
                onBlur={(e) => { const v = e.target.value.trim(); if (v !== String(item.price ?? '')) save({ price: v === '' ? null : v }) }} />
            </label>
            <label className="block">
              <span className="text-xs text-gray-500">Currency</span>
              <input className={`${field} uppercase`} maxLength={3} placeholder="NOK" defaultValue={item.currency}
                onBlur={(e) => { if (e.target.value.toUpperCase() !== item.currency) save({ currency: e.target.value }) }} />
            </label>
            <label className="block">
              <span className="text-xs text-gray-500">How many</span>
              <input className={field} type="number" min={1} max={999} defaultValue={item.quantity}
                onBlur={(e) => { const n = Number(e.target.value); if (n !== item.quantity) save({ quantity: n }) }} />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span role="group" aria-label="How far along" className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
              {(['want', 'bought', 'got'] as Status[]).map((s) => (
                <button key={s} onClick={() => save({ status: s })} aria-pressed={item.status === s}
                  className={`rounded-md px-2.5 py-1 text-xs ${item.status === s ? 'bg-gray-800 text-white' : 'text-gray-600 hover:text-gray-900'}`}>
                  {statusLabel(s, forOthers)}
                </button>
              ))}
            </span>
            <button onClick={() => save({ priority: item.priority ? 0 : 1 })} aria-pressed={!!item.priority}
              className={`rounded-lg border px-2.5 py-1 text-xs ${item.priority ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-gray-200 text-gray-600 hover:text-gray-900'}`}>
              {item.priority ? '♥ Really want' : '♡ Really want'}
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs text-gray-500">Collection</span>
              <select className={field} value={item.collectionId ?? ''} onChange={(e) => save({ collectionId: e.target.value || null })}>
                <option value="">Unsorted</option>
                {collections.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </label>
            {contacts.length > 0 && (
              <label className="block">
                <span className="text-xs text-gray-500">For</span>
                <select className={field} value={item.contactId ?? ''} onChange={(e) => save({ contactId: e.target.value || null })}>
                  <option value="">Whoever the list is for</option>
                  {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            )}
          </div>

          <label className="block">
            <span className="text-xs text-gray-500">Notes: size, colour, which one</span>
            <textarea className={field} rows={3} defaultValue={item.notes} onBlur={(e) => text('notes', e.target.value)} />
          </label>
          {item.description && <p className="line-clamp-4 text-xs text-gray-500" title={item.description}>{item.description}</p>}

          {err && <p className="text-sm text-red-700">{err}</p>}

          <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
            {lists.length > 1 && (
              <select className={`${fieldBase} w-auto text-xs`} value="" aria-label="Move to another list"
                onChange={async (e) => {
                  if (!e.target.value) return
                  try {
                    onMoved(await api<ItemView>(`items/${item.id}/move`, 'POST', { listId: e.target.value }))
                  } catch (x) { setErr(msg(x)) }
                }}>
                <option value="">Move to another list…</option>
                {lists.filter((l) => l.id !== item.listId).map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
              </select>
            )}
            <span className="text-[11px] text-gray-400">Added {new Date(item.addedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            <button className="ml-auto text-xs text-gray-400 hover:text-red-700"
              onClick={async () => {
                if (!window.confirm(`Remove “${item.title}”?`)) return
                try { await api(`items/${item.id}`, 'DELETE'); onRemoved(item.id) } catch (e) { setErr(msg(e)) }
              }}>Remove from the list</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
