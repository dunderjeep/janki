'use client'
/**
 * Dude Reads (Books): a reading log of your own, shelf by shelf, in covers.
 *
 *   Reading · Want to read · Read (by year and month) · Dropped · All
 *
 * Add a book by searching the catalogues (Open Library, Nasjonalbiblioteket)
 * and picking its cover, or import a reading list you wrote by hand. Open a
 * book for its details and every time you read it: date, rating, notes.
 *
 * Keys: / search, a add a book, Esc close.
 */
import { useEffect, useMemo, useState } from 'react'
import type { BookSummary, BookView, Status } from '../store'
import AddBook from './AddBook'
import BookPanel from './BookPanel'
import ImportList from './ImportList'
import { api, btn, byline, Cover, field, FORMAT_LABEL, Modal, primary, Stars, STATUS_LABEL, whenRead } from './bits'

export type BooksAppProps = { books: BookSummary[]; canParse: boolean }

type Shelf = Status | 'all' | 'uncategorized'
const SHELVES: Shelf[] = ['reading', 'want', 'read', 'dropped', 'all', 'uncategorized']

/** Still to put right: no cover yet (which every book found in no catalogue lacks too). It leaves once it has one. */
const unsettled = (b: BookSummary) => !b.cover
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const shelfOf = (b: BookSummary): Status | null => b.latest?.status ?? null
const dateOf = (b: BookSummary) => b.latest?.finishedOn ?? b.latest?.startedOn ?? b.addedAt.slice(0, 10)

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)
}

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

function Card({ b, onOpen }: { b: BookSummary; onOpen: () => void }) {
  const r = b.latest
  return (
    <li>
      <button onClick={onOpen} className="group block w-full text-left">
        <Cover book={b} className="transition group-hover:-translate-y-0.5 group-hover:shadow-md" />
        <span className="mt-1.5 line-clamp-2 block text-[13px] font-medium leading-tight text-gray-900">{b.title}</span>
        <span className="line-clamp-1 block text-[11px] text-gray-500">{byline(b.authors)}</span>
        <span className="mt-0.5 flex items-center gap-1 text-[11px] text-gray-500">
          {r?.rating != null && <Stars value={r.rating} size="text-[11px]" />}
          {r?.format && r.format !== 'book' && <span className="truncate">{FORMAT_LABEL[r.format]}</span>}
          {b.reads.filter((x) => x.status === 'read').length > 1 && <span title="Read more than once">↻</span>}
          {b.source === 'manual' && !b.cover && <span className="text-amber-700" title="Found in no catalogue">typed in</span>}
        </span>
      </button>
    </li>
  )
}

const grid = 'grid grid-cols-3 gap-x-4 gap-y-5 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8'

