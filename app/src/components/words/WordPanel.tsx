'use client'

/**
 * Tilfeldig: the day's random word, the words before it, and juxtapositions
 * of two or three of them to set the mind going sideways.
 *
 * The word is fetched from randomword.com the first time a day is opened and
 * kept in random.org. "→ daily" writes a word, or a juxtaposition, under the
 * daily's tilfeldig heading.
 */
import { useCallback, useEffect, useState } from 'react'
import { foldMark, useFolded } from '@/components/useFolded'
import type { Word, Words } from '@/lib/words'

const pick = <T,>(xs: T[], n: number, keep: T[] = []): T[] => {
  const pool = xs.filter((x) => !keep.includes(x))
  const out = [...keep]
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
  return out
}

const short = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export default function WordPanel({ date, onChanged, compact = false }: {
  date: string
  /** After something was written into the daily. */
  onChanged?: () => void
  /** Just today's word, folded history. */
  compact?: boolean
}) {
  const [w, setW] = useState<Words | null>(null)
  const [open, toggle] = useFolded('daily:word')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')
  const [jux, setJux] = useState<Word[]>([])
  const [size, setSize] = useState(3)
  const [withToday, setWithToday] = useState(true)
  const [shown, setShown] = useState(compact ? 0 : 7)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/words?date=${date}`)
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? 'Could not read the words')
      setW(body)
      setError(body.error ? `No new word today: ${body.error}` : '')
    } catch (e) { setError((e as Error).message) }
  }, [date])
  useEffect(() => { void load() }, [load])

  const shuffle = useCallback((n = size, today = withToday) => {
    if (!w) return
    const keep = today && w.today.length ? [w.today[w.today.length - 1]] : []
    setJux(pick(w.all, n, keep))
  }, [w, size, withToday])
  useEffect(() => { if (w && !jux.length) shuffle() }, [w, jux.length, shuffle])

  const post = async (url: string, body: unknown) => {
    setBusy(true); setSaid('')
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Something went wrong')
      return json
    } catch (e) { setError((e as Error).message); return null } finally { setBusy(false) }
  }
  const another = async () => { const r = await post('/api/words/another', { date }); if (r) { setW(r); setError('') } }
  const toDaily = async (words: Word[]) => {
    if (await post('/api/words/daily', { date, words })) { setSaid('In the daily, under tilfeldig.'); onChanged?.() }
  }

  const today = w?.today ?? []
  const before = (w?.all ?? []).filter((x) => x.date && x.date !== date)
  const undated = (w?.all ?? []).filter((x) => !x.date).length
  const btn = 'rounded px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40'

  return (
    <section className="rounded-xl border border-gray-200 bg-white px-4 py-3">
      <div className="flex items-baseline gap-2">
        <button onClick={toggle} aria-expanded={open} className="flex min-w-0 flex-1 items-baseline gap-1.5 text-left">
          <span aria-hidden className="w-3 text-xs text-gray-400">{foldMark(open)}</span>
          <h2 className="text-sm font-semibold text-gray-900">Tilfeldig</h2>
          <span className="min-w-0 truncate text-xs text-gray-400">{open ? 'a random word a day' : today.map((t) => t.word).join(', ')}</span>
        </button>
        <span className={`ml-auto flex shrink-0 gap-1 whitespace-nowrap ${open ? '' : 'hidden'}`}>
          <button className={btn} disabled={busy} onClick={() => void another()} title="Fetch one more word for today">Another word</button>
        </span>
      </div>
      {open && (<>
      {error && <p className="mt-1 text-xs text-amber-800">{error}</p>}
      {!w && !error && <p className="py-2 text-xs text-gray-400">Fetching today&apos;s word…</p>}

      {today.map((t) => (
        <div key={t.word} className="mt-2 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-serif text-2xl font-semibold leading-tight text-gray-900">{t.word}</p>
            {t.definition && <p className="text-sm text-gray-600">{t.definition}</p>}
          </div>
          <button className={btn} disabled={busy} onClick={() => void toDaily([t])} title="Write it under tilfeldig in the daily">→ daily</button>
        </div>
      ))}

      {w && w.all.length > 1 && (
        <div className="mt-3 rounded-lg bg-amber-50/60 px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-xs font-medium text-amber-900">Juxtapose</span>
            <span className="flex text-xs" role="group" aria-label="How many words">
              {[2, 3].map((n) => (
                <button key={n} onClick={() => { setSize(n); shuffle(n) }}
                  className={`rounded px-1.5 ${size === n ? 'bg-amber-200 text-amber-950' : 'text-amber-800 hover:bg-amber-100'}`}>{n}</button>
              ))}
            </span>
            {today.length > 0 && (
              <label className="flex items-center gap-1 text-xs text-amber-900">
                <input type="checkbox" checked={withToday} onChange={(e) => { setWithToday(e.target.checked); shuffle(size, e.target.checked) }} />
                with today&apos;s
              </label>
            )}
            <span className="ml-auto flex gap-1">
              <button className={btn} onClick={() => shuffle()}>Shuffle</button>
              <button className={btn} disabled={busy || !jux.length} onClick={() => void toDaily(jux)}>→ daily</button>
            </span>
          </div>
          <div className="mt-1.5 grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(1, jux.length)}, minmax(0, 1fr))` }}>
            {jux.map((x, i) => (
              <div key={`${x.word}${i}`} className="min-w-0">
                <p className="truncate font-serif text-base font-semibold text-gray-900" title={x.word}>
                  {i > 0 && <span className="mr-1 font-sans text-sm font-normal text-amber-700">×</span>}{x.word}
                </p>
                <p className="line-clamp-3 text-[11px] leading-snug text-gray-600">{x.definition || '—'}</p>
                {x.date && <p className="text-[10px] text-gray-400">{short(x.date)}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {said && <p className="mt-2 text-xs text-emerald-700" role="status">{said}</p>}

      {w && (before.length > 0 || undated > 0) && (
        <div className="mt-3">
          <p className="text-xs text-gray-500">
            Before today: {before.length} dated{undated ? `, ${undated} collected earlier` : ''}
            {shown < before.length && (
              <button className="ml-2 text-sky-800 hover:underline" onClick={() => setShown((s) => s + 14)}>{shown ? 'more' : 'show'}</button>
            )}
            {shown > 0 && <button className="ml-2 text-gray-400 hover:underline" onClick={() => setShown(0)}>hide</button>}
          </p>
          {shown > 0 && (
            <ol className="mt-1 space-y-0.5">
              {before.slice(0, shown).map((x) => (
                <li key={`${x.date}${x.word}`} className="flex gap-2 text-xs">
                  <span className="w-12 shrink-0 tabular-nums text-gray-400">{short(x.date!)}</span>
                  <span className="font-medium text-gray-900">{x.word}</span>
                  <span className="min-w-0 truncate text-gray-500">{x.definition}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
      </>)}
    </section>
  )
}
