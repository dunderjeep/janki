'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import ChainTree from '@/components/chains/ChainTree'
import { ProjectDocs } from '@/components/chains/docs'
import { api, FlashBar, message, NextList, useNextActions } from '@/components/chains/NextList'
import type { DomainView } from '@/lib/chains/store'
import type { DoughSignals } from '@/lib/dough/money'
import WorkspaceLink from '../../WorkspaceLink'
import FrontAttachments from './FrontAttachments'
import FrontDocuments from './FrontDocuments'
import FrontLinks from './FrontLinks'
import FrontRecipes from './FrontRecipes'
import FrontSheets from './FrontSheets'

const ALL_TABS = ['Workspace', 'Sheets', 'Documents', 'Links', 'Recipes'] as const
type Tab = (typeof ALL_TABS)[number]

/** Where each type of project lives: its file, and the app to go back to. */
const PLACES = {
  money: { back: '/dough', backLabel: 'Dough', api: '/api/dough', file: 'dough.org', tabs: ALL_TABS },
  life: { back: '/next', backLabel: 'Next', api: '/api/chains/life', file: 'tasks.org', tabs: ALL_TABS },
} as const
export type Place = keyof typeof PLACES

type View = DomainView & { signals?: DoughSignals }

const NONE: never[] = []

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/**
 * One project with its workspace beside it: the to-dos on the
 * left, the sheet (or whatever the work happens in) on the right, so ticking a
 * step off does not mean leaving the work.
 */
export default function FrontWorkspace({ initial, frontId, place = 'money' }: { initial: View; frontId: string; place?: Place }) {
  const where = PLACES[place]
  const TABS: readonly Tab[] = where.tabs
  const [view, setView] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [frameKey, setFrameKey] = useState(0)
  const [tab, setTab] = useState<Tab>('Workspace')
  // The hash keeps the tab across reloads; read after hydration so the server and client agree.
  useEffect(() => {
    const h = decodeURIComponent(window.location.hash.slice(1))
    if ((TABS as readonly string[]).includes(h)) setTab(h as Tab)
  }, [TABS])
  const pick = (t: Tab) => {
    setTab(t)
    history.replaceState(null, '', `#${t}`)
  }
  const reload = useCallback(async () => {
    try {
      setView(await api<View>(where.api))
      setError(null)
    } catch (err) {
      setError(message(err))
    }
  }, [where.api])

  const front = view.fronts.find((f) => f.id === frontId) ?? null
  const mine = useMemo(() => (front ? view.next.filter((a) => a.frontId === front.id) : NONE), [view, front])
  const { items, flash, setFlash, error: actError, done, addStep, reorder } = useNextActions(mine, reload)
  const nextIds = useMemo(() => new Set(items.filter((a) => !a.needsStep && a.id).map((a) => a.id!)), [items])
  const needsIds = useMemo(() => new Set(items.filter((a) => a.needsStep && !a.needsFirstStep && a.id).map((a) => a.id!)), [items])

  if (!front) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10 text-sm text-gray-600">
        That project is no longer in {where.file}. <Link className="text-sky-800 hover:underline" href={where.back}>Back to {where.backLabel}</Link>
      </div>
    )
  }
  const signal = view.signals?.fronts[front.id]

  return (
    <div className="mx-auto grid max-w-[1800px] gap-4 px-4 py-4 lg:grid-cols-[380px_minmax(0,1fr)]">
      <aside className="min-w-0 space-y-3">
        <Link href={where.back} className="text-sm text-sky-800 hover:underline">← {where.backLabel}</Link>
        <div>
          <h1 className="text-xl font-semibold text-gray-900 break-words">{front.title}</h1>
          {front.purpose && <p className="text-xs text-gray-600 break-words">Why: {front.purpose}</p>}
          {signal?.line && <p className="mt-1 text-sm text-gray-700">{signal.line}</p>}
        </div>
        {(error || actError) && <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-800">{error ?? actError}</p>}
        <FlashBar flash={flash} onClose={() => setFlash(null)} />
        <section>
          <h2 className="mb-1.5 text-sm font-medium text-gray-700">Can do now</h2>
          <NextList items={items} showDomain={false} onDone={done} onAdd={addStep} onReorder={reorder} />
        </section>
        <section className="rounded-lg border border-gray-200 bg-white p-3">
          <h2 className="mb-1.5 text-sm font-medium text-gray-700">The chain</h2>
          <ChainTree domain={place} front={front} nextIds={nextIds} needsIds={needsIds} onChanged={reload}
                    index={view.index} fronts={view.fronts} domainTitles={{ life: 'Life', money: 'Money' }} />
        </section>
      </aside>

      <section className="min-w-0">
        <nav className="mb-3 flex gap-1 border-b border-gray-200 text-sm">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => pick(t)}
              className={`-mb-px border-b-2 px-3 py-1.5 ${tab === t ? 'border-sky-700 font-medium text-sky-800' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
            >
              {t}
            </button>
          ))}
        </nav>
        {tab === 'Documents' && (
          <div className="space-y-6">
            <ProjectDocs key={front.id} place={place} project={front.id} />
            <FrontAttachments frontId={front.id} frontTitle={front.title} />
            <div className="space-y-2">
              <h3 className="text-[11px] font-medium uppercase tracking-wide text-gray-500">Files</h3>
              <FrontDocuments frontId={front.id} />
            </div>
          </div>
        )}
        {tab === 'Links' && <FrontLinks frontId={front.id} signal={front.signal} />}
        {tab === 'Recipes' && <FrontRecipes frontId={front.id} />}
        {tab === 'Sheets' && <FrontSheets key={front.id} frontId={front.id} frontTitle={front.title} />}
        {tab !== 'Workspace' ? null : front.workspace ? (
          <>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-gray-500">{hostOf(front.workspace)}</span>
              <span className="flex flex-wrap items-center gap-3">
                <button className="text-sky-800 hover:underline" onClick={() => setFrameKey((k) => k + 1)}>Reload</button>
                <a className="text-sky-800 hover:underline" href={front.workspace} target="_blank" rel="noopener noreferrer">Open in a new tab ↗</a>
                <WorkspaceLink domain={place} frontId={front.id} current={front.workspace} onChanged={reload} label="Change link" />
              </span>
            </div>
            <iframe
              key={`${frameKey}-${front.workspace}`}
              title={`${front.title} workspace`}
              src={front.workspace}
              className="h-[80vh] w-full rounded-lg border border-gray-200 bg-white lg:h-[calc(100vh-9rem)]"
              allow="clipboard-read; clipboard-write; fullscreen"
              referrerPolicy="no-referrer"
            />
            <p className="mt-1 text-xs text-gray-500">
              Shown with your own Google sign-in in this browser. If the frame stays blank, the site does not allow embedding: use Open in a new tab.
            </p>
          </>
        ) : (
          <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-gray-300 text-sm text-gray-600">
            <p>Add the link to where this project&apos;s work happens, such as its Google Sheet.</p>
            <WorkspaceLink domain={place} frontId={front.id} current={null} onChanged={reload} label="+ Workspace link" />
          </div>
        )}
      </section>
    </div>
  )
}
