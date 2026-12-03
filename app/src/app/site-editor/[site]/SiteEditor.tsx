'use client'
/**
 * The front page's layout editor (lib/sites/web/blocks.ts): the blocks in a
 * sidebar, dragged (or moved with ↑ ↓) into order, each with its settings;
 * "+ Add block" picks a section, a pin, a published drawing or a board; and
 * the draft itself beside it, in a frame of the real page (?draft=1&blocks=1),
 * reloaded after every save. A click on a block there selects it here.
 *
 * Every change is saved after a moment, naming the version it was made from:
 * if the draft changed somewhere else meanwhile the save is refused (409) and
 * nothing more is saved until the page is reloaded. Publish freezes the draft
 * as the next rev, pictures and collections included.
 */
import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  HAS_OWN_ART,
  MAX_COLUMNS,
  MAX_SPAN,
  SECTION_IDS,
  SECTION_LABEL,
  allBlocks,
  newBlockId,
  type Block,
  type CardBlock,
  CARD_SECTIONS,
  type CardStyle,
  type Look,
  MAX_PROJECTS,
  type SectionStyle,
  type Column,
  type ColumnItem,
  type ColumnsBlock,
  type LinkItem,
  type LinksSet,
  LINK_SECTIONS,
  MAX_LINKS,
  type DrawingRef,
  type MediaRef,
  type SectionId,
  type Width,
} from '@/lib/sites/web/blocks'
import type { LayoutSources, LayoutState } from '@/lib/sites/layout'
import type { LinkPreview } from '@/lib/sites/linkPreview'
import { EMAIL, GITHUB } from '@/lib/sites/web/content'
import { ui } from '@/lib/sites/web/i18n'
import { ICONS, ICON_NAMES, type IconName } from '@/lib/sites/web/icons'

type Sources = LayoutSources
type Preview = LinkPreview & { pinId: string | null; imageError?: string }
/** Reads a link's preview (title, description, picture saved as a pin). */
type PreviewLink = (url: string) => Promise<Preview>
type SaveState = 'saved' | 'waiting' | 'saving' | 'conflict' | 'error'

const refKey = (r: DrawingRef) => (r.from === 'slot' ? `slot:${r.key}` : `gallery:${r.id}`)

// ── Blocks anywhere: on the page or in a row's column ──
const findAny = (blocks: readonly Block[], id: string) => allBlocks(blocks).find((b) => b.id === id)
/** The row and column a block is in, if it is in one. */
function placeOf(blocks: readonly Block[], id: string): { row: ColumnsBlock; col: Column } | null {
  for (const b of blocks) if (b.type === 'columns') for (const c of b.columns) if (c.items.some((x) => x.id === id)) return { row: b, col: c }
  return null
}
const mapCols = (blocks: Block[], f: (c: Column, row: ColumnsBlock) => Column): Block[] =>
  blocks.map((b) => (b.type === 'columns' ? { ...b, columns: b.columns.map((c) => f(c, b)) } : b))
const updateAny = (blocks: Block[], id: string, patch: Partial<Block>): Block[] =>
  mapCols(
    blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b)),
    (c) => (c.items.some((x) => x.id === id) ? { ...c, items: c.items.map((x) => (x.id === id ? ({ ...x, ...patch } as ColumnItem) : x)) } : c),
  )
const removeAny = (blocks: Block[], id: string): Block[] => mapCols(blocks.filter((b) => b.id !== id), (c) => ({ ...c, items: c.items.filter((x) => x.id !== id) }))
/** Every id in use, columns' own included. */
const idsOf = (blocks: readonly Block[]) => new Set([...allBlocks(blocks).map((b) => b.id), ...blocks.flatMap((b) => (b.type === 'columns' ? b.columns.map((c) => c.id) : []))])

const PRESETS: number[][] = [[1], [1, 1], [2, 1], [1, 2], [1, 1, 1], [1, 1, 1, 1]]
const presetLabel = (spans: number[]) => spans.join(' + ')
const share = (span: number, spans: number[]) => {
  const total = spans.reduce((a, b) => a + b, 0)
  const known: Record<string, string> = { '1/1': 'full', '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾', '2/4': '½' }
  return known[`${span}/${total}`] ?? `${span}/${total}`
}

async function call<T>(url: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; status: number; json: T & { error?: string; message?: string } }> {
  const r = await fetch(url, { method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({}) as T) }
}

function useSources(site: string) {
  const [sources, setSources] = useState<Sources | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    call<Sources>(`/api/sites/${site}/layout/sources`).then(
      (r) => (r.ok ? setSources(r.json) : setError(r.json.error ?? `The server said ${r.status}`)),
      () => setError('Could not reach janki'),
    )
  }, [site])
  useEffect(load, [load])
  return { sources, error, reload: load }
}

