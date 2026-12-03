'use client'
/**
 * NaNoKingORamaThon: a word-count goal per book (50,000 words in 30 days by
 * default), today's words against the daily goal, a chart of the running total
 * against a straight line to the goal, and a leaderboard of public books.
 * Days are the writer's own calendar days.
 */
import { useCallback, useEffect, useState } from 'react'
import CelebrationOverlay from './CelebrationOverlay'
import { api } from './client'
import type { Book } from '../stores'

/** YYYY-MM-DD for a Date in this browser's time zone. */
function dayOf(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return dayOf(new Date(y, m - 1, d + n))
}
function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number)
  const [y2, m2, d2] = b.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = Math.max(0, Math.min(100, (value / (max || 1)) * 100))
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
        <span>{label}</span><span>{Math.round(pct)}%</span>
      </div>
      <div style={{ height: 10, background: '#eee', borderRadius: 6 }}>
        <div style={{ width: `${pct}%`, height: 10, background: '#4caf50', borderRadius: 6 }} />
      </div>
    </div>
  )
}

export default function NaNo() {
  const [title, setTitle] = useState('')
  const [goalWords, setGoalWords] = useState(50000)
  const [goalDays, setGoalDays] = useState(30)
  const [makePublic, setMakePublic] = useState(true)
  const [books, setBooks] = useState<Book[] | null>(null)
  const [board, setBoard] = useState<Array<{ name: string; total: number }>>([])
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [celebration, setCelebration] = useState<{ message: string; subtext: string } | null>(null)

  const load = useCallback(() => {
    api<{ books: Book[]; leaderboard: Array<{ name: string; total: number }> }>('nano')
      .then((r) => { setBooks(r.books); setBoard(r.leaderboard) })
      .catch((e) => setStatus(e.message))
  }, [])
  useEffect(load, [load])

  const createBook = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    try {
      await api('nano', { body: { title, targetTotal: goalWords, targetDays: goalDays, public: makePublic, startDate: dayOf(new Date()) } })
      setTitle('')
      setGoalWords(50000)
      setGoalDays(30)
      setStatus(null)
      load()
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err))
    }
  }

  const addWords = async (book: Book) => {
    const delta = parseInt(counts[book.id] ?? '', 10)
    if (!Number.isFinite(delta) || delta <= 0) return
    setBusyId(book.id)
    try {
      const res = await api<{ hitDailyGoal: boolean }>(`nano/${book.id}/words`, { body: { delta, day: dayOf(new Date()) } })
      if (res.hitDailyGoal) setCelebration({ message: 'Daily goal crushed!', subtext: `+${delta.toLocaleString()} words logged` })
      setCounts((s) => ({ ...s, [book.id]: '' }))
      setStatus(null)
      load()
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  const removeBook = async (book: Book) => {
    if (!confirm(`Delete "${book.title}" and its history?`)) return
    await api(`nano/${book.id}`, { method: 'DELETE' }).catch((e) => setStatus(e.message))
    load()
  }

  return (
    <div className="dj" style={{ maxWidth: 920, margin: '32px auto', padding: '0 16px' }}>
      {celebration && <CelebrationOverlay message={celebration.message} subtext={celebration.subtext} onClose={() => setCelebration(null)} />}
      <h1>NaNoKingORamaThon</h1>

      {status && <div className="dj-note" style={{ background: '#fee', borderColor: '#f88', color: '#600' }}>{status}</div>}

      <section style={{ marginTop: 24, padding: 16, border: '1px solid #ddd', borderRadius: 12 }}>
        <h3>Start a book</h3>
        <form onSubmit={createBook} style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', alignItems: 'end' }}>
          <label style={{ gridColumn: 'span 2', display: 'grid', gap: 4, fontSize: 13 }}>Title
            <input placeholder="Book title" value={title} onChange={(e) => setTitle(e.target.value)} style={{ padding: 8 }} />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>Words
            <input type="number" min="1" value={goalWords} onChange={(e) => setGoalWords(Number(e.target.value) || 0)} style={{ padding: 8 }} />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>Days
            <input type="number" min="1" value={goalDays} onChange={(e) => setGoalDays(Number(e.target.value) || 0)} style={{ padding: 8 }} />
          </label>
          <button type="submit">Add</button>
          <label style={{ gridColumn: '1 / -1', fontSize: 13 }}>
            <input type="checkbox" checked={makePublic} onChange={(e) => setMakePublic(e.target.checked)} /> Count this book on the public leaderboard
          </label>
        </form>
      </section>

      <section style={{ marginTop: 24 }}>
        {!books ? <p>Loading…</p> : books.length === 0 ? <p>No books yet.</p> : (
          <div style={{ display: 'grid', gap: 16 }}>
            {books.map((b) => (
              <BookCard key={b.id} book={b} value={counts[b.id] ?? ''} busy={busyId === b.id}
                onChange={(v) => setCounts((s) => ({ ...s, [b.id]: v }))} onAdd={() => addWords(b)} onDelete={() => removeBook(b)} />
            ))}
          </div>
        )}
      </section>

      {board.length > 0 && (
        <section style={{ marginTop: 32, padding: 16, border: '1px solid #ddd', borderRadius: 12 }}>
          <h3>Public leaderboard</h3>
          <ol>{board.map((r, i) => <li key={i}><b>{r.name}</b> — {r.total.toLocaleString()}</li>)}</ol>
        </section>
      )}
    </div>
  )
}

function BookCard({ book, value, busy, onChange, onAdd, onDelete }: {
  book: Book; value: string; busy: boolean; onChange: (v: string) => void; onAdd: () => void; onDelete: () => void
}) {
  const target = book.targetTotal
  const span = Math.max(1, book.targetDays)
  const today = dayOf(new Date())
  const byDay = new Map(book.days.map((d) => [d.day, d]))

  // The running total for each day of the challenge, carried forward over days with no writing.
  let last = 0
  const points = Array.from({ length: span }, (_, i) => {
    const day = addDays(book.startDate, i)
    const row = byDay.get(day)
    if (row) last = row.count
    const total = day > today ? null : day === today ? Math.max(last, book.currentCount) : last
    return { day, total, ideal: Math.round((target * (i + 1)) / span) }
  })

  const writtenToday = byDay.get(today)?.delta ?? 0
  const idx = Math.max(0, Math.min(daysBetween(book.startDate, today), span - 1))
  const aheadBehind = book.currentCount - points[idx].ideal

  return (
    <div style={{ border: '1px solid #eee', borderRadius: 12, padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 280px' }}>
          <h3 style={{ margin: 0 }}>{book.title}</h3>
          <div style={{ fontSize: 13, opacity: 0.85 }}>
            Total: <b>{book.currentCount.toLocaleString()}</b> / {target.toLocaleString()} &nbsp;•&nbsp;
            Today: <b>{writtenToday.toLocaleString()}</b> / {book.dailyGoal.toLocaleString()} &nbsp;•&nbsp;
            {aheadBehind >= 0
              ? <span style={{ color: '#2e7d32' }}>Ahead by {aheadBehind.toLocaleString()}</span>
              : <span style={{ color: '#c62828' }}>Behind by {Math.abs(aheadBehind).toLocaleString()}</span>}
          </div>
          <ProgressBar value={writtenToday} max={book.dailyGoal} label="Today" />
          <ProgressBar value={book.currentCount} max={target} label="Goal total" />
        </div>
        <form onSubmit={(e) => { e.preventDefault(); onAdd() }} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="number" min="1" placeholder="Words written today" value={value} onChange={(e) => onChange(e.target.value)} style={{ padding: 8, width: 180 }} disabled={busy} />
          <button disabled={busy || !value}>{busy ? 'Saving…' : 'Add'}</button>
          <button type="button" onClick={onDelete} title="Delete this book" style={{ color: '#b3261e' }}>Delete</button>
        </form>
      </div>
      <ProgressChart points={points} max={Math.max(target, book.currentCount)} />
    </div>
  )
}

/** The running total (solid) against a straight line to the goal (dashed). */
function ProgressChart({ points, max }: { points: Array<{ day: string; total: number | null; ideal: number }>; max: number }) {
  const W = 640, H = 220, L = 48, R = 12, T = 10, B = 26
  const x = (i: number) => L + (points.length === 1 ? 0 : (i * (W - L - R)) / (points.length - 1))
  const y = (v: number) => T + (H - T - B) * (1 - v / (max || 1))
  const line = (vals: Array<number | null>) => vals
    .map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ')
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f))
  const every = Math.max(1, Math.ceil(points.length / 8))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Words written against the goal" style={{ width: '100%', height: 'auto', marginTop: 16 }}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#e5e5e5" strokeDasharray="3 3" />
          <text x={L - 6} y={y(t) + 4} fontSize="11" textAnchor="end" fill="#666">{t.toLocaleString()}</text>
        </g>
      ))}
      {points.map((p, i) => (i % every === 0 || i === points.length - 1) && (
        <text key={p.day} x={x(i)} y={H - 6} fontSize="11" textAnchor="middle" fill="#666">{p.day.slice(5)}</text>
      ))}
      <polyline points={line(points.map((p) => p.ideal))} fill="none" stroke="#9e9e9e" strokeWidth="2" strokeDasharray="6 6" />
      <polyline points={line(points.map((p) => p.total))} fill="none" stroke="#1976d2" strokeWidth="2.5" />
      {points.map((p, i) => p.total !== null && (
        <circle key={p.day} cx={x(i)} cy={y(p.total)} r="6" fill="transparent"><title>{`${p.day}: ${p.total.toLocaleString()} words (goal line ${p.ideal.toLocaleString()})`}</title></circle>
      ))}
    </svg>
  )
}
