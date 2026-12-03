'use client'
/**
 * Dude Listens in the header of every page: a button that shows what is
 * playing, a drop-down with the player and the queue, and "Pop out" for a
 * window of its own that plays on whatever the main window does.
 *
 * A framed player (a YouTube video, Spotify's or SoundCloud's card, a site's
 * own player) sits in a small window in the corner while it plays: it has to
 * stay in the page for the music to go on, and YouTube wants its video seen.
 * It can be tucked away to a tab at the edge.
 *
 * In the pop-out window the pop-out draws all of this itself, so the dock
 * stays out of the way.
 */
import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { attachStage, boot, current, player, useListen } from './engine'
import Panel from './Panel'
import { framed } from './sources'

const POPOUT_PATH = '/listening/player'

export default function ListenDock() {
  const path = usePathname()
  if (path?.startsWith(POPOUT_PATH)) return null
  return <Dock />
}

function Dock() {
  const s = useListen()
  const [open, setOpen] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    boot()
    attachStage(stageRef.current)
    return () => attachStage(null)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onDown = (e: PointerEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown) }
  }, [open])

  const item = current(s)
  const framedHere = !!item && framed(item.kind) && !s.elsewhere && s.loaded
  // Spotify's and SoundCloud's cards are wide and short; a video is 16:9.
  const size = item?.kind === 'spotify' ? 'h-[152px] w-[320px]' : item?.kind === 'soundcloud' ? 'h-[166px] w-[320px]' : 'aspect-video w-[320px]'
  const busy = s.playing || s.loading

  return (
    <div ref={boxRef} className="relative shrink-0">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Dude Listens player"
        title={item ? `${item.title}${item.artist ? ` · ${item.artist}` : ''}` : 'Dude Listens'}
        className={`relative flex h-9 items-center gap-1.5 rounded-lg px-2 text-gray-600 hover:bg-gray-100 hover:text-gray-900 ${busy ? 'text-amber-700' : ''}`}>
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" />
        </svg>
        {busy && (
          <span aria-hidden className="flex h-3 items-end gap-[2px]">
            {[0, 1, 2].map((i) => <span key={i} className="w-[3px] animate-pulse rounded-sm bg-current" style={{ height: `${[60, 100, 40][i]}%`, animationDelay: `${i * 0.2}s` }} />)}
          </span>
        )}
        {item && <span className="hidden max-w-[9rem] truncate text-xs xl:inline">{item.title}</span>}
        {s.needsTap && !busy && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-500" />}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-[22rem] max-w-[calc(100vw-1rem)] space-y-3 rounded-xl border border-gray-200 bg-white p-4 shadow-lg">
          <div className="flex items-center justify-between">
            <a href="/listening" className="text-sm font-semibold text-gray-800 hover:underline">Dude Listens</a>
            <span className="flex items-center gap-3 text-xs text-gray-500">
              {framedHere && s.hideVideo && <button className="underline hover:text-gray-900" onClick={() => player.hideVideo(false)}>Show player</button>}
              <button className="underline hover:text-gray-900" onClick={() => { player.popOut(); setOpen(false) }} title="A small window of its own that keeps playing whatever this window does">Pop out ↗</button>
            </span>
          </div>
          <Panel />
        </div>
      )}

      {/* The framed players' stage: always in the page, so they keep playing; tucked away, it slides off the edge. */}
      <div aria-hidden={!framedHere}
        className={`fixed bottom-4 right-4 z-[45] flex w-[320px] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl transition-transform duration-300 ${framedHere ? (s.hideVideo ? 'translate-x-[calc(100%+1rem-2.25rem)]' : '') : 'pointer-events-none translate-x-[200%] opacity-0'}`}>
        <div className="flex items-center gap-2 px-2 py-1 text-[11px] text-gray-600">
          <button onClick={() => player.hideVideo(!s.hideVideo)} className="shrink-0 rounded px-1 hover:bg-gray-100 hover:text-gray-900"
            title={s.hideVideo ? 'Show the player' : 'Tuck the player away; it keeps playing'}>{s.hideVideo ? '◀' : '▸'}</button>
          <span className="min-w-0 flex-1 truncate">{item?.title}</span>
        </div>
        <div className={`${size} bg-black`}><div ref={stageRef} className="h-full w-full" /></div>
      </div>
    </div>
  )
}
