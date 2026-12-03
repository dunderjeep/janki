'use client'
/**
 * Finding songs you only know by name, from Deezer and the iTunes Store:
 *
 *   Search    an artist, a song, or both: every hit plays a 30-second
 *             preview straight away.
 *   A list    the names you have been meaning to hear, one per line ("Artist -
 *             Song", "Song by Artist", or just an artist): the best match of
 *             each is picked, and you can choose another.
 *
 * Kept songs go on "To listen". When you find the whole song (the YouTube and
 * Spotify buttons search for it), paste its link on the track to play that
 * instead of the preview.
 */
import { useState } from 'react'
import { player } from '../player/engine'
import { Art } from '../player/Panel'
import { api, btn, dur, field, findOn, msg, previewItem, primary, TO_LISTEN, type Candidate, type TrackView } from './bits'

const key = (c: Candidate) => `${c.kind}:${c.ref}`

function Hit({ c, kept, onKeep, picked, onPick }: { c: Candidate; kept: boolean; onKeep?: () => void; picked?: boolean; onPick?: () => void }) {
  const on = findOn(c)
  return (
    <li className={`flex items-center gap-2 rounded-lg px-1.5 py-1 ${picked ? 'bg-amber-50 ring-1 ring-amber-200' : 'hover:bg-gray-50'}`}>
      {onPick && <input type="radio" checked={!!picked} onChange={onPick} aria-label={`Pick ${c.title}`} className="accent-amber-700" />}
      <button className="relative shrink-0" title="Play the preview" onClick={() => player.playNow(previewItem(c))}>
        <Art src={c.artUrl} title={c.title} className="w-10" />
        <span className="absolute inset-0 flex items-center justify-center rounded-md bg-black/30 text-white opacity-0 hover:opacity-100">▶</span>
      </button>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm text-gray-900">{c.title}</div>
        <div className="truncate text-xs text-gray-500">{[c.artist, c.album, dur(c.duration)].filter(Boolean).join(' · ')}</div>
      </div>
      <a href={on.youtube} target="_blank" rel="noreferrer" className="text-[11px] text-red-700 hover:underline" title="Look for the whole song on YouTube">YouTube</a>
      <a href={on.spotify} target="_blank" rel="noreferrer" className="text-[11px] text-emerald-700 hover:underline" title="Look for it on Spotify">Spotify</a>
      {onKeep && (kept ? <span className="w-16 text-right text-[11px] text-emerald-700">kept</span>
        : <button className={`${btn} w-16`} onClick={onKeep} title={`Keep it on “${TO_LISTEN}”`}>Keep</button>)}
    </li>
  )
}