export default function SiteEditor({ initial, siteName }: { initial: LayoutState; siteName: string }) {
  const site = initial.site
  const [blocks, setBlocks] = useState<Block[]>(initial.blocks)
  const [version, setVersion] = useState(initial.version)
  const [published, setPublished] = useState(initial.published)
  const [differs, setDiffers] = useState(initial.differs)
  const [save, setSave] = useState<SaveState>('saved')
  const [message, setMessage] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [picker, setPicker] = useState<
    null | { for: 'add'; into?: { row: string; col: string } } | { for: 'side'; blockId: string } | { for: 'swap'; blockId: string } | { for: 'project'; blockId: string; cardId: string }
  >(null)
  const [lang, setLang] = useState<'en' | 'no'>('en')
  const [phone, setPhone] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const { sources, error: sourcesError, reload: reloadSources } = useSources(site)
  const frame = useRef<HTMLIFrameElement>(null)
  const pending = useRef<Block[] | null>(null)
  const versionRef = useRef(version)
  versionRef.current = version
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saving = useRef(false)
  const conflicted = useRef(false)

  const previewSrc = `/site/${site}${lang === 'no' ? '/no' : ''}?draft=1&blocks=1`

  const reloadPreview = useCallback(() => {
    try {
      frame.current?.contentWindow?.location.reload()
    } catch {
      if (frame.current) frame.current.src = previewSrc
    }
  }, [previewSrc])

  const refreshState = useCallback(async () => {
    const r = await call<LayoutState>(`/api/sites/${site}/layout`)
    if (r.ok) {
      setPublished(r.json.published)
      setDiffers(r.json.differs)
    }
  }, [site])

  // Saving: one at a time, the latest blocks, naming the version they came from.
  const flush = useCallback(async () => {
    if (saving.current || conflicted.current || !pending.current) return
    saving.current = true
    const next = pending.current
    pending.current = null
    setSave('saving')
    try {
      const r = await call<{ version: number; changed?: boolean; conflict?: string }>(`/api/sites/${site}/layout`, 'PUT', { blocks: next, version: versionRef.current })
      if (r.status === 409) {
        conflicted.current = true
        setSave('conflict')
        setMessage(`${r.json.message ?? 'The layout changed somewhere else.'} Nothing more is saved here: reload the page to carry on from the newer draft.`)
        return
      }
      if (!r.ok) {
        setSave('error')
        setMessage(r.json.error ?? `The server said ${r.status}; your last change is not saved.`)
        pending.current ??= next
        return
      }
      versionRef.current = r.json.version
      setVersion(r.json.version)
      setSave(pending.current ? 'waiting' : 'saved')
      setMessage(null)
      reloadPreview()
      refreshState()
    } catch {
      setSave('error')
      setMessage('Could not reach janki; your last change is not saved.')
      pending.current ??= next
    } finally {
      saving.current = false
      if (pending.current && !conflicted.current) timer.current = setTimeout(flush, 400)
    }
  }, [site, reloadPreview, refreshState])

  const change = useCallback(
    (next: Block[], { now = false }: { now?: boolean } = {}) => {
      if (conflicted.current) return
      setBlocks(next)
      pending.current = next
      setSave('waiting')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(flush, now ? 0 : 700)
    },
    [flush],
  )

  // Leaving with a change unsaved: the browser asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current || saving.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  // The preview: a click on a block there selects it here, and the other way round.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return
      const data = e.data as { type?: string; id?: unknown }
      if (data?.type === 'janki-site-block' && typeof data.id === 'string') setSelected(data.id)
      if (data?.type === 'janki-site-ready' && selectedRef.current) post(selectedRef.current)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const post = (id: string) => frame.current?.contentWindow?.postMessage({ type: 'janki-site-select', id }, location.origin)
  const select = (id: string | null) => {
    setSelected(id)
    if (id) post(id)
  }
  useEffect(() => {
    if (selected) document.getElementById(`blk-${selected}`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    const from = blocks.findIndex((b) => b.id === e.active.id)
    const to = blocks.findIndex((b) => b.id === e.over!.id)
    if (from >= 0 && to >= 0) change(arrayMove(blocks, from, to), { now: true })
  }
  const move = (i: number, by: number) => {
    const j = i + by
    if (j < 0 || j >= blocks.length) return
    change(arrayMove(blocks, i, j), { now: true })
  }
  const update = (id: string, patch: Partial<Block>) => change(updateAny(blocks, id, patch))
  const remove = (id: string) => {
    change(removeAny(blocks, id), { now: true })
    if (selected === id) setSelected(null)
  }

  const taken = useMemo(() => idsOf(blocks), [blocks])
  const missingSections = SECTION_IDS.filter((s) => !allBlocks(blocks).some((b) => b.type === 'section' && b.section === s))
  /** Where a block on the page could move to: each column of each row. */
  const columnTargets = useMemo(() => {
    let n = 0
    return blocks.flatMap((b) => (b.type === 'columns' ? (n++, b.columns.map((c, i) => ({ row: b.id, col: c.id, label: `Row ${n}, column ${i + 1} (${share(c.span, b.columns.map((x) => x.span))})` }))) : []))
  }, [blocks])

  /** A new block goes after the selected one, or at the end; into a column, at the end of it (or after its selected block). */
  const add = (b: Block, into?: { row: string; col: string }) => {
    if (into && b.type !== 'columns') {
      change(
        mapCols(blocks, (c, row) => {
          if (row.id !== into.row || c.id !== into.col) return c
          const at = c.items.findIndex((x) => x.id === selected) + 1 || c.items.length
          return { ...c, items: [...c.items.slice(0, at), b, ...c.items.slice(at)] }
        }),
        { now: true },
      )
    } else {
      const anchor = selected ? (placeOf(blocks, selected)?.row.id ?? selected) : null
      const at = anchor ? blocks.findIndex((x) => x.id === anchor) + 1 : blocks.length
      change([...blocks.slice(0, at || blocks.length), b, ...blocks.slice(at || blocks.length)], { now: true })
    }
    setPicker(null)
    select(b.id)
  }

  /** A block on the page into a column (at its end), or one in a column out onto the page after its row. */
  const moveInto = (id: string, row: string, col: string) => {
    const b = findAny(blocks, id)
    if (!b || b.type === 'columns') return
    const next = mapCols(removeAny(blocks, id), (c, r) => (r.id === row && c.id === col ? { ...c, items: [...c.items, b] } : c))
    change(next, { now: true })
  }
  const moveOut = (id: string) => {
    const place = placeOf(blocks, id)
    const b = findAny(blocks, id)
    if (!place || !b) return
    const rest = removeAny(blocks, id)
    const at = rest.findIndex((x) => x.id === place.row.id) + 1
    change([...rest.slice(0, at), b, ...rest.slice(at)], { now: true })
  }
  const newColumns = (spans: number[], look: Look = {}): ColumnsBlock => {
    const ids = new Set(taken)
    const id = newBlockId('columns', ids)
    ids.add(id)
    return {
      id,
      type: 'columns',
      ...look,
      align: 'top',
      columns: spans.map((span) => {
        const c = newBlockId('col', ids)
        ids.add(c)
        return { id: c, span, items: [] }
      }),
    }
  }

  const publish = async () => {
    if (pending.current || saving.current) {
      setMessage('Saving first: press Publish again in a moment.')
      if (timer.current) clearTimeout(timer.current)
      flush()
      return
    }
    setPublishing(true)
    setMessage('Publishing: freezing pictures and collections…')
    try {
      const r = await call<{ rev: number; files: number; warnings: string[] }>(`/api/sites/${site}/layout/publish`, 'POST', { version: versionRef.current })
      if (!r.ok) setMessage(r.json.error ?? `The server said ${r.status}`)
      else {
        setMessage(`Published rev ${r.json.rev} (${r.json.files} frozen file${r.json.files === 1 ? '' : 's'}).${r.json.warnings.length ? ' ' + r.json.warnings.join(' ') : ''}`)
        await refreshState()
      }
    } catch {
      setMessage('Could not reach janki; nothing was published.')
    } finally {
      setPublishing(false)
    }
  }

  const unpublish = async () => {
    if (!confirm('Take the layout off the page? Visitors then see the built-in order, without pictures beside sections or blocks of their own. Your draft stays.')) return
    const r = await call<{ withdrawn: number }>(`/api/sites/${site}/layout/publish`, 'DELETE')
    setMessage(r.ok ? 'The page has its built-in order again.' : (r.json.error ?? `The server said ${r.status}`))
    await refreshState()
  }

  const resetDraft = () => {
    if (!confirm('Start the draft again from the built-in order? Nothing on the page changes until you publish.')) return
    change(SECTION_IDS.map((s) => ({ id: s, type: 'section', section: s })), { now: true })
  }

  const pinsById = useMemo(() => new Map((sources?.pins ?? []).map((p) => [p.id, p])), [sources])
  const boardsById = useMemo(() => new Map((sources?.boards ?? []).map((b) => [b.id, b])), [sources])
  const drawingsByKey = useMemo(() => new Map((sources?.drawings ?? []).map((d) => [refKey(d.ref), d])), [sources])

  const label = (b: Block): string => {
    if (b.type === 'section') return b.heading ? `${SECTION_LABEL[b.section]} · “${b.heading}”` : SECTION_LABEL[b.section]
    if (b.type === 'text') return `Text · ${b.heading || b.body.split('\n')[0].slice(0, 60) || 'empty'}`
    if (b.type === 'card') return `Card · ${b.title || 'untitled'}`
    if (b.type === 'links') return `Links · ${b.items.map((x) => x.label || (x.icon ? ICONS[x.icon].label : '…')).join(', ') || 'none yet'}`
    if (b.type === 'columns' && b.heading) return `Section · ${b.heading} (${b.columns.map((c) => (c.items.length ? c.items.map((x) => label(x).split(' · ')[0]).join(', ') : 'empty')).join(' | ')})`
    if (b.type === 'columns')
      return `Columns · ${presetLabel(b.columns.map((c) => c.span))} (${b.columns.map((c) => (c.items.length ? c.items.map((x) => label(x).split(' · ')[0]).join(', ') : 'empty')).join(' | ')})`
    if (b.type === 'image') return `Image · ${b.caption || pinsById.get(b.pinId)?.title || 'a pin'}`
    if (b.type === 'drawing') return `Drawing · ${b.caption || drawingsByKey.get(refKey(b.drawing))?.label || 'a drawing'}`
    return `Collection · ${b.title || boardsById.get(b.boardId)?.name || 'a board'}`
  }
  const thumbOf = (b: Block): string | null => {
    if (b.type === 'image') return pinsById.get(b.pinId)?.thumb ?? null
    if (b.type === 'drawing') return drawingsByKey.get(refKey(b.drawing))?.thumb ?? null
    if (b.type === 'collection') return boardsById.get(b.boardId)?.cover ?? null
    if (b.type === 'text' || b.type === 'columns' || b.type === 'links') return null
    if (b.type === 'card') return !b.media ? null : b.media.kind === 'pin' ? (pinsById.get(b.media.pinId)?.thumb ?? null) : (drawingsByKey.get(refKey(b.media.drawing))?.thumb ?? null)
    if (b.side) return b.side.media.kind === 'pin' ? (pinsById.get(b.side.media.pinId)?.thumb ?? null) : (drawingsByKey.get(refKey(b.side.media.drawing))?.thumb ?? null)
    return null
  }

  const previewLink: PreviewLink = async (url) => {
    const r = await call<Preview>(`/api/sites/${site}/layout/preview`, 'POST', { url })
    if (!r.ok) throw new Error(r.json.error ?? `The server said ${r.status}`)
    if (r.json.pinId) reloadSources()
    return r.json
  }

  /** A picture for one of Projects' own cards. */
  const setProjectMedia = (blockId: string, cardId: string, media: MediaRef, alt: string) => {
    const b = findAny(blocks, blockId)
    if (b?.type !== 'section') return
    if (b.projects?.some((c) => c.id === cardId)) update(blockId, { projects: b.projects.map((c) => (c.id === cardId ? { ...c, media, alt } : c)) } as Partial<Block>)
    else if (b.cards?.some((c) => c.id === cardId)) update(blockId, { cards: b.cards.map((c) => (c.id === cardId ? { ...c, media, alt } : c)) } as Partial<Block>)
  }

  const settingsFor = (b: ColumnItem) => {
    const place = placeOf(blocks, b.id)
    return (
      <Settings
        b={b}
        sources={sources}
        update={(patch) => update(b.id, patch)}
        remove={() => remove(b.id)}
        pickSide={() => setPicker({ for: 'side', blockId: b.id })}
        pickProject={(cardId) => setPicker({ for: 'project', blockId: b.id, cardId })}
        copyProjects={sources?.copyProjects ?? null}
        moreProjects={sources?.moreProjects ?? []}
        copyCards={sources?.copyCards ?? null}
        previewLink={previewLink}
        taken={taken}
        swap={() => setPicker({ for: 'swap', blockId: b.id })}
        sideLabel={(m) => (m.kind === 'pin' ? (pinsById.get(m.pinId)?.title ?? 'A pin') : (drawingsByKey.get(refKey(m.drawing))?.label ?? 'A drawing'))}
        targets={columnTargets.filter((t) => t.col !== place?.col.id)}
        moveInto={(t) => moveInto(b.id, t.row, t.col)}
        moveOut={place ? () => moveOut(b.id) : undefined}
      />
    )
  }

  const status =
    save === 'saving' ? 'Saving…' : save === 'waiting' ? 'Unsaved changes' : save === 'conflict' ? 'Not saved: changed elsewhere' : save === 'error' ? 'Not saved' : 'Draft saved'

  return (
    <div className="fixed inset-0 z-50 flex h-[100dvh] flex-col bg-white text-gray-900 md:flex-row">
      {/* ── The blocks ───────────────────────────────────────────── */}
      <aside className="flex max-h-[55dvh] w-full shrink-0 flex-col border-b border-gray-200 md:max-h-none md:w-[380px] md:border-b-0 md:border-r" aria-label="Page blocks">
        <header className="border-b border-gray-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <Link href="/" className="text-sm text-gray-500 hover:text-gray-900" title="janki">
              ←
            </Link>
            <h1 className="text-base font-semibold">Page layout · {siteName}</h1>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className={`rounded-full px-2 py-0.5 ${published ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`} data-testid="published-state">
              {published ? `Published rev ${published.rev}` : 'Built-in layout on the page'}
            </span>
            <span className={`rounded-full px-2 py-0.5 ${differs ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600'}`} data-testid="draft-state">
              {differs ? 'Draft differs' : 'Draft = published'}
            </span>
            <span className={`ml-auto ${save === 'conflict' || save === 'error' ? 'text-red-600' : 'text-gray-500'}`} role="status" data-testid="save-state">
              {status}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={publish} disabled={publishing || save === 'conflict'} className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-50">
              {publishing ? 'Publishing…' : `Publish${published ? ` rev ${published.rev + 1}` : ''}`}
            </button>
            <a href={`/site/${site}`} target="_blank" rel="noopener" className="rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50">
              Open the page
            </a>
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-md border border-gray-300 px-2 py-1.5 text-sm hover:bg-gray-50" aria-label="More">
                ⋯
              </summary>
              <div className="absolute left-0 z-10 mt-1 w-56 rounded-md border border-gray-200 bg-white p-1 text-sm shadow-lg">
                <button type="button" onClick={resetDraft} className="block w-full rounded px-2 py-1.5 text-left hover:bg-gray-100">
                  Start again from the built-in order
                </button>
                {published && (
                  <button type="button" onClick={unpublish} className="block w-full rounded px-2 py-1.5 text-left text-red-700 hover:bg-red-50">
                    Unpublish the layout
                  </button>
                )}
              </div>
            </details>
          </div>
          {message && <p className={`mt-2 text-xs ${save === 'conflict' || save === 'error' ? 'text-red-700' : 'text-gray-600'}`}>{message}</p>}
          {save === 'conflict' && (
            <button type="button" onClick={() => location.reload()} className="mt-1 text-xs font-medium text-red-700 underline">
              Reload
            </button>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-3 py-3">
          <DndContext id="site-blocks" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              <ol className="space-y-2" data-testid="block-list">
                {blocks.map((b, i) => (
                  <BlockRow
                    key={b.id}
                    b={b}
                    label={label(b)}
                    thumb={thumbOf(b)}
                    selected={selected === b.id || (b.type === 'columns' && !!selected && placeOf(blocks, selected)?.row.id === b.id)}
                    first={i === 0}
                    last={i === blocks.length - 1}
                    onSelect={() => select(selected === b.id ? null : b.id)}
                    onUp={() => move(i, -1)}
                    onDown={() => move(i, 1)}
                  >
                    {b.type === 'columns' ? (
                      <ColumnsSettings
                        b={b}
                        selected={selected}
                        select={(id) => select(selected === id ? null : id)}
                        label={label}
                        thumbOf={thumbOf}
                        update={(patch) => update(b.id, patch as Partial<Block>)}
                        remove={() => remove(b.id)}
                        addInto={(col) => setPicker({ for: 'add', into: { row: b.id, col } })}
                        newColId={() => newBlockId('col', taken)}
                        itemSettings={(x) => settingsFor(x)}
                      />
                    ) : (
                      settingsFor(b)
                    )}
                  </BlockRow>
                ))}
              </ol>
            </SortableContext>
          </DndContext>
          <button
            type="button"
            onClick={() => setPicker({ for: 'add' })}
            disabled={save === 'conflict'}
            className="mt-3 w-full rounded-md border-2 border-dashed border-gray-300 py-2 text-sm font-medium text-gray-600 hover:border-gray-500 hover:text-gray-900 disabled:opacity-50"
          >
            + Add block{selected ? ` after the selected ${placeOf(blocks, selected) ? 'row' : 'one'}` : ''}
          </button>
          {sourcesError && <p className="mt-2 text-xs text-red-700">Pins and drawings could not be loaded: {sourcesError}</p>}
        </div>
      </aside>

      {/* ── The draft, as the page ─────────────────────────────────── */}
      <section className="flex min-h-0 flex-1 flex-col bg-gray-100" aria-label="Preview">
        <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-2 text-sm">
          <span className="text-gray-500">Draft preview</span>
          <Toggle options={[['en', 'EN'], ['no', 'NO']]} value={lang} onChange={setLang} label="Language" />
          <Toggle options={[['desktop', 'Desktop'], ['phone', 'Phone']]} value={phone ? 'phone' : 'desktop'} onChange={(v) => setPhone(v === 'phone')} label="Width" />
          <button type="button" onClick={reloadPreview} className="ml-auto rounded px-2 py-1 text-gray-600 hover:bg-gray-100" title="Reload the preview">
            ↻
          </button>
        </div>
        <div className="flex min-h-0 flex-1 justify-center overflow-auto p-2 md:p-4">
          <iframe
            ref={frame}
            key={previewSrc}
            src={previewSrc}
            title="The page's draft"
            className={`h-full rounded-md border border-gray-300 bg-white shadow-sm ${phone ? 'w-[390px] shrink-0' : 'w-full'}`}
          />
        </div>
      </section>

      {picker && (
        <Picker
          mode={picker.for === 'project' ? 'side' : picker.for}
          site={site}
          sources={sources}
          onReload={reloadSources}
          missingSections={missingSections}
          onClose={() => setPicker(null)}
          inColumn={picker.for === 'add' && !!picker.into}
          onPickSection={(section) => add({ id: taken.has(section) ? newBlockId('section', taken) : section, type: 'section', section }, picker.for === 'add' ? picker.into : undefined)}
          onPickText={() => add({ id: newBlockId('text', taken), type: 'text', heading: '', body: '' }, picker.for === 'add' ? picker.into : undefined)}
          onPickColumns={(spans) => add(newColumns(spans))}
          onPickOwnSection={() => add(newColumns([1], { heading: 'New section' }))}
          onPickLinks={() => add({ id: newBlockId('links', taken), type: 'links', ...defaultLinks() }, picker.for === 'add' ? picker.into : undefined)}
          onPickCard={(style) =>
            add({ id: newBlockId('card', taken), type: 'card', style, alt: '', title: '', body: '', meta: '', soon: style === 'project', ...(style === 'feature' ? { at: 'left' as const } : {}) }, picker.for === 'add' ? picker.into : undefined)
          }
          onPickPin={(pin) => {
            if (picker.for === 'project') setProjectMedia(picker.blockId, picker.cardId, { kind: 'pin', pinId: pin.id }, pin.title)
            else if (picker.for === 'add') add({ id: newBlockId('image', taken), type: 'image', pinId: pin.id, caption: '', alt: pin.title, width: 'normal' }, picker.into)
            else if (picker.for === 'side' && findAny(blocks, picker.blockId)?.type === 'card') update(picker.blockId, { media: { kind: 'pin', pinId: pin.id }, alt: pin.title } as Partial<Block>)
            else if (picker.for === 'side') update(picker.blockId, { side: { media: { kind: 'pin', pinId: pin.id }, at: sideOf(blocks, picker.blockId) } } as Partial<Block>)
            else update(picker.blockId, { pinId: pin.id, alt: pin.title } as Partial<Block>)
            if (picker.for !== 'add') setPicker(null)
          }}
          onPickDrawing={(d) => {
            if (picker.for === 'project') setProjectMedia(picker.blockId, picker.cardId, { kind: 'drawing', drawing: d.ref }, d.alt)
            else if (picker.for === 'add') add({ id: newBlockId('drawing', taken), type: 'drawing', drawing: d.ref, caption: '', alt: d.alt, width: 'normal' }, picker.into)
            else if (picker.for === 'side' && findAny(blocks, picker.blockId)?.type === 'card') update(picker.blockId, { media: { kind: 'drawing', drawing: d.ref }, alt: d.alt } as Partial<Block>)
            else if (picker.for === 'side') update(picker.blockId, { side: { media: { kind: 'drawing', drawing: d.ref }, at: sideOf(blocks, picker.blockId) } } as Partial<Block>)
            else update(picker.blockId, { drawing: d.ref, alt: d.alt } as Partial<Block>)
            if (picker.for !== 'add') setPicker(null)
          }}
          onPickBoard={(board) => add({ id: newBlockId('collection', taken), type: 'collection', boardId: board.id, title: board.name, intro: '' }, picker.for === 'add' ? picker.into : undefined)}
          only={picker.for === 'swap' ? (findAny(blocks, picker.blockId)?.type === 'drawing' ? 'drawings' : 'pins') : picker.for === 'side' || picker.for === 'project' ? 'media' : 'all'}
        />
      )}
    </div>
  )
}

/** A section's side keeps the side it had; a new one goes left. */
function sideOf(blocks: Block[], id: string) {
  const b = findAny(blocks, id)
  return b?.type === 'section' && b.side ? b.side.at : 'left'
}

function Toggle<T extends string>({ options, value, onChange, label }: { options: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <span role="group" aria-label={label} className="inline-flex overflow-hidden rounded-full border border-gray-300 text-xs">
      {options.map(([v, text]) => (
        <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v} className={`px-2.5 py-0.5 ${value === v ? 'bg-gray-900 text-white' : 'hover:bg-gray-100'}`}>
          {text}
        </button>
      ))}
    </span>
  )
}

function BlockRow({
  b,
  label,
  thumb,
  selected,
  first,
  last,
  onSelect,
  onUp,
  onDown,
  arrows = ['↑', '↓'],
  arrowWords = ['up', 'down'],
  children,
}: {
  arrows?: [string, string]
  arrowWords?: [string, string]
  b: Block
  label: string
  thumb: string | null
  selected: boolean
  first: boolean
  last: boolean
  onSelect: () => void
  onUp: () => void
  onDown: () => void
  children: ReactNode
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: b.id })
  return (
    <li
      ref={setNodeRef}
      id={`blk-${b.id}`}
      data-block-id={b.id}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-lg border bg-white ${selected ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-200'} ${isDragging ? 'relative z-10 opacity-90 shadow-lg' : ''}`}
    >
      <div className="flex items-center gap-2 px-2 py-1.5">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Drag ${label}`}
          className="cursor-grab touch-none rounded px-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 active:cursor-grabbing"
          data-testid="drag-handle"
        >
          ⠿
        </button>
        <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={selected}>
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumb} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
          ) : (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-gray-100 text-xs text-gray-500">{glyph(b)}</span>
          )}
          <span className="truncate text-sm">{label}</span>
          {b.type === 'section' && b.side && <span className="shrink-0 rounded bg-gray-100 px-1.5 text-[11px] text-gray-600">{b.side.at === 'left' ? '◧ left' : 'right ◨'}</span>}
        </button>
        <button type="button" onClick={onUp} disabled={first} aria-label={`Move ${label} ${arrowWords[0]}`} className="rounded px-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">
          {arrows[0]}
        </button>
        <button type="button" onClick={onDown} disabled={last} aria-label={`Move ${label} ${arrowWords[1]}`} className="rounded px-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">
          {arrows[1]}
        </button>
      </div>
      {selected && <div className="border-t border-gray-100 px-3 py-3">{children}</div>}
    </li>
  )
}

/** Your email and GitHub, as icons: where a row of links starts. */
const defaultLinks = (): LinksSet => ({
  style: 'icons',
  items: [
    { icon: 'mail', href: `mailto:${EMAIL}`, label: EMAIL, solid: true },
    { icon: 'github', href: GITHUB, label: 'GitHub' },
  ],
})

/** A row of links: buttons or icons only, each with its icon, address and words. */
function LinksEditor({ set, onChange }: { set: LinksSet; onChange: (set: LinksSet) => void }) {
  const items = set.items
  const setItems = (next: LinkItem[]) => onChange({ ...set, items: next })
  const edit = (i: number, patch: Partial<LinkItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const pickIcon = (i: number, icon: IconName | '') => {
    const it = items[i]
    const patch: Partial<LinkItem> = { icon: icon || undefined }
    // A label that was only the old icon's name follows the icon.
    if (icon && (!it.label || (it.icon && it.label === ICONS[it.icon].label))) patch.label = ICONS[icon].label
    if (icon === 'mail' && !it.href) patch.href = 'mailto:'
    edit(i, patch)
  }
  const swap = (i: number, j: number) => {
    if (j < 0 || j >= items.length) return
    const next = [...items]
    ;[next[i], next[j]] = [next[j], next[i]]
    setItems(next)
  }
  return (
    <div className="space-y-2">
      <Field label="Show them as">
        <Toggle options={[['buttons', 'Buttons with words'], ['icons', 'Icons only']]} value={set.style} onChange={(style) => onChange({ ...set, style })} label="Show links as" />
      </Field>
      <ol className="space-y-2">
        {items.map((it, i) => (
          <li key={i} className="rounded-md border border-gray-200 bg-gray-50 p-2" data-testid="link-item">
            <div className="flex items-center gap-1">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gray-300 bg-white">
                {it.icon ? (
                  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                    <path d={ICONS[it.icon].path} />
                  </svg>
                ) : (
                  <span className="text-[10px] text-gray-400">—</span>
                )}
              </span>
              <select className="min-w-0 flex-1 rounded-md border border-gray-300 px-1 py-1 text-xs" value={it.icon ?? ''} onChange={(e) => pickIcon(i, e.target.value as IconName | '')} aria-label="Icon">
                <option value="">No icon</option>
                {ICON_NAMES.map((n) => (
                  <option key={n} value={n}>
                    {ICONS[n].label}
                  </option>
                ))}
              </select>
              <button type="button" onClick={() => swap(i, i - 1)} disabled={i === 0} aria-label="Move the link earlier" className="rounded px-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">
                ↑
              </button>
              <button type="button" onClick={() => swap(i, i + 1)} disabled={i === items.length - 1} aria-label="Move the link later" className="rounded px-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">
                ↓
              </button>
              <button type="button" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Remove the link" className="rounded px-1 text-gray-500 hover:bg-red-50 hover:text-red-700">
                ✕
              </button>
            </div>
            <input className={`${input} mt-1.5`} value={it.href} placeholder="https://… or mailto:you@…" onChange={(e) => edit(i, { href: e.target.value })} aria-label="Address" />
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <input className={input} value={it.label} placeholder="Words" onChange={(e) => edit(i, { label: e.target.value })} aria-label="Words" />
              <input className={input} value={it.labelNo ?? ''} placeholder="Norsk (optional)" onChange={(e) => edit(i, { labelNo: e.target.value })} aria-label="Words in Norwegian" />
            </div>
            {set.style === 'buttons' && (
              <label className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-600">
                <input type="checkbox" checked={!!it.solid} onChange={(e) => edit(i, { solid: e.target.checked || undefined })} />
                Filled (the others are outlined)
              </label>
            )}
          </li>
        ))}
      </ol>
      {items.length < MAX_LINKS && (
        <button type="button" onClick={() => setItems([...items, { href: '', label: '' }])} className="rounded-md border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50">
          + Link
        </button>
      )}
      <p className="text-[11px] text-gray-500">
        {set.style === 'icons' ? 'Icons only: the words are what a screen reader says and the tooltip shows. ' : ''}A link with no address yet is left off the page.
      </p>
    </div>
  )
}

const glyph = (b: Block) => (b.type === 'columns' && b.heading ? '§' : b.type === 'section' ? '¶' : b.type === 'collection' ? '▦' : b.type === 'text' ? 'T' : b.type === 'columns' ? '▥' : b.type === 'card' ? '▭' : b.type === 'links' ? '⇗' : '◻')

/** A row's columns: a layout preset, each column's share, and the blocks in each, dragged into order. */
function ColumnsSettings({
  b,
  selected,
  select,
  label,
  thumbOf,
  update,
  remove,
  addInto,
  newColId,
  itemSettings,
}: {
  b: ColumnsBlock
  selected: string | null
  select: (id: string) => void
  label: (b: Block) => string
  thumbOf: (b: Block) => string | null
  update: (patch: Partial<ColumnsBlock>) => void
  remove: () => void
  addInto: (col: string) => void
  newColId: () => string
  itemSettings: (x: ColumnItem) => ReactNode
}) {
  const spans = b.columns.map((c) => c.span)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const setColumns = (columns: Column[]) => update({ columns })
  /** A preset keeps each column's blocks; those of columns it drops go to its last. */
  const preset = (next: number[]) => {
    const ids = new Set(b.columns.map((c) => c.id))
    const cols = next.map((span, i): Column => {
      const had = b.columns[i]
      if (had) return { ...had, span }
      let id = newColId()
      while (ids.has(id)) id = `${id}-${i}`
      ids.add(id)
      return { id, span, items: [] }
    })
    const dropped = b.columns.slice(next.length).flatMap((c) => c.items)
    if (dropped.length) cols[cols.length - 1] = { ...cols[cols.length - 1], items: [...cols[cols.length - 1].items, ...dropped] }
    setColumns(cols)
  }
  const setCol = (i: number, patch: Partial<Column>) => setColumns(b.columns.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  const removeCol = (i: number) => {
    const c = b.columns[i]
    if (c.items.length && !confirm(`Column ${i + 1} holds ${c.items.length} block${c.items.length === 1 ? '' : 's'}. Remove it and them?`)) return
    setColumns(b.columns.filter((_, j) => j !== i))
  }
  const shift = (i: number, k: number, by: number) => {
    const c = b.columns[i]
    const item = c.items[k]
    const to = i + by
    if (!item || to < 0 || to >= b.columns.length) return
    setColumns(b.columns.map((x, j) => (j === i ? { ...x, items: x.items.filter((_, n) => n !== k) } : j === to ? { ...x, items: [...x.items, item] } : x)))
  }
  const onDragEnd = (i: number) => (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    const items = b.columns[i].items
    const from = items.findIndex((x) => x.id === e.active.id)
    const to = items.findIndex((x) => x.id === e.over!.id)
    if (from >= 0 && to >= 0) setCol(i, { items: arrayMove(items, from, to) })
  }
  return (
    <div className="space-y-3">
      <LookEditor look={b} onChange={(patch) => update(patch)} what="row" />
      <div>
        <span className="mb-1 block text-xs text-gray-600">Columns and their shares (side by side from tablet width, stacked on a phone)</span>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Column layout">
          {PRESETS.map((p) => {
            const on = presetLabel(p) === presetLabel(spans)
            return (
              <button key={presetLabel(p)} type="button" onClick={() => preset(p)} aria-pressed={on} title={p.map((x) => share(x, p)).join(' + ')} className={`flex h-7 w-14 gap-0.5 rounded border p-0.5 ${on ? 'border-gray-900' : 'border-gray-300 hover:border-gray-500'}`}>
                {p.map((x, j) => (
                  <span key={j} className={`h-full rounded-sm ${on ? 'bg-gray-800' : 'bg-gray-300'}`} style={{ flex: x }} />
                ))}
              </button>
            )
          })}
        </div>
      </div>
      <Field label="Line up the columns">
        <Toggle options={[['top', 'At the top'], ['center', 'In the middle']]} value={b.align} onChange={(align) => update({ align })} label="Align" />
      </Field>
      <ol className="space-y-2">
        {b.columns.map((c, i) => (
          <li key={c.id} className="rounded-md border border-gray-200 bg-gray-50 p-2" data-testid="column">
            <div className="mb-1.5 flex items-center gap-1 text-xs text-gray-700">
              <b>Column {i + 1}</b>
              <span className="text-gray-500">· {share(c.span, spans)} wide</span>
              <span className="ml-auto inline-flex items-center overflow-hidden rounded border border-gray-300 bg-white">
                <button type="button" onClick={() => setCol(i, { span: c.span - 1 })} disabled={c.span <= 1} aria-label={`Column ${i + 1} narrower`} className="px-1.5 hover:bg-gray-100 disabled:opacity-30">
                  −
                </button>
                <span className="px-1 tabular-nums">{c.span}</span>
                <button type="button" onClick={() => setCol(i, { span: c.span + 1 })} disabled={c.span >= MAX_SPAN} aria-label={`Column ${i + 1} wider`} className="px-1.5 hover:bg-gray-100 disabled:opacity-30">
                  +
                </button>
              </span>
              {b.columns.length > 1 && (
                <button type="button" onClick={() => removeCol(i)} aria-label={`Remove column ${i + 1}`} className="rounded px-1 text-gray-500 hover:bg-red-50 hover:text-red-700">
                  ✕
                </button>
              )}
            </div>
            <DndContext id={`col-${c.id}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd(i)}>
              <SortableContext items={c.items.map((x) => x.id)} strategy={verticalListSortingStrategy}>
                <ol className="space-y-1.5">
                  {c.items.map((x, k) => (
                    <BlockRow
                      key={x.id}
                      b={x}
                      label={label(x)}
                      thumb={thumbOf(x)}
                      selected={selected === x.id}
                      first={i === 0}
                      last={i === b.columns.length - 1}
                      onSelect={() => select(x.id)}
                      onUp={() => shift(i, k, -1)}
                      onDown={() => shift(i, k, 1)}
                      arrows={['←', '→']}
                      arrowWords={['to the column before', 'to the column after']}
                    >
                      {itemSettings(x)}
                    </BlockRow>
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
            <button type="button" onClick={() => addInto(c.id)} className="mt-1.5 w-full rounded border border-dashed border-gray-300 bg-white py-1 text-xs text-gray-600 hover:border-gray-500 hover:text-gray-900">
              + Add to column {i + 1}
            </button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        {b.columns.length < MAX_COLUMNS && (
          <button type="button" onClick={() => preset([...spans, 1])} className="rounded-md border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50">
            + Column
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            const n = b.columns.reduce((a, c) => a + c.items.length, 0)
            if (!n || confirm(`Remove the row and the ${n} block${n === 1 ? '' : 's'} in it?`)) remove()
          }}
          className="text-xs text-red-700 hover:underline"
        >
          Remove the row from the page
        </button>
      </div>
      <p className="text-[11px] text-gray-500">To put a block already on the page (About, say) into a column, open it and use “Move into a column”.</p>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-xs text-gray-600">
      <span className="mb-0.5 block">{label}</span>
      {children}
    </label>
  )
}

const input = 'w-full rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900'

function Settings({
  b,
  sources,
  update,
  remove,
  pickSide,
  swap,
  sideLabel,
  targets,
  moveInto,
  moveOut,
  pickProject,
  copyProjects,
  moreProjects,
  copyCards,
  taken,
  previewLink,
}: {
  b: ColumnItem
  sources: Sources | null
  update: (patch: Partial<Block>) => void
  remove: () => void
  pickSide: () => void
  pickProject: (cardId: string) => void
  copyProjects: CardBlock[] | null
  moreProjects: CardBlock[]
  copyCards: Sources['copyCards'] | null
  taken: ReadonlySet<string>
  previewLink: PreviewLink
  swap: () => void
  sideLabel: (m: MediaRef) => string
  targets: { row: string; col: string; label: string }[]
  moveInto: (t: { row: string; col: string }) => void
  moveOut?: () => void
}) {
  const removeButton = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-100 pt-2">
      {targets.length > 0 && (
        <select
          className="max-w-full rounded-md border border-gray-300 px-1.5 py-0.5 text-xs"
          value=""
          aria-label="Move into a column"
          onChange={(e) => {
            const t = targets[Number(e.target.value)]
            if (t) moveInto(t)
          }}
        >
          <option value="">{moveOut ? 'Move to another column…' : 'Move into a column…'}</option>
          {targets.map((t, i) => (
            <option key={`${t.row}-${t.col}`} value={i}>
              {t.label}
            </option>
          ))}
        </select>
      )}
      {moveOut && (
        <button type="button" onClick={moveOut} className="text-xs underline">
          Out of the columns, onto the page
        </button>
      )}
      <button type="button" onClick={remove} className="text-xs text-red-700 hover:underline">
        Remove from the page
      </button>
    </div>
  )
  if (b.type === 'links') {
    const { id: _id, type: _type, ...set } = b
    return (
      <div className="space-y-2">
        <LinksEditor set={set} onChange={(next) => update(next as Partial<Block>)} />
        {removeButton}
      </div>
    )
  }
  if (b.type === 'card') {
    return (
      <div className="space-y-2">
        <CardFields b={b} update={(patch) => update(patch as Partial<Block>)} pickMedia={pickSide} mediaLabel={sideLabel} previewLink={previewLink} />
        {removeButton}
      </div>
    )
  }
  if (b.type === 'text') {
    const area = `${input} min-h-[7rem] font-mono text-[13px] leading-snug`
    return (
      <div className="space-y-2">
        <Field label="Heading (optional)">
          <input className={input} value={b.heading} onChange={(e) => update({ heading: e.target.value })} />
        </Field>
        <Field label="Heading (norsk, optional)">
          <input className={input} value={b.headingNo ?? ''} onChange={(e) => update({ headingNo: e.target.value })} />
        </Field>
        <Field label="Text">
          <textarea className={area} value={b.body} onChange={(e) => update({ body: e.target.value })} />
        </Field>
        <Field label="Text (norsk, optional)">
          <textarea className={area} value={b.bodyNo ?? ''} onChange={(e) => update({ bodyNo: e.target.value })} />
        </Field>
        <p className="text-[11px] text-gray-500">Markdown, as in a writing post: a blank line between paragraphs, **bold**, *italic*, [a link](https://…), - lists, ## a smaller heading.</p>
        {removeButton}
      </div>
    )
  }
  if (b.type === 'section') {
    const own = HAS_OWN_ART.includes(b.section as SectionId)
    return (
      <div className="space-y-2">
        <LookEditor look={b} onChange={(patch) => update(patch as Partial<Block>)} what={b.section} />
        {own ? (
          <p className="text-xs text-gray-500">{SECTION_LABEL[b.section]} has its drawing beside it already (the slot {b.section === 'hero' ? 'cc/hero' : 'cc/contact'} in Sketch).</p>
        ) : b.side ? (
          <>
            <p className="text-xs text-gray-600">
              Beside it: <b>{sideLabel(b.side.media)}</b>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Toggle
                options={[['left', 'Left'], ['right', 'Right']]}
                value={b.side.at}
                onChange={(at) => update({ side: { ...b.side!, at } } as Partial<Block>)}
                label="Side"
              />
              <button type="button" onClick={pickSide} className="text-xs underline">
                Change
              </button>
              <button type="button" onClick={() => update({ side: null } as Partial<Block>)} className="text-xs underline">
                No picture
              </button>
            </div>
          </>
        ) : (
          <button type="button" onClick={pickSide} className="rounded-md border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50">
            + Picture beside it (a pin or a drawing)
          </button>
        )}
        {LINK_SECTIONS.includes(b.section) && (
          <div className="rounded-md border border-gray-200 p-2">
            <Field label="Its links">
              <Toggle
                options={[['built-in', b.section === 'hero' ? 'Built-in (email, GitHub, CV)' : 'Built-in'], ['own', 'Your own']]}
                value={b.links ? 'own' : 'built-in'}
                onChange={(v) => update({ links: v === 'own' ? defaultLinks() : null } as Partial<Block>)}
                label="Its links"
              />
            </Field>
            {b.links && (
              <div className="mt-2">
                <LinksEditor set={b.links} onChange={(links) => update({ links } as Partial<Block>)} />
              </div>
            )}
          </div>
        )}
        {b.section === 'projects' && (
          <div className="rounded-md border border-gray-200 p-2">
            <Field label="Its projects">
              <Toggle
                options={[['copy', 'From the copy doc'], ['own', 'Your own list']]}
                value={b.projects ? 'own' : 'copy'}
                onChange={(v) => {
                  if (v === 'copy' && b.projects?.length && !confirm('Go back to the copy doc’s projects? The list you made here is dropped.')) return
                  update({ projects: v === 'own' ? seedProjects(copyProjects ?? [], taken) : null } as Partial<Block>)
                }}
                label="Its projects"
              />
            </Field>
            {b.projects && (
              <div className="mt-2">
                <CardsEditor cards={b.projects} onChange={(projects) => update({ projects } as Partial<Block>)} pickMedia={pickProject} mediaLabel={sideLabel} taken={taken} previewLink={previewLink} more={moreProjects} kind="project" />
              </div>
            )}
            {!b.projects && <p className="mt-1 text-[11px] text-gray-500">“Your own list” starts from the copy doc’s projects as they are now; then add, order and edit them here.</p>}
          </div>
        )}
        {CARD_SECTIONS.includes(b.section) && (
          <div className="rounded-md border border-gray-200 p-2">
            <Field label={b.section === 'freelance' ? 'Its columns' : 'Its items'}>
              <Toggle
                options={[['copy', 'From the copy doc'], ['own', 'Your own cards']]}
                value={b.cards ? 'own' : 'copy'}
                onChange={(v) => {
                  if (v === 'copy' && b.cards?.length && !confirm('Go back to the copy doc’s words? The cards you made here are dropped.')) return
                  update({ cards: v === 'own' ? seedProjects(copyCards?.[b.section as 'what-i-do' | 'freelance'] ?? [], taken) : null } as Partial<Block>)
                }}
                label="Its items"
              />
            </Field>
            {b.cards && (
              <div className="mt-2">
                <CardsEditor cards={b.cards} onChange={(cards) => update({ cards } as Partial<Block>)} pickMedia={pickProject} mediaLabel={sideLabel} taken={taken} previewLink={previewLink} more={[]} kind="plain" />
              </div>
            )}
            {!b.cards && <p className="mt-1 text-[11px] text-gray-500">“Your own cards” starts from what the section shows now; then each is a picture (a pin or a drawing), a title and words, dragged into order.</p>}
          </div>
        )}
        <p className="text-xs text-gray-500">
          {b.section === 'freelance' && b.cards ? 'Its headline comes' : (b.section === 'projects' && b.projects) || b.cards ? 'Its other words come' : 'Its words come'} from the site copy doc; edit them with Edit on the page.
        </p>
        {removeButton}
      </div>
    )
  }
  if (b.type === 'collection') {
    const board = sources?.boards.find((x) => x.id === b.boardId)
    return (
      <div className="space-y-2">
        <p className="text-xs text-gray-600">
          Board: <b>{board ? `${board.name} (${board.count} pins)` : sources ? 'gone from Porcupin' : '…'}</b>. Its pins are frozen as they are when you publish; NSFW pins are never shown.
        </p>
        <Field label="Title">
          <input className={input} value={b.title} onChange={(e) => update({ title: e.target.value })} />
        </Field>
        <Field label="Title (norsk, optional)">
          <input className={input} value={b.titleNo ?? ''} onChange={(e) => update({ titleNo: e.target.value })} />
        </Field>
        <Field label="Intro line (optional)">
          <input className={input} value={b.intro} onChange={(e) => update({ intro: e.target.value })} />
        </Field>
        <Field label="Intro (norsk, optional)">
          <input className={input} value={b.introNo ?? ''} onChange={(e) => update({ introNo: e.target.value })} />
        </Field>
        {removeButton}
      </div>
    )
  }
  return (
    <div className="space-y-2">
      <button type="button" onClick={swap} className="rounded-md border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50">
        {b.type === 'image' ? 'Another pin' : 'Another drawing'}
      </button>
      <Field label="Caption (optional)">
        <input className={input} value={b.caption} onChange={(e) => update({ caption: e.target.value })} />
      </Field>
      <Field label="Caption (norsk, optional)">
        <input className={input} value={b.captionNo ?? ''} onChange={(e) => update({ captionNo: e.target.value })} />
      </Field>
      <Field label="Alt text (what it shows, for screen readers)">
        <input className={input} value={b.alt} onChange={(e) => update({ alt: e.target.value })} />
      </Field>
      <Field label="Width">
        <Toggle<Width> options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['full', 'Full']]} value={b.width} onChange={(width) => update({ width })} label="Width" />
      </Field>
      {removeButton}
    </div>
  )
}

/** The built-in heading and note of each section, English and Norwegian: what an empty field leaves. */
const BUILT_IN: Record<SectionId, { heading: [string, string]; note?: [string, string] }> = {
  hero: { heading: ['', ''] },
  about: { heading: [ui.en.about, ui.no.about], note: [ui.en.aboutNote, ui.no.aboutNote] },
  'what-i-do': { heading: [ui.en.whatIDo, ui.no.whatIDo] },
  projects: { heading: [ui.en.projects, ui.no.projects], note: [ui.en.projectsNote, ui.no.projectsNote] },
  writing: { heading: [ui.en.writing, ui.no.writing], note: [ui.en.writingNote, ui.no.writingNote] },
  sketches: { heading: [ui.en.sketches, ui.no.sketches], note: [ui.en.sketchesNote, ui.no.sketchesNote] },
  freelance: { heading: [ui.en.freelance, ui.no.freelance] },
  contact: { heading: [ui.en.contact, ui.no.contact] },
}

const STYLE_OPTIONS: [SectionStyle, string][] = [
  ['plain', 'Plain'],
  ['soft', 'Soft wash'],
  ['inverse', 'Inverted'],
  ['orange', 'Orange'],
]

/**
 * A section's or a row's heading, note and style. A section's empty fields
 * leave its built-in words (shown greyed); a row with a heading is a section
 * of your own. Hero has no heading, only a style.
 */
function LookEditor({ look, onChange, what }: { look: Look; onChange: (patch: Partial<Look>) => void; what: SectionId | 'row' }) {
  const built = what === 'row' ? null : BUILT_IN[what]
  const swatch: Record<SectionStyle, string> = { plain: 'bg-white', soft: 'bg-stone-100', inverse: 'bg-neutral-900', orange: 'bg-[#e8502a]' }
  return (
    <div className="space-y-2 rounded-md border border-gray-200 p-2" data-testid="look">
      {what !== 'hero' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field label={what === 'row' ? 'Heading (makes it a section)' : 'Heading'}>
              <input className={input} value={look.heading ?? ''} placeholder={built?.heading[0] || 'none'} onChange={(e) => onChange({ heading: e.target.value })} />
            </Field>
            <Field label="Heading (norsk)">
              <input className={input} value={look.headingNo ?? ''} placeholder={built?.heading[1] || 'as the English'} onChange={(e) => onChange({ headingNo: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Handwritten note beside it">
              <input className={input} value={look.note ?? ''} placeholder={built?.note?.[0] || 'none'} onChange={(e) => onChange({ note: e.target.value })} />
            </Field>
            <Field label="Note (norsk)">
              <input className={input} value={look.noteNo ?? ''} placeholder={built?.note?.[1] || 'as the English'} onChange={(e) => onChange({ noteNo: e.target.value })} />
            </Field>
          </div>
        </>
      )}
      <div>
        <span className="mb-1 block text-xs text-gray-600">Style</span>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Style">
          {STYLE_OPTIONS.map(([v, text]) => {
            const on = (look.style ?? 'plain') === v
            return (
              <button
                key={v}
                type="button"
                onClick={() => onChange({ style: v === 'plain' ? undefined : v })}
                aria-pressed={on}
                className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs ${on ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-300 hover:border-gray-500'}`}
              >
                <span className={`h-3 w-3 rounded-full border border-gray-400 ${swatch[v]}`} />
                {text}
              </button>
            )
          })}
        </div>
        {look.style === 'inverse' && <p className="mt-1 text-[11px] text-gray-500">Dark on the light page, light on the dark one.</p>}
      </div>
    </div>
  )
}

/** A card's fields: its look, picture, words, small line and link. In Projects' own list, always the project look. */
function CardFields({
  b,
  update,
  pickMedia,
  mediaLabel,
  previewLink,
  fixedStyle,
}: {
  b: CardBlock
  update: (patch: Partial<CardBlock>) => void
  pickMedia: () => void
  mediaLabel: (m: MediaRef) => string
  previewLink: PreviewLink
  fixedStyle?: boolean
}) {
  const area = `${input} min-h-[5rem] font-mono text-[13px] leading-snug`
  const link = b.link ?? { href: '', text: '' }
  const setLink = (patch: Partial<typeof link>) => update({ link: { ...link, ...patch } })
  const [preview, setPreview] = useState<{ busy: boolean; note?: string; got?: Preview }>({ busy: false })
  const web = /^https?:\/\/\S+\.\S+/i.test(link.href.trim())
  /** Fills the fields still empty from what the page shows when shared; `replace` overwrites them too. */
  const apply = (p: Preview, replace: boolean) => {
    const patch: Partial<CardBlock> = {}
    const filled: string[] = []
    if (p.title && (replace || !b.title.trim())) {
      patch.title = p.title
      filled.push('title')
    }
    if (p.description && (replace || !b.body.trim())) {
      patch.body = p.description
      filled.push('words')
    }
    if (p.pinId && (replace || !b.media)) {
      patch.media = { kind: 'pin', pinId: p.pinId }
      patch.alt = p.title || p.host
      filled.push('picture')
    }
    if (replace || !link.text.trim()) {
      patch.link = { ...link, text: p.host }
      filled.push('link words')
    }
    update(patch)
    const missing = !p.pinId ? (p.imageError ? ` Its picture would not load (${p.imageError}).` : ' The page has no preview picture: add one with + Picture.') : ''
    return `${filled.length ? `Filled ${filled.join(', ')} from ${p.host}.` : 'Every field was filled already; nothing changed.'}${missing}`
  }
  const fill = async () => {
    setPreview({ busy: true })
    try {
      const got = await previewLink(link.href.trim())
      setPreview({ busy: false, note: apply(got, false), got })
    } catch (err) {
      setPreview({ busy: false, note: (err as Error).message })
    }
  }
  return (
    <>
      {!fixedStyle && (
        <Field label="Look">
          <Toggle<CardStyle>
            options={[['project', 'Project card'], ['plain', 'Plain (as What I do)'], ['feature', 'Featured']]}
            value={b.style}
            onChange={(style) => update(style === 'feature' ? { style, at: b.at ?? 'left' } : { style })}
            label="Look"
          />
        </Field>
      )}
      {b.media ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
          <span>
            Picture: <b>{mediaLabel(b.media)}</b>
          </span>
          <button type="button" onClick={pickMedia} className="underline">
            Change
          </button>
          <button type="button" onClick={() => update({ media: null })} className="underline">
            No picture
          </button>
        </div>
      ) : (
        <button type="button" onClick={pickMedia} className="rounded-md border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50">
          + Picture (a pin or a drawing)
        </button>
      )}
      {b.style === 'feature' && b.media && (
        <Field label="The picture goes">
          <Toggle options={[['left', 'Left'], ['right', 'Right']]} value={b.at ?? 'left'} onChange={(at) => update({ at })} label="Picture side" />
        </Field>
      )}
      {b.media && (
        <Field label="Alt text (what the picture shows)">
          <input className={input} value={b.alt} onChange={(e) => update({ alt: e.target.value })} />
        </Field>
      )}
      <Field label="Title">
        <input className={input} value={b.title} onChange={(e) => update({ title: e.target.value })} />
      </Field>
      <Field label="Title (norsk, optional)">
        <input className={input} value={b.titleNo ?? ''} onChange={(e) => update({ titleNo: e.target.value })} />
      </Field>
      <Field label={b.style === 'feature' ? 'The story (Markdown)' : 'Text (Markdown)'}>
        <textarea className={b.style === 'feature' ? `${area} min-h-[9rem]` : area} value={b.body} onChange={(e) => update({ body: e.target.value })} />
      </Field>
      <Field label="Text (norsk, optional)">
        <textarea className={area} value={b.bodyNo ?? ''} onChange={(e) => update({ bodyNo: e.target.value })} />
      </Field>
      <Field label="Small line under it (optional, e.g. Next.js · PostgreSQL)">
        <input className={input} value={b.meta} onChange={(e) => update({ meta: e.target.value })} />
      </Field>
      <Field label="Small line (norsk, optional)">
        <input className={input} value={b.metaNo ?? ''} onChange={(e) => update({ metaNo: e.target.value })} />
      </Field>
      <Field label="Link (https://…, mailto:…, /writing/<slug> for a post, or /starcade/)">
        <input className={input} value={link.href} placeholder="none" onChange={(e) => setLink({ href: e.target.value })} />
      </Field>
      {web && (
        <div className="rounded-md bg-gray-50 p-2 text-xs text-gray-600" data-testid="link-preview">
          <button type="button" onClick={fill} disabled={preview.busy} className="rounded-md border border-gray-300 bg-white px-2 py-1 hover:bg-gray-100 disabled:opacity-50">
            {preview.busy ? 'Reading the page…' : '↧ Fill from the link'}
          </button>
          <span className="ml-2">the title, words and picture the page shows when shared (only empty fields)</span>
          {preview.note && <p className="mt-1.5">{preview.note}</p>}
          {preview.got && (preview.got.title || preview.got.description) && (
            <button type="button" onClick={() => setPreview({ ...preview, note: apply(preview.got!, true) })} className="mt-1 underline">
              Use the page’s for every field
            </button>
          )}
        </div>
      )}
      {link.href && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Link words">
            <input className={input} value={link.text} placeholder="Read more" onChange={(e) => setLink({ text: e.target.value })} />
          </Field>
          <Field label="Link words (norsk)">
            <input className={input} value={link.textNo ?? ''} onChange={(e) => setLink({ textNo: e.target.value })} />
          </Field>
        </div>
      )}
      {b.style === 'project' && !link.href && (
        <label className="flex items-center gap-2 text-xs text-gray-600">
          <input type="checkbox" checked={b.soon} onChange={(e) => update({ soon: e.target.checked })} />
          Say “coming soon” while it has no link
        </label>
      )}
    </>
  )
}

/** The copy doc's projects as Projects' own list, each with an id not in use. */
function seedProjects(cards: CardBlock[], taken: ReadonlySet<string>): CardBlock[] {
  const ids = new Set(taken)
  return cards.map((c) => {
    const id = newBlockId('card', ids)
    ids.add(id)
    return { ...c, id }
  })
}

/** One card in a list: dragged by its handle, opened to edit. */
function CardRow({ c, i, count, open, setOpen, swap, remove, children }: { c: CardBlock; i: number; count: number; open: boolean; setOpen: () => void; swap: (j: number) => void; remove: () => void; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: c.id })
  const name = c.title || 'untitled'
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-md border bg-gray-50 ${open ? 'border-gray-900' : 'border-gray-200'} ${isDragging ? 'relative z-10 shadow-lg' : ''}`}
      data-testid="project-card"
    >
      <div className="flex items-center gap-1 px-2 py-1">
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Drag ${name}`} className="cursor-grab touch-none rounded px-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 active:cursor-grabbing">
          ⠿
        </button>
        <button type="button" onClick={setOpen} className="min-w-0 flex-1 truncate text-left text-sm" aria-expanded={open}>
          {i + 1}. {name}
          {c.media && <span className="ml-1 text-[11px] text-gray-500">· picture</span>}
          {c.style === 'project' && !c.link?.href && c.soon && <span className="ml-1 text-[11px] text-gray-500">· coming soon</span>}
        </button>
        <button type="button" onClick={() => swap(i - 1)} disabled={i === 0} aria-label={`Move ${name} earlier`} className="rounded px-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">
          ↑
        </button>
        <button type="button" onClick={() => swap(i + 1)} disabled={i === count - 1} aria-label={`Move ${name} later`} className="rounded px-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">
          ↓
        </button>
        <button type="button" onClick={() => confirm(`Remove ${c.title || 'this card'}?`) && remove()} aria-label={`Remove ${name}`} className="rounded px-1 text-gray-500 hover:bg-red-50 hover:text-red-700">
          ✕
        </button>
      </div>
      {open && <div className="space-y-2 border-t border-gray-200 bg-white p-2">{children}</div>}
    </li>
  )
}

/**
 * A section's own cards: Projects' (project cards) or What I do's and
 * Freelance's (plain: a picture, a title, words). Each dragged into order
 * (or moved with ↑ ↓), opened to edit, removed with ✕; "+" adds one.
 */
function CardsEditor({
  cards,
  onChange,
  pickMedia,
  mediaLabel,
  taken,
  previewLink,
  more,
  kind,
}: {
  cards: CardBlock[]
  onChange: (cards: CardBlock[]) => void
  pickMedia: (cardId: string) => void
  mediaLabel: (m: MediaRef) => string
  taken: ReadonlySet<string>
  previewLink: PreviewLink
  more: CardBlock[]
  kind: 'project' | 'plain'
}) {
  const [open, setOpen] = useState<string | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    const from = cards.findIndex((c) => c.id === e.active.id)
    const to = cards.findIndex((c) => c.id === e.over!.id)
    if (from >= 0 && to >= 0) onChange(arrayMove(cards, from, to))
  }
  const swap = (i: number, j: number) => {
    if (j < 0 || j >= cards.length) return
    onChange(arrayMove(cards, i, j))
  }
  const edit = (id: string, patch: Partial<CardBlock>) => onChange(cards.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  const freshId = () => newBlockId('card', new Set([...taken, ...cards.map((c) => c.id)]))
  return (
    <div className="space-y-2">
      <DndContext id={`cards-${kind}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          <ol className="space-y-1.5">
            {cards.map((c, i) => (
              <CardRow key={c.id} c={c} i={i} count={cards.length} open={open === c.id} setOpen={() => setOpen(open === c.id ? null : c.id)} swap={(j) => swap(i, j)} remove={() => onChange(cards.filter((x) => x.id !== c.id))}>
                <CardFields b={c} update={(patch) => edit(c.id, patch)} pickMedia={() => pickMedia(c.id)} mediaLabel={mediaLabel} previewLink={previewLink} fixedStyle />
              </CardRow>
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {cards.length < MAX_PROJECTS &&
        more
          .filter((m) => !cards.some((c) => c.title.trim().toLowerCase() === m.title.trim().toLowerCase()))
          .map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onChange([{ ...m, id: freshId() }, ...cards])}
              className="mr-2 rounded-md border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50"
              title="One of the site's built-in projects your copy doc doesn't list; it goes at the top"
            >
              + {m.title} (built in)
            </button>
          ))}
      {cards.length < MAX_PROJECTS && (
        <button
          type="button"
          onClick={() => {
            const id = freshId()
            onChange([...cards, { id, type: 'card', style: kind, alt: '', title: '', body: '', meta: '', soon: kind === 'project' }])
            setOpen(id)
          }}
          className="rounded-md border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50"
        >
          {kind === 'project' ? '+ Project' : '+ Card'}
        </button>
      )}
    </div>
  )
}

type Tab = 'sections' | 'pins' | 'drawings' | 'boards' | 'text' | 'card' | 'links' | 'columns'

function Picker({
  mode,
  site,
  sources,
  onReload,
  missingSections,
  only,
  inColumn,
  onClose,
  onPickSection,
  onPickText,
  onPickColumns,
  onPickOwnSection,
  onPickCard,
  onPickLinks,
  onPickPin,
  onPickDrawing,
  onPickBoard,
}: {
  mode: 'add' | 'side' | 'swap'
  site: string
  sources: Sources | null
  onReload: () => void
  missingSections: SectionId[]
  only: 'all' | 'media' | 'pins' | 'drawings'
  inColumn: boolean
  onClose: () => void
  onPickSection: (s: SectionId) => void
  onPickText: () => void
  onPickColumns: (spans: number[]) => void
  onPickOwnSection: () => void
  onPickCard: (style: CardStyle) => void
  onPickLinks: () => void
  onPickPin: (p: Sources['pins'][number]) => void
  onPickDrawing: (d: Sources['drawings'][number]) => void
  onPickBoard: (b: Sources['boards'][number]) => void
}) {
  const tabs: [Tab, string][] = (
    [
      ['pins', mode === 'add' ? 'Image' : 'Pin'],
      ['drawings', 'Drawing'],
      ['boards', 'Collection'],
      ['text', 'Text'],
      ['card', 'Card'],
      ['links', 'Links'],
      ['columns', 'Columns'],
      ['sections', 'Section'],
    ] as [Tab, string][]
  ).filter(([t]) => (only === 'all' ? !(inColumn && t === 'columns') : only === 'media' ? t === 'pins' || t === 'drawings' : t === only))
  const [tab, setTab] = useState<Tab>(tabs[0][0])
  const [q, setQ] = useState('')
  const [board, setBoard] = useState('')
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const hit = (s: string) => words.every((w) => s.toLowerCase().includes(w))
  const pins = (sources?.pins ?? []).filter((p) => (!board || p.boardIds.includes(board)) && hit(p.title)).slice(0, 200)
  const drawings = (sources?.drawings ?? []).filter((d) => hit(d.label))
  const boards = (sources?.boards ?? []).filter((b) => hit(b.name))
  const title = mode === 'add' ? (inColumn ? 'Add to the column' : 'Add a block') : mode === 'side' ? 'Pick a picture' : 'Pick another'
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[90dvh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-2xl" data-testid="picker">
        <div className="flex items-center gap-2 border-b border-gray-200 px-4 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="ml-auto rounded px-2 text-gray-500 hover:bg-gray-100" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-2">
          {tabs.length > 1 && <Toggle options={tabs} value={tab} onChange={(t) => (setTab(t), setQ(''))} label="Kind" />}
          {tab !== 'sections' && tab !== 'text' && tab !== 'columns' && tab !== 'card' && tab !== 'links' && (
            <input
              autoFocus
              className="min-w-[10rem] flex-1 rounded-md border border-gray-300 px-2 py-1 text-sm"
              placeholder={tab === 'pins' ? 'Search pins…' : tab === 'boards' ? 'Search boards…' : 'Search drawings…'}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          )}
          {tab === 'pins' && (
            <select className="rounded-md border border-gray-300 px-2 py-1 text-sm" value={board} onChange={(e) => setBoard(e.target.value)} aria-label="Board">
              <option value="">All pins</option>
              {(sources?.boards ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="min-h-[12rem] flex-1 overflow-y-auto p-4">
          {!sources ? (
            <p className="text-sm text-gray-500">Loading…</p>
          ) : tab === 'text' ? (
            <div className="space-y-2 text-sm text-gray-600">
              <p>A heading and words of its own, written in Markdown (as a writing post is), with a Norwegian form if you like.</p>
              <button type="button" onClick={onPickText} className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700">
                Add a text block
              </button>
            </div>
          ) : tab === 'links' ? (
            <div className="space-y-2 text-sm text-gray-600">
              <p>A row of links (email, GitHub, LinkedIn, itch.io, Bluesky, …), as buttons with words or as icons only. Hero and Contact can also swap their built-in buttons for your own: open the section and choose “Your own”.</p>
              <button type="button" onClick={onPickLinks} className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700">
                Add a row of links
              </button>
            </div>
          ) : tab === 'card' ? (
            <div className="space-y-3">
              <p className="text-sm text-gray-600">A picture (a pin or a drawing, optional), a title and words. For a grid of them, add a row of columns and a card in each.</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <button type="button" onClick={() => onPickCard('project')} className="rounded-md border border-gray-200 p-3 text-left hover:border-gray-900">
                  <span className="block rounded-lg border-2 border-gray-800 bg-stone-100 p-2">
                    <span className="block h-10 rounded bg-gray-300" />
                    <span className="mt-2 block h-2.5 w-2/3 rounded bg-gray-800" />
                    <span className="mt-1.5 block h-1.5 w-full rounded bg-gray-400" />
                    <span className="mt-1 block h-1.5 w-1/2 rounded bg-gray-300" />
                  </span>
                  <span className="mt-1.5 block text-sm font-medium">Project card</span>
                  <span className="block text-xs text-gray-500">Pencil border, a small stack line, a link or “coming soon”</span>
                </button>
                <button type="button" onClick={() => onPickCard('plain')} className="rounded-md border border-gray-200 p-3 text-left hover:border-gray-900">
                  <span className="block p-2">
                    <span className="block h-2.5 w-1/2 rounded bg-gray-800" />
                    <span className="mt-1 block h-1 w-8 rounded bg-orange-500" />
                    <span className="mt-2 block h-1.5 w-full rounded bg-gray-400" />
                    <span className="mt-1 block h-1.5 w-5/6 rounded bg-gray-400" />
                  </span>
                  <span className="mt-1.5 block text-sm font-medium">Plain</span>
                  <span className="block text-xs text-gray-500">As What I do’s items: a title with a stroke under it, then words (a picture above if you like)</span>
                </button>
                <button type="button" onClick={() => onPickCard('feature')} className="rounded-md border border-gray-200 p-3 text-left hover:border-gray-900">
                  <span className="flex gap-2 p-2">
                    <span className="block h-16 w-1/2 rounded bg-gray-300" />
                    <span className="block flex-1">
                      <span className="block h-3 w-3/4 rounded bg-gray-800" />
                      <span className="mt-2 block h-1.5 w-full rounded bg-gray-400" />
                      <span className="mt-1 block h-1.5 w-5/6 rounded bg-gray-400" />
                      <span className="mt-2 block h-3 w-1/2 rounded bg-gray-900" />
                    </span>
                  </span>
                  <span className="mt-1.5 block text-sm font-medium">Featured project</span>
                  <span className="block text-xs text-gray-500">A big picture beside the story, with a button: one project, told at length</span>
                </button>
              </div>
            </div>
          ) : tab === 'columns' ? (
            <div className="space-y-3">
              <p className="text-sm text-gray-600">A row of columns side by side, each as wide as its share. Add blocks to each column after, or move blocks on the page (About, say) into one.</p>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {PRESETS.map((p) => (
                  <li key={presetLabel(p)}>
                    <button type="button" onClick={() => onPickColumns(p)} className="group block w-full rounded-md border border-gray-200 p-2 text-left hover:border-gray-900">
                      <span className="flex h-12 gap-1">
                        {p.map((x, j) => (
                          <span key={j} className="h-full rounded bg-gray-200 group-hover:bg-gray-300" style={{ flex: x }} />
                        ))}
                      </span>
                      <span className="mt-1 block text-xs text-gray-600">{p.length === 1 ? 'One column' : p.map((x) => share(x, p)).join(' + ')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : tab === 'sections' ? (
            <div className="space-y-3">
              {!inColumn && (
                <div className="space-y-2 rounded-md border border-gray-200 p-3 text-sm text-gray-600">
                  <p>
                    <b className="text-gray-900">A section of your own</b>: a heading, a handwritten note and a style, and in it any blocks (text, cards, a featured project, pictures, links), in one column or several.
                  </p>
                  <button type="button" onClick={onPickOwnSection} className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700">
                    Add a section of your own
                  </button>
                </div>
              )}
              {missingSections.length ? (
                <>
                  <p className="text-xs text-gray-500">The site’s sections not on the page:</p>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {missingSections.map((s) => (
                      <li key={s}>
                        <button type="button" onClick={() => onPickSection(s)} className="w-full rounded-md border border-gray-200 px-3 py-2 text-left text-sm hover:border-gray-900">
                          {SECTION_LABEL[s]}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-xs text-gray-500">The site’s own sections are all on the page already.</p>
              )}
            </div>
          ) : tab === 'pins' ? (
            pins.length ? (
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {pins.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => onPickPin(p)} className="group block w-full text-left" title={p.title}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.thumb} alt="" loading="lazy" className="aspect-square w-full rounded-md object-cover ring-gray-900 group-hover:ring-2" />
                      <span className="mt-0.5 block truncate text-[11px] text-gray-600">{p.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gray-500">No pins match. NSFW pins are never offered.</p>
            )
          ) : tab === 'drawings' ? (
            <>
              {drawings.length ? (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {drawings.map((d) => (
                    <li key={refKey(d.ref)}>
                      <button type="button" onClick={() => onPickDrawing(d)} className="group block w-full text-left">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={d.thumb} alt="" loading="lazy" className="aspect-square w-full rounded-md bg-gray-50 object-contain ring-gray-900 group-hover:ring-2" />
                        <span className="mt-0.5 block truncate text-[11px] text-gray-600">
                          {d.label} · rev {d.rev}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-gray-500">No published drawings{q ? ' match' : ' yet'}.</p>
              )}
              <p className="mt-4 text-xs text-gray-500">
                Only published drawings can go on the page.{' '}
                <a href="/sketch" target="_blank" rel="noopener" className="underline">
                  Publish one in Sketch
                </a>{' '}
                (to a slot or the gallery), then{' '}
                <button type="button" onClick={onReload} className="underline">
                  look again
                </button>
                .
              </p>
            </>
          ) : boards.length ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {boards.map((b) => (
                <li key={b.id}>
                  <button type="button" onClick={() => onPickBoard(b)} className="group block w-full text-left">
                    {b.cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={b.cover} alt="" loading="lazy" className="aspect-video w-full rounded-md object-cover ring-gray-900 group-hover:ring-2" />
                    ) : (
                      <span className="flex aspect-video w-full items-center justify-center rounded-md bg-gray-100 text-xs text-gray-500">empty</span>
                    )}
                    <span className="mt-0.5 block truncate text-sm">{b.name}</span>
                    <span className="block text-[11px] text-gray-500">{b.count} pins</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">No boards{q ? ' match' : ''}. Make one in Porcupin.</p>
          )}
        </div>
        {mode === 'add' && <p className="border-t border-gray-100 px-4 py-2 text-[11px] text-gray-500">Pictures are frozen when you publish: moving or deleting a pin or board later does not change the page. ({site})</p>}
      </div>
    </div>
  )
}
