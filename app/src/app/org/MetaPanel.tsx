'use client'

/**
 * About the note in the active pane: what links to it, what it links to, its
 * headings, tags and properties. Connections open beside; a heading jumps there.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { ago, getJson, type Target } from './shared'

type Place = { rkey: string; idx: number; path: string | null; noteTitle: string; title: string }
type Meta = {
  rkey: string
  path: string | null
  title: string
  tags: string[]
  properties: { key: string; value: string }[]
  createdAt: string
  updatedAt: string
  outline: { idx: number; level: number; title: string; todo: string | null; orgId: string | null; tags: string[] }[]
  links: (Partial<Place> & { orgId: string; description: string | null; label: string | null; count: number; resolved: boolean })[]
  backlinks: (Place & { description: string | null; label: string | null; to: string })[]
}

const strip = (s: string) => s.replace(/\[\[(?:[^\]]+)\](?:\[([^\]]*)\])?\]/g, (_m, d) => d ?? '…')

function Section({ title, count, children, open = true }: { title: string; count?: number; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group border-b border-gray-100 py-2 last:border-0">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-gray-500">
        <span className="inline-block w-3 text-gray-400 group-open:rotate-90">▸</span>
        {title}
        {count !== undefined && <span className="ml-auto font-normal tabular-nums text-gray-400">{count}</span>}
      </summary>
      <div className="mt-1.5">{children}</div>
    </details>
  )
}

export default function MetaPanel({ rkey, refreshKey, onOpen, onJump, label }: {
  rkey: string | null
  /** Changes after each save, to read again. */
  refreshKey: number
  onOpen: (t: Target) => void
  onJump: (idx: number) => void
  /** Which pane this describes, when two are open. */
  label?: string
}) {
  const [meta, setMeta] = useState<Meta | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!rkey) { setMeta(null); return }
    let live = true
    setError('')
    getJson<Meta>(`/api/notes/files/${rkey}/meta`)
      .then((m) => live && setMeta(m))
      .catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [rkey, refreshKey])

  if (!rkey) return <p className="px-1 text-sm text-gray-400">No note open.</p>
  if (error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>
  if (!meta || meta.rkey !== rkey) return <p className="px-1 text-sm text-gray-400">Reading…</p>

  const item = 'block w-full rounded px-1.5 py-1 text-left text-sm hover:bg-gray-100'
  const id = meta.properties.find((p) => p.key.toUpperCase() === 'ID')?.value
  const props = meta.properties.filter((p) => p.key.toUpperCase() !== 'ID')

  return (
    <div className="text-sm">
      {label && <div className="mb-1 text-[11px] uppercase tracking-wide text-sky-700">{label}</div>}
      <div className="pb-2">
        <div className="font-semibold text-gray-900">{meta.title}</div>
        <div className="mt-0.5 break-all text-[11px] text-gray-400">{meta.path}</div>
        {meta.tags.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {meta.tags.map((t) => <span key={t} className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-600">{t}</span>)}
          </div>
        )}
        <div className="mt-1.5 text-[11px] text-gray-500">
          Edited {ago(meta.updatedAt)} ago · made {new Date(meta.createdAt).toLocaleDateString('sv-SE')}
          {!id && <span className="block text-amber-700">No :ID:, so nothing can link to the note as a whole.</span>}
        </div>
      </div>

      <Section title="Linked from" count={meta.backlinks.length}>
        {meta.backlinks.length === 0 && <p className="px-1.5 text-xs text-gray-400">Nothing links here yet.</p>}
        <ul>
          {meta.backlinks.map((b) => (
            <li key={`${b.rkey}:${b.idx}:${b.to}`}>
              <button className={item} onClick={() => onOpen({ rkey: b.rkey, idx: b.idx, n: Date.now() })} title={b.path ?? undefined}>
                <span className="block truncate text-gray-800">{b.noteTitle}</span>
                {(b.idx > 0 || b.to !== meta.title || b.label) && (
                  <span className="block truncate text-[11px] text-gray-400">
                    {b.label && <span className="text-gray-600">{b.label} · </span>}
                    {b.idx > 0 && strip(b.title)}
                    {b.to !== meta.title && <> → {strip(b.to)}</>}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Links to" count={meta.links.length}>
        {meta.links.length === 0 && <p className="px-1.5 text-xs text-gray-400">No links out. Ctrl+K adds one.</p>}
        <ul>
          {meta.links.map((l) => (
            <li key={l.orgId}>
              {l.resolved ? (
                <button className={item} onClick={() => onOpen({ rkey: l.rkey!, idx: l.idx, n: Date.now() })} title={l.path ?? undefined}>
                  <span className="block truncate text-gray-800">{l.title}{l.count > 1 && <span className="text-gray-400"> ×{l.count}</span>}</span>
                  {(l.label || (l.idx ?? 0) > 0) && (
                    <span className="block truncate text-[11px] text-gray-400">
                      {l.label && <span className="text-gray-600">{l.label} · </span>}
                      {(l.idx ?? 0) > 0 && <>in {l.noteTitle}</>}
                    </span>
                  )}
                </button>
              ) : (
                <span className={`${item} cursor-default text-gray-400 hover:bg-transparent`} title={`id:${l.orgId}`}>
                  {l.description ?? l.orgId} <span className="text-[11px]">(missing)</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Headings" count={meta.outline.length} open={meta.outline.length <= 40}>
        {meta.outline.length === 0 && <p className="px-1.5 text-xs text-gray-400">No headings.</p>}
        <ul>
          {meta.outline.map((h) => (
            <li key={h.idx}>
              <button className="block w-full truncate rounded py-0.5 pr-1 text-left text-[13px] text-gray-700 hover:bg-gray-100"
                style={{ paddingLeft: `${0.375 + (h.level - 1) * 0.75}rem` }} onClick={() => onJump(h.idx)}>
                {h.todo && <span className={`mr-1 text-[10px] font-semibold ${/DONE|CANCELLED/.test(h.todo) ? 'text-green-700' : 'text-red-700'}`}>{h.todo}</span>}
                {strip(h.title)}
                {h.orgId && <span className="ml-1 text-[10px] text-sky-600" title="Has an ID: linkable">◆</span>}
              </button>
            </li>
          ))}
        </ul>
      </Section>

      {(props.length > 0 || id) && (
        <Section title="Properties" count={meta.properties.length} open={false}>
          <dl className="space-y-1 px-1.5 text-xs">
            {meta.properties.map((p) => (
              <div key={p.key}>
                <dt className="font-mono text-gray-500">{p.key}</dt>
                <dd className="break-all text-gray-800">{p.value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
    </div>
  )
}