export default function FindSongs({ onAdded, onClose }: { onAdded: (t: TrackView) => void; onClose: () => void }) {
  const [tab, setTab] = useState<'search' | 'list'>('search')
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Candidate[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [kept, setKept] = useState<Set<string>>(new Set())
  const [text, setText] = useState('')
  const [lines, setLines] = useState<{ line: string; matches: Candidate[] }[] | null>(null)
  const [pick, setPick] = useState<Record<string, number>>({})

  const keep = async (c: Candidate) => {
    const t = await api<TrackView>('tracks/link', 'POST', { candidate: c, tags: [TO_LISTEN] })
    setKept((k) => new Set(k).add(key(c)))
    onAdded(t)
  }

  const search = async () => {
    if (!q.trim()) return
    setBusy(true); setError('')
    try { setResults((await api<{ results: Candidate[] }>(`search?${new URLSearchParams({ q })}`)).results) } catch (e) { setError(msg(e)) }
    setBusy(false)
  }

  const lookList = async () => {
    setBusy(true); setError('')
    try {
      const r = await api<{ lines: { line: string; matches: Candidate[] }[] }>('search/list', 'POST', { text })
      setLines(r.lines)
      setPick(Object.fromEntries(r.lines.map((l) => [l.line, 0])))
    } catch (e) { setError(msg(e)) }
    setBusy(false)
  }

  const chosen = (lines ?? []).map((l) => (pick[l.line] >= 0 ? l.matches[pick[l.line]] : undefined)).filter((c): c is Candidate => !!c && !kept.has(key(c)))

  return (
    <div className="space-y-4">
      <div role="tablist" className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
        <button role="tab" aria-selected={tab === 'search'} onClick={() => setTab('search')} className={`rounded-md px-3 py-1 text-xs ${tab === 'search' ? 'bg-gray-800 text-white' : 'text-gray-600'}`}>Search</button>
        <button role="tab" aria-selected={tab === 'list'} onClick={() => setTab('list')} className={`rounded-md px-3 py-1 text-xs ${tab === 'list' ? 'bg-gray-800 text-white' : 'text-gray-600'}`}>A list to look up</button>
      </div>
      {error && <p className="text-xs text-red-700">{error}</p>}

      {tab === 'search' && (
        <div className="space-y-3">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search() }}>
            <input autoFocus className={field} value={q} onChange={(e) => setQ(e.target.value)} placeholder="An artist, a song, or both: Cezinando, Kaizers Orchestra Hjerteknuser…" />
            <button className={primary} disabled={busy || !q.trim()}>{busy ? '…' : 'Find'}</button>
          </form>
          {results && (results.length === 0 ? <p className="text-sm text-gray-500">Nothing found for “{q}”.</p> : (
            <ul className="max-h-[55vh] space-y-0.5 overflow-y-auto">
              {results.map((c) => <Hit key={key(c)} c={c} kept={kept.has(key(c))} onKeep={() => keep(c).catch((e) => setError(msg(e)))} />)}
            </ul>
          ))}
          <p className="text-[11px] text-gray-400">Previews are 30 seconds, from Deezer and the iTunes Store. Kept songs wait on “{TO_LISTEN}”; paste a YouTube or Spotify link on one later for the whole song.</p>
        </div>
      )}

      {tab === 'list' && (
        <div className="space-y-3">
          {!lines ? (
            <>
              <textarea className={`${field} h-48 text-sm`} value={text} onChange={(e) => setText(e.target.value)}
                placeholder={'One per line, as you wrote them down:\nKaizers Orchestra - Hjerteknuser\nKarpe\nStrangers by Sigrid\nCezinando – Håper du har plass'} />
              <div className="flex justify-end"><button className={primary} disabled={busy || !text.trim()} onClick={lookList}>{busy ? 'Looking them up…' : 'Look them up'}</button></div>
            </>
          ) : (
            <>
              <ul className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
                {lines.map((l) => (
                  <li key={l.line}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-medium text-gray-700">{l.line}</span>
                      {l.matches.length > 0 && (
                        <button className="text-gray-400 underline hover:text-gray-700" onClick={() => setPick((p) => ({ ...p, [l.line]: p[l.line] === -1 ? 0 : -1 }))}>
                          {pick[l.line] === -1 ? 'keep one' : 'skip this'}
                        </button>
                      )}
                    </div>
                    {l.matches.length === 0 ? <p className="text-xs text-gray-500">Nothing found. Try it in Search with fewer words.</p> : (
                      <ul className={`space-y-0.5 ${pick[l.line] === -1 ? 'opacity-40' : ''}`}>
                        {l.matches.map((c, i) => <Hit key={key(c)} c={c} kept={kept.has(key(c))} picked={pick[l.line] === i} onPick={() => setPick((p) => ({ ...p, [l.line]: i }))} />)}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between">
                <button className={btn} onClick={() => setLines(null)}>← Edit the list</button>
                <span className="flex gap-2">
                  <button className={btn} disabled={!chosen.length} onClick={() => player.playList(chosen.map(previewItem))}>▶ Hear the previews</button>
                  <button className={primary} disabled={!chosen.length || busy} onClick={async () => {
                    setBusy(true)
                    for (const c of chosen) await keep(c).catch((e) => setError(msg(e)))
                    setBusy(false)
                  }}>Keep {chosen.length} on “{TO_LISTEN}”</button>
                </span>
              </div>
            </>
          )}
        </div>
      )}
      <div className="flex justify-end border-t border-gray-100 pt-3"><button className={btn} onClick={onClose}>Done</button></div>
    </div>
  )
}
