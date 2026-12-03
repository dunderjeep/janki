'use client'

/**
 * The Daily's "On the go": the first ten next actions in your projects, in
 * the order you keep in Next, each tickable here and leading to its project.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api, chainOp } from '@/components/chains/NextList'
import { projectHref } from '@/components/chains/gtd'
import { foldMark, useFolded } from '@/components/useFolded'
import type { OverallView } from '@/lib/chains/store'
import type { NextAction } from '@/lib/chains/tree'

const HOW_MANY = 10

export default function DailyOnTheGo() {
  const [open, toggle] = useFolded('daily:onthego')
  const [items, setItems] = useState<NextAction[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const v = await api<OverallView>('/api/chains')
      setItems(v.next.filter((a) => a.source === 'chain' && a.frontId && a.id && !a.needsStep).slice(0, HOW_MANY))
      setError('')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }, [])
  useEffect(() => {
    void load()
    const again = () => { if (document.visibilityState === 'visible') void load() }
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [load])

  const done = async (a: NextAction) => {
    setBusy(a.key)
    try {
      await chainOp(a.domain, { op: 'set', id: a.id, field: 'todo', value: 'DONE' })
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(null) }
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white">
      <header className="flex items-center gap-2 px-3 py-2">
        <button onClick={toggle} aria-expanded={open} className="flex flex-1 items-center gap-1.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-900">
          <span aria-hidden className="w-3 text-gray-400">{foldMark(open)}</span>On the go
          {items && <span className="font-normal normal-case tracking-normal text-gray-400">{items.length}</span>}
        </button>
        <Link href="/next?tab=projects" className="text-[11px] text-sky-800 hover:underline">projects →</Link>
      </header>
      {open && (
        <div className="border-t border-gray-100 px-3 pb-2 pt-1.5">
          {error && <p className="text-xs text-red-700">{error}</p>}
          {!items && !error && <p className="py-1 text-xs text-gray-400">Reading…</p>}
          {items && items.length === 0 && <p className="py-1 text-xs text-gray-400">Nothing to do in your projects right now.</p>}
          <ol className="space-y-0.5">
            {items?.map((a) => (
              <li key={a.key} className="flex items-baseline gap-2 text-xs">
                <input type="checkbox" checked={false} disabled={busy === a.key} onChange={() => void done(a)} aria-label={`Done: ${a.title}`}
                  className="h-3.5 w-3.5 shrink-0 translate-y-[2px] accent-emerald-600" title="Mark it done" />
                <span className="min-w-0 flex-1 break-words text-gray-800">{a.title}</span>
                <Link href={projectHref(a.frontId!)} className="max-w-[40%] shrink-0 truncate text-[11px] text-gray-400 hover:text-sky-800" title={a.path.join(' › ')}>
                  {a.path[0]}
                </Link>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
