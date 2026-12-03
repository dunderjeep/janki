'use client'

/**
 * Publish as writing (lib/sites/WRITING-AND-PINS.md): freezes the item's
 * saved text and its attached images as a post on a site, at /writing/<slug>.
 * The editor saves first, so words typed just before publishing are in it.
 * The slug can be changed before the first publish only; after that the
 * post keeps its address, whatever the item is renamed to.
 */
import { useCallback, useEffect, useState } from 'react'
import type { ItemView } from '@/lib/scatterbrain/types'
import { SLUG_RE, MAX_SLUG } from '@/lib/sites/slug'
import type { ItemWriting, WritingPub } from '@/lib/sites/writing'
import { api, jsonBody } from '../porcupin/intake'

const SITE_KEY = /^[a-z0-9-]{1,32}$/

export default function PublishWriting({ item, flush }: { item: ItemView; flush: () => Promise<boolean> }) {
  const [info, setInfo] = useState<ItemWriting | null>(null)
  const [open, setOpen] = useState(false)
  const [site, setSite] = useState('')
  const [summary, setSummary] = useState('')
  const [slug, setSlug] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const r = await api<ItemWriting>(`/api/scatterbrain/items/${item.id}/writing`).catch(() => null)
    setInfo(r)
    return r
  }, [item.id])
  useEffect(() => {
    void load()
  }, [load])

  const key = site.trim()
  const kept = info?.posts.find((p) => p.site === key)

  const show = async () => {
    setOpen(true)
    setError('')
    const r = (await load()) ?? info
    const first = r?.posts.find((p) => p.live) ?? r?.posts[0]
    const s = site || first?.site || 'cc'
    setSite(s)
    const there = r?.posts.find((p) => p.site === s)
    setSummary(there?.summary ?? '')
    setSlug(r?.suggested ?? '')
  }

  // A site the post already has keeps its summary in the form.
  useEffect(() => {
    if (kept) setSummary(kept.summary)
  }, [kept])

  const slugOk = !!kept || (slug.length <= MAX_SLUG && SLUG_RE.test(slug))
  const publish = async () => {
    if (!SITE_KEY.test(key) || !slugOk || busy) return
    setBusy(true)
    setError('')
    try {
      if (!(await flush())) throw new Error('The text is not saved yet; once it says Saved, publish again')
      // The suggestion is only a suggestion: left as it is, the server makes it unique on the site.
      const own = !kept && slug !== info?.suggested
      await api<WritingPub>(`/api/sites/${key}/writing`, jsonBody('POST', { item: item.id, summary, ...(own ? { slug } : {}) }))
      await load()
      setOpen(false)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const unpublish = async (p: WritingPub) => {
    setError('')
    try {
      await api(`/api/sites/${p.site}/writing`, jsonBody('DELETE', { slug: p.slug }))
      await load()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const live = info?.posts.filter((p) => p.live) ?? []
  const hint = !SITE_KEY.test(key)
    ? 'Lower-case letters, digits and dashes, like cc'
    : kept
      ? kept.live
        ? `This makes rev ${kept.rev + 1} of /writing/${kept.slug}`
        : `Back on ${key} as /writing/${kept.slug}, rev ${kept.rev + 1}`
      : `A new post on ${key}: rev 1`

  return (
    <div className="relative ml-3 flex shrink-0 items-center gap-2 text-xs">
      {live.map((p) => (
        <span key={p.site} className="flex items-center gap-1.5 text-gray-500" data-writing-pub={p.site}>
          <span title={`Frozen ${new Date(p.publishedAt).toLocaleString()}`}>
            Published to <b className="font-semibold text-gray-700">{p.site}</b> as <code className="text-gray-700">/writing/{p.slug}</code>, rev {p.rev}
          </span>
          <button className="text-gray-400 hover:text-gray-700 hover:underline" title={`Take it off ${p.site} when the site is next built`} onClick={() => void unpublish(p)}>
            Unpublish
          </button>
        </span>
      ))}
      <button className="text-purple-700 hover:underline" aria-expanded={open} onClick={() => (open ? setOpen(false) : void show())}>
        Publish as writing
      </button>
      {!open && error && <span role="alert" className="text-red-700">{error}</span>}
      {open && (
        <form
          aria-label="Publish as writing"
          className="absolute right-0 top-full z-20 mt-2 w-96 space-y-1.5 rounded-lg border border-gray-200 bg-white p-3 shadow-lg"
          onSubmit={(e) => {
            e.preventDefault()
            void publish()
          }}
        >
          <label className="block text-[11px] font-medium uppercase tracking-wide text-gray-500" htmlFor="writing-site">Site</label>
          <input
            id="writing-site" list="writing-sites" spellCheck={false} autoComplete="off" maxLength={32} autoFocus
            className="w-full rounded-lg border border-gray-200 px-2.5 py-1 font-mono text-sm" placeholder="cc"
            value={site} onChange={(e) => setSite(e.target.value.toLowerCase())}
          />
          <datalist id="writing-sites">{info?.sites.map((s) => <option key={s} value={s} />)}</datalist>

          <label className="block pt-1 text-[11px] font-medium uppercase tracking-wide text-gray-500" htmlFor="writing-summary">Summary</label>
          <input
            id="writing-summary" maxLength={300} className="w-full rounded-lg border border-gray-200 px-2.5 py-1 text-sm"
            placeholder="One sentence, optional" value={summary} onChange={(e) => setSummary(e.target.value)}
          />

          <label className="block pt-1 text-[11px] font-medium uppercase tracking-wide text-gray-500" htmlFor="writing-slug">Address</label>
          {kept ? (
            <p id="writing-slug" className="font-mono text-sm text-gray-700" title="Kept for every rev, so links to it keep working">
              /writing/{kept.slug} <span className="font-sans text-xs text-gray-400">(kept)</span>
            </p>
          ) : (
            <div className="flex items-center gap-1 font-mono text-sm">
              <span className="text-gray-500">/writing/</span>
              <input
                id="writing-slug" spellCheck={false} autoComplete="off" maxLength={MAX_SLUG}
                className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2 py-1"
                value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())}
              />
            </div>
          )}
          {!kept && !slugOk && <p className="text-red-700">Lower-case letters, digits and single dashes</p>}

          <p className={SITE_KEY.test(key) || !key ? 'text-gray-500' : 'text-red-700'}>{key ? hint : 'Which site, like cc or cc-no'}</p>
          <p className="text-gray-400">
            Freezes the saved text and this item&apos;s images (no photo metadata). A suggested address already taken on the site gets a number; the address can&apos;t change after the first publish.
          </p>
          {error && <p role="alert" className="text-red-700">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="rounded-lg px-2.5 py-1 text-gray-500 hover:text-gray-800" onClick={() => setOpen(false)}>Cancel</button>
            <button disabled={busy || !SITE_KEY.test(key) || !slugOk} className="rounded-lg border border-purple-300 px-3 py-1 font-medium text-purple-800 hover:bg-purple-50 disabled:opacity-50">
              {busy ? 'Publishing…' : kept ? 'Publish again' : 'Publish'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