export default function BooksApp({ books: initial, canParse }: BooksAppProps) {
  const [books, setBooks] = useState(initial)
  const [shelf, setShelf] = useState<Shelf>(() => (initial.some((b) => shelfOf(b) === 'reading') ? 'reading' : 'read'))
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [note, setNote] = useState('')

  const reload = async () => setBooks((await api<{ books: BookSummary[] }>('books')).books)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || open || adding || importing) return
      if (e.key === '/') { e.preventDefault(); document.getElementById('books-search')?.focus() }
      if (e.key === 'a') { e.preventDefault(); setAdding(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, adding, importing])

  const counts = useMemo(() => {
    const c: Record<Shelf, number> = { reading: 0, want: 0, read: 0, dropped: 0, all: books.length, uncategorized: 0 }
    for (const b of books) { const s = shelfOf(b); if (s) c[s]++; if (unsettled(b)) c.uncategorized++ }
    return c
  }, [books])

  const thisYear = new Date().getFullYear()
  const readThisYear = useMemo(() => books.reduce((n, b) => n + b.reads.filter((r) => r.status === 'read' && r.finishedOn?.startsWith(String(thisYear))).length, 0), [books, thisYear])

  const shown = useMemo(() => {
    const needle = fold(q.trim())
    let list = needle
      ? books.filter((b) => fold(`${b.title} ${b.subtitle} ${b.authors.join(' ')} ${b.series} ${b.reads.map((r) => r.notes).join(' ')}`).includes(needle))
      : books.filter((b) => shelf === 'all' || (shelf === 'uncategorized' ? unsettled(b) : shelfOf(b) === shelf))
    list = [...list].sort((a, b) => (shelf === 'want' && !needle ? b.addedAt.localeCompare(a.addedAt) : dateOf(b).localeCompare(dateOf(a)) || b.addedAt.localeCompare(a.addedAt)))
    return list
  }, [books, shelf, q])

  /** On Read: by year, then by month where the month is known. */
  const groups = useMemo(() => {
    if (shelf !== 'read' || q.trim()) return null
    const years = new Map<string, { label: string; months: Map<string, BookSummary[]> }>()
    for (const b of shown) {
      const r = b.latest!
      const y = r.finishedOn?.slice(0, 4) ?? 'When unknown'
      const m = r.finishedOn && r.precision !== 'year' ? r.finishedOn.slice(5, 7) : ''
      if (!years.has(y)) years.set(y, { label: y, months: new Map() })
      const months = years.get(y)!.months
      months.set(m, [...(months.get(m) ?? []), b])
    }
    return [...years.values()]
  }, [shown, shelf, q])

  const changed = (v: BookView) => setBooks((bs) => {
    const { description: _d, language: _l, subjects: _s, sourceRef: _r, ...summary } = v
    return bs.some((b) => b.id === v.id) ? bs.map((b) => (b.id === v.id ? summary : b)) : [summary, ...bs]
  })

  return (
    <div className="mx-auto max-w-7xl px-4 py-5">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Dude Reads</h1>
        <a href="/reading" className="text-xs text-gray-500 underline hover:text-gray-800">Reading list</a>
        <span className="text-xs text-gray-500">{readThisYear} read in {thisYear}</span>
        <span className="ml-auto flex flex-wrap gap-2">
          <button className={btn} onClick={() => setImporting(true)}>Import a list…</button>
          <button className={primary} onClick={() => setAdding(true)}>+ Add a book</button>
        </span>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <span role="group" aria-label="Shelf" className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-0.5">
          {SHELVES.map((s) => (
            <button key={s} onClick={() => { setShelf(s); setQ('') }} aria-pressed={shelf === s && !q}
              className={`rounded-md px-2.5 py-1 text-xs ${shelf === s && !q ? 'bg-gray-800 text-white' : 'text-gray-600 hover:text-gray-900'}`}>
              {s === 'all' ? 'All' : s === 'uncategorized' ? 'Uncategorized' : STATUS_LABEL[s]}{counts[s] ? ` ${counts[s]}` : ''}
            </button>
          ))}
        </span>
        <input id="books-search" className={`${field} max-w-xs`} placeholder="Search your books and notes  /" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur() } }} />
        {note && <span className="text-xs text-emerald-700">{note}</span>}
      </div>
      {shelf === 'uncategorized' && !q && shown.length > 0 && (
        <p className="-mt-3 mb-4 text-xs text-gray-500">No cover yet; the ones marked “typed in” were found in no catalogue. Open one and use Find another, Upload, or paste a picture: it leaves this tab once it has a cover.</p>
      )}

      {shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 p-10 text-center text-sm text-gray-500">
          {q ? `No book matches “${q}”.` : books.length === 0
            ? <>No books yet. <button className="underline" onClick={() => setAdding(true)}>Add one</button>, or <button className="underline" onClick={() => setImporting(true)}>import the list you keep</button>.</>
            : shelf === 'uncategorized' ? 'Nothing to put right: every book has a catalogue match and a cover.' : `Nothing on ${STATUS_LABEL[shelf as Status] ?? 'this shelf'}.`}
        </div>
      ) : groups ? (
        <div className="space-y-8">
          {groups.map((y) => (
            <section key={y.label}>
              <h2 className="mb-3 border-b border-gray-200 pb-1 text-lg font-semibold text-gray-900">
                {y.label} <span className="text-sm font-normal text-gray-500">{[...y.months.values()].reduce((n, l) => n + l.length, 0)} books</span>
              </h2>
              <div className="space-y-5">
                {[...y.months.entries()].map(([m, list]) => (
                  <div key={m}>
                    {(m || y.months.size > 1) && <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">{m ? MONTHS[Number(m) - 1] : 'Month unknown'} · {list.length}</h3>}
                    <ul className={grid}>{list.map((b) => <Card key={b.id} b={b} onOpen={() => setOpen(b.id)} />)}</ul>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <ul className={grid}>
          {shown.map((b) => <Card key={b.id} b={b} onOpen={() => setOpen(b.id)} />)}
        </ul>
      )}

      {shelf === 'reading' && !q && shown.length > 0 && (
        <p className="mt-6 text-xs text-gray-500">
          Started {shown.map((b) => b.latest?.startedOn ? `${b.title} ${whenRead(b.latest.startedOn, 'day')}` : null).filter(Boolean).join(' · ')}
        </p>
      )}

      {open && <BookPanel id={open} onClose={() => setOpen(null)} onChanged={changed}
        onRemoved={(id) => { setOpen(null); setBooks((bs) => bs.filter((b) => b.id !== id)) }} />}

      {adding && (
        <Modal title="Add a book" onClose={() => setAdding(false)} wide>
          <AddBook onCancel={() => setAdding(false)} onAdded={({ book, existed }) => {
            setAdding(false); changed(book)
            const s = book.latest?.status
            if (s) setShelf(s)
            setNote(existed ? `“${book.title}” was already here: the read is added to it.` : `Added “${book.title}”.`)
          }} />
        </Modal>
      )}

      {importing && (
        <Modal title="Import a reading list" onClose={() => { setImporting(false); reload().catch(() => undefined) }} wide>
          <ImportList canParse={canParse} onCancel={() => { setImporting(false); reload().catch(() => undefined) }}
            onDone={(n) => { setNote(`Imported ${n} books.`); setShelf('read'); reload().catch(() => undefined) }} />
        </Modal>
      )}
    </div>
  )
}
