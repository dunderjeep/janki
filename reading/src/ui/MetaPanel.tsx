'use client'
/**
 * About the open document: find in it, where it came from and how far it was
 * read, its contents (headings to jump to), the links in it, how it looks,
 * and what to do with it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { DocumentView } from '../lib/store'

export type Theme = 'light' | 'sepia' | 'dark'
export type Prefs = { size: number; theme: Theme; font: 'serif' | 'sans'; wide: boolean }
export type Contents = { headings: { level: number; text: string }[]; links: { href: string; text: string }[] }

export const THEMES: Record<Theme, { bg: string; fg: string; muted: string; link: string; rule: string; hit: string; hitCurrent: string; label: string }> = {
  light: { bg: '#ffffff', fg: '#1f2328', muted: '#6b7280', link: '#1d4ed8', rule: '#e5e7eb', hit: '#fde68a', hitCurrent: '#f59e0b', label: 'Light' },
  sepia: { bg: '#f7f0e1', fg: '#3b3124', muted: '#7a6a55', link: '#8a4b0f', rule: '#e4d8bf', hit: '#f3d27a', hitCurrent: '#e0962a', label: 'Sepia' },
  dark: { bg: '#1b1a18', fg: '#e7e2d9', muted: '#9a948a', link: '#f0b45a', rule: '#3a3732', hit: '#6b5414', hitCurrent: '#b7791f', label: 'Dark' },
}

const SOURCE: Record<string, string> = { mail: 'Email', upload: 'File', paste: 'Pasted in' }
const KIND: Record<string, string> = { html: 'HTML', markdown: 'Markdown', text: 'Text', pdf: 'PDF' }
const btn = 'rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-amber-600 disabled:opacity-50'

export const minutes = (words: number) => (words ? `${Math.max(1, Math.round(words / 230))} min` : '')
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—')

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

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; label: string }) {
  return (
    <span role="group" aria-label={label} className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
      {options.map(([v, l]) => (
        <button key={v} onClick={() => onChange(v)} aria-pressed={value === v}
          className={`rounded-md px-2 py-0.5 text-xs ${value === v ? 'bg-gray-800 text-white' : 'text-gray-600 hover:text-gray-900'}`}>{l}</button>
      ))}
    </span>
  )
}

function Fact({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 py-0.5 text-xs">
      <dt className="text-gray-500">{k}</dt>
      <dd className="break-words text-gray-800">{children}</dd>
    </div>
  )
}

export default function MetaPanel({ doc, contents, find, setFind, hits, hit, onHit, onHeading, prefs, setPrefs, onRename, onFinish, onDelete, findBox }: {
  doc: DocumentView | null
  contents: Contents
  find: string
  setFind: (s: string) => void
  /** Matches of `find` in the document, and which one is current. */
  hits: number
  hit: number
  onHit: (i: number) => void
  onHeading: (i: number) => void
  prefs: Prefs
  setPrefs: (p: Partial<Prefs>) => void
  onRename: (title: string) => void
  onFinish: (finished: boolean) => void
  onDelete: () => void
  findBox: React.RefObject<HTMLInputElement | null>
}) {
  const [renaming, setRenaming] = useState(false)
  const title = useRef<HTMLInputElement>(null)
  useEffect(() => setRenaming(false), [doc?.id])
  if (!doc) return <p className="text-xs text-gray-400">Details of the open document show here.</p>
  const pdf = doc.kind === 'pdf'
  const step = (d: number) => hits && onHit((hit + d + hits) % hits)

  return (
    <div>
      <Section title="Find in this document">
        {pdf
          ? <p className="text-xs text-gray-500">Use the PDF viewer’s own search (Ctrl+F inside it).</p>
          : (
            <>
              <div className="flex items-center gap-1">
                <input ref={findBox} value={find} onChange={(e) => setFind(e.target.value)} placeholder="Words to find" aria-label="Find in this document"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1) }
                    if (e.key === 'Escape') { e.preventDefault(); setFind(''); e.currentTarget.blur() }
                  }}
                  className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500" />
                <button className={btn} disabled={!hits} onClick={() => step(-1)} aria-label="Previous match" title="Previous (Shift+Enter)">‹</button>
                <button className={btn} disabled={!hits} onClick={() => step(1)} aria-label="Next match" title="Next (Enter)">›</button>
              </div>
              {find.trim() && <p className="mt-1 text-[11px] text-gray-500" role="status">{hits ? `${hit + 1} of ${hits}` : 'Not in this document'}</p>}
            </>
          )}
      </Section>

      <Section title="About">
        {renaming
          ? (
            <form className="mb-1" onSubmit={(e) => { e.preventDefault(); const t = title.current?.value.trim(); if (t && t !== doc.title) onRename(t); setRenaming(false) }}>
              <input ref={title} defaultValue={doc.title} autoFocus aria-label="Title" onBlur={(e) => e.currentTarget.form?.requestSubmit()}
                className="w-full rounded border border-gray-300 px-1.5 py-0.5 text-sm" />
            </form>
          )
          : <p className="mb-1 cursor-text text-sm font-medium text-gray-900" title="Click to rename" onClick={() => setRenaming(true)}>{doc.title}</p>}
        <dl>
          {doc.byline && <Fact k={doc.source === 'mail' ? 'From' : 'By'}>{doc.byline}</Fact>}
          <Fact k="Came as">{SOURCE[doc.source] ?? doc.source}{doc.source !== 'mail' ? `, ${KIND[doc.kind]}` : ''}</Fact>
          {doc.source === 'upload' && doc.sourceRef && <Fact k="File">{doc.sourceRef}</Fact>}
          {doc.writtenAt && <Fact k={doc.source === 'mail' ? 'Sent' : 'Written'}>{when(doc.writtenAt)}</Fact>}
          {!pdf && <Fact k="Length">{doc.words.toLocaleString()} words · {minutes(doc.words)}</Fact>}
          <Fact k="Added">{when(doc.addedAt)}</Fact>
          {doc.filedIn && <Fact k="Filed in">▤ {doc.filedIn}</Fact>}
          <Fact k="Read">{doc.finishedAt ? `Finished ${when(doc.finishedAt)}` : pdf ? 'Not finished' : `${Math.round(doc.progress * 100)}%`}</Fact>
        </dl>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button className={btn} onClick={() => onFinish(!doc.finishedAt)} title="f">{doc.finishedAt ? 'Not finished' : '✓ Finished'}</button>
          {pdf && <a className={btn} href={`/api/reading/documents/${doc.id}/file`} target="_blank" rel="noopener">Open PDF in a tab</a>}
          <button className="rounded-lg px-2 py-1 text-xs text-gray-500 hover:bg-red-50 hover:text-red-700" onClick={onDelete}>Delete</button>
        </div>
      </Section>

      {!pdf && (
        <Section title="Contents" count={contents.headings.length}>
          {contents.headings.length === 0
            ? <p className="text-xs text-gray-400">No headings.</p>
            : (
              <ul className="space-y-0.5">
                {contents.headings.map((h, i) => (
                  <li key={i} style={{ paddingLeft: `${(h.level - Math.min(...contents.headings.map((x) => x.level))) * 0.75}rem` }}>
                    <button className="w-full truncate text-left text-xs text-gray-700 hover:text-amber-800 hover:underline" title={h.text} onClick={() => onHeading(i)}>{h.text}</button>
                  </li>
                ))}
              </ul>
            )}
        </Section>
      )}

      {!pdf && contents.links.length > 0 && (
        <Section title="Links" count={contents.links.length} open={false}>
          <ul className="space-y-1">
            {contents.links.map((l) => (
              <li key={l.href} className="text-xs">
                <a href={l.href} target="_blank" rel="noopener noreferrer" className="block truncate text-sky-800 hover:underline" title={l.href}>{l.text || l.href}</a>
                {l.text && l.text !== l.href && <span className="block truncate text-[10px] text-gray-400">{new URL(l.href).host}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {!pdf && (
        <Section title="Appearance">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <span className="w-12">Size</span>
              <button className={btn} onClick={() => setPrefs({ size: Math.max(13, prefs.size - 1) })} title="Smaller (-)">A−</button>
              <span className="tabular-nums">{prefs.size}px</span>
              <button className={btn} onClick={() => setPrefs({ size: Math.min(30, prefs.size + 1) })} title="Larger (=)">A+</button>
            </div>
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <span className="w-12">Font</span>
              <Seg label="Font" value={prefs.font} onChange={(font) => setPrefs({ font })} options={[['serif', <span key="s" className="font-serif">Serif</span>], ['sans', 'Sans']]} />
            </div>
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <span className="w-12">Colours</span>
              <Seg label="Colours" value={prefs.theme} onChange={(theme) => setPrefs({ theme })} options={(Object.keys(THEMES) as Theme[]).map((t) => [t, THEMES[t].label])} />
            </div>
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <span className="w-12">Lines</span>
              <Seg label="Line length" value={prefs.wide ? 'wide' : 'narrow'} onChange={(v) => setPrefs({ wide: v === 'wide' })} options={[['narrow', 'Narrow'], ['wide', 'Wide']]} />
            </div>
          </div>
        </Section>
      )}
    </div>
  )
}
