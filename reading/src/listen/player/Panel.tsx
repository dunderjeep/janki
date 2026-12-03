'use client'
/** Now playing, the buttons, and the queue: the dock's drop-down and the pop-out both show this. */
import { useState } from 'react'
import { current, player, useListen, type PlayerState } from './engine'

export const clock = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const x = String(Math.floor(s % 60)).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`
}

const KIND_NAME: Record<string, string> = { file: 'Your file', url: 'Web audio', youtube: 'YouTube', spotify: 'Spotify', soundcloud: 'SoundCloud', embed: 'Embedded player', deezer: 'Preview (Deezer)' }

export function Art({ src, title, className = '' }: { src: string | null; title: string; className?: string }) {
  const [broken, setBroken] = useState(false)
  if (src && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" onError={() => setBroken(true)} className={`aspect-square rounded-md object-cover ring-1 ring-black/10 ${className}`} />
  }
  let h = 0
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) % 360
  return (
    <span aria-hidden className={`flex aspect-square items-center justify-center rounded-md text-white/90 ring-1 ring-black/10 ${className}`}
      style={{ background: `linear-gradient(135deg, hsl(${h} 45% 45%), hsl(${(h + 50) % 360} 50% 30%))` }}>
      <svg viewBox="0 0 24 24" className="h-1/2 w-1/2" fill="none" stroke="currentColor" strokeWidth={1.5}><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>
    </span>
  )
}

const ib = 'flex h-9 w-9 items-center justify-center rounded-full text-gray-700 hover:bg-gray-100 disabled:opacity-30'

function Icon({ d, filled }: { d: string; filled?: boolean }) {
  return <svg viewBox="0 0 24 24" className="h-5 w-5" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
}

export function Controls({ s, big }: { s: PlayerState; big?: boolean }) {
  const item = current(s)
  const outside = item?.kind === 'embed'
  return (
    <div className="flex items-center justify-center gap-1">
      <button className={`${ib} ${s.shuffle ? 'text-amber-700' : ''}`} title={s.shuffle ? 'Shuffle is on' : 'Shuffle the rest'} aria-pressed={s.shuffle} onClick={() => player.shuffle(!s.shuffle)}>
        <Icon d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
      </button>
      <button className={ib} title="Back" disabled={!item} onClick={player.prev}><Icon d="M19 20L9 12l10-8zM5 19V5" filled /></button>
      <button title={s.playing ? 'Pause' : 'Play'} disabled={!item || outside} onClick={s.needsTap ? player.tap : player.toggle}
        className={`flex items-center justify-center rounded-full bg-amber-700 text-white hover:bg-amber-800 disabled:opacity-40 ${big ? 'h-14 w-14' : 'h-11 w-11'}`}>
        {s.loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          : s.playing ? <Icon d="M7 4h3v16H7zM14 4h3v16h-3z" filled /> : <Icon d="M7 4l13 8-13 8z" filled />}
      </button>
      <button className={ib} title="Next" disabled={!item || (s.index >= s.queue.length - 1 && s.repeat !== 'all')} onClick={player.next}><Icon d="M5 4l10 8-10 8zM19 5v14" filled /></button>
      <button className={`${ib} relative ${s.repeat !== 'off' ? 'text-amber-700' : ''}`} title={`Repeat: ${s.repeat === 'off' ? 'off' : s.repeat === 'all' ? 'the queue' : 'this one'}`}
        onClick={() => player.repeat(s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off')}>
        <Icon d="M17 2l4 4-4 4M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 01-3 3H3" />
        {s.repeat === 'one' && <span className="absolute right-1 top-1 text-[9px] font-bold">1</span>}
      </button>
    </div>
  )
}

export function Seek({ s }: { s: PlayerState }) {
  const [drag, setDrag] = useState<number | null>(null)
  const dur = s.duration || current(s)?.duration || 0
  const at = drag ?? s.position
  return (
    <div className="flex items-center gap-2 text-[11px] tabular-nums text-gray-500">
      <span className="w-10 text-right">{clock(at)}</span>
      <input type="range" min={0} max={dur || 1} step={0.5} value={Math.min(at, dur || 1)} disabled={!dur} aria-label="Place in the track"
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={() => { if (drag != null) player.seek(drag); setDrag(null) }}
        onKeyUp={() => { if (drag != null) player.seek(drag); setDrag(null) }}
        className="h-1 flex-1 accent-amber-700" />
      <span className="w-10">{dur ? clock(dur) : '–:––'}</span>
    </div>
  )
}

export function NowPlaying({ s, large }: { s: PlayerState; large?: boolean }) {
  const item = current(s)
  if (!item) return <p className="py-4 text-center text-sm text-gray-500">Nothing playing. Pick something in <a href="/listening" className="underline">Dude Listens</a>.</p>
  return (
    <div className={`flex ${large ? 'flex-col items-center text-center' : 'items-center'} gap-3`}>
      <Art src={item.art} title={item.title} className={large ? 'w-48' : 'w-14 shrink-0'} />
      <div className="min-w-0">
        <div className={`${large ? 'text-lg' : 'text-sm'} truncate font-semibold text-gray-900`} title={item.title}>{item.title}</div>
        <div className="truncate text-xs text-gray-600">{[item.artist, item.album].filter(Boolean).join(' · ')}</div>
        <div className="text-[10px] uppercase tracking-wide text-gray-400">{KIND_NAME[item.kind]}{item.sourceUrl && <> · <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="underline">source</a></>}</div>
      </div>
    </div>
  )
}

export function Notices({ s }: { s: PlayerState }) {
  const item = current(s)
  return (
    <>
      {s.error && <p className="rounded-md bg-red-50 px-2 py-1 text-xs text-red-700">{s.error}</p>}
      {s.needsTap && !s.error && (
        <button onClick={player.tap} className="w-full rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900 hover:bg-amber-100">▶ Tap to carry on playing</button>
      )}
      {item?.kind === 'embed' && !s.elsewhere && <p className="text-[11px] text-gray-500">This one plays in its site&apos;s own player: use the buttons inside it, then Next.</p>}
      {item?.kind === 'spotify' && !s.elsewhere && <p className="text-[11px] text-gray-500">Spotify plays whole songs when you are signed in to it in this browser; else 30-second previews.</p>}
    </>
  )
}

export function Volume({ s }: { s: PlayerState }) {
  const item = current(s)
  if (item?.kind === 'spotify' || item?.kind === 'embed') return null
  return (
    <label className="flex items-center gap-2 text-xs text-gray-500">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.7}><path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 010 7" /></svg>
      <input type="range" min={0} max={1} step={0.02} value={s.volume} onChange={(e) => player.volume(Number(e.target.value))} aria-label="Volume" className="h-1 flex-1 accent-amber-700" />
    </label>
  )
}

export function Queue({ s, max }: { s: PlayerState; max?: string }) {
  const [drag, setDrag] = useState<number | null>(null)
  if (!s.queue.length) return null
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-gray-500">
        <span>Queue · {s.queue.length}</span>
        <button className="normal-case tracking-normal text-gray-400 underline hover:text-gray-700" onClick={player.clear}>clear</button>
      </div>
      <ol className={`${max ?? 'max-h-64'} space-y-0.5 overflow-y-auto pr-1`}>
        {s.queue.map((q, i) => (
          <li key={`${q.id}-${i}`} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()}
            onDrop={() => { if (drag != null) player.move(drag, i); setDrag(null) }}
            className={`group flex items-center gap-2 rounded-md px-1.5 py-1 text-xs ${i === s.index ? 'bg-amber-50' : 'hover:bg-gray-50'}`}>
            <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => player.jump(i)} title="Play this">
              <span className="w-4 shrink-0 text-right tabular-nums text-gray-400">{i === s.index && s.playing ? '♪' : i + 1}</span>
              <span className={`min-w-0 truncate ${i === s.index ? 'font-medium text-amber-900' : i < s.index ? 'text-gray-400' : 'text-gray-800'}`}>
                {q.title}{q.artist && <span className="text-gray-500"> · {q.artist}</span>}
              </span>
            </button>
            <button className="text-gray-300 opacity-0 hover:text-red-600 group-hover:opacity-100" title="Take off the queue" onClick={() => player.remove(i)}>×</button>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function Elsewhere({ s }: { s: PlayerState }) {
  if (!s.elsewhere) return null
  return (
    <div className="flex items-center justify-between gap-2 rounded-md bg-gray-50 px-2 py-1.5 text-[11px] text-gray-600">
      <span>Playing in {s.elsewhere === 'popout' ? 'the pop-out window' : 'another tab'}: these buttons work it.</span>
      <button className="shrink-0 underline hover:text-gray-900" onClick={player.playHere}>Play here</button>
    </div>
  )
}

export default function Panel({ large }: { large?: boolean }) {
  const s = useListen()
  return (
    <div className="space-y-3">
      <NowPlaying s={s} large={large} />
      <Seek s={s} />
      <Controls s={s} big={large} />
      <Volume s={s} />
      <Notices s={s} />
      <Elsewhere s={s} />
      <Queue s={s} max={large ? 'max-h-[40vh]' : undefined} />
    </div>
  )
}
