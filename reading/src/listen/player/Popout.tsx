'use client'
/**
 * The pop-out window: the player on its own. The window it came from hands it
 * the queue and the place; closing it hands them back. Move about janki in the
 * main window, reload it, sign in elsewhere: this keeps playing.
 */
import { useEffect, useRef } from 'react'
import { attachStage, boot, current, useListen } from './engine'
import Panel from './Panel'
import { framed } from './sources'

export default function ListenPopout() {
  const s = useListen()
  const stageRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    boot({ popout: true })
    attachStage(stageRef.current)
    document.title = 'Dude Listens'
    return () => attachStage(null)
  }, [])

  useEffect(() => {
    const item = current(s)
    document.title = item ? `${s.playing ? '♪ ' : ''}${item.title}${item.artist ? ` · ${item.artist}` : ''}` : 'Dude Listens'
  }, [s])

  const item = current(s)
  const showStage = !!item && framed(item.kind) && s.loaded
  const height = item?.kind === 'spotify' ? 'h-[232px]' : item?.kind === 'soundcloud' ? 'h-[300px]' : 'aspect-video'

  return (
    // Over the page's own header and footer: this window is the player alone.
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-white p-4">
      <div className="mx-auto max-w-md space-y-3">
        <div className="flex items-center justify-between text-xs text-gray-500">
          <span className="font-semibold text-gray-800">Dude Listens</span>
          <a href="/listening" target="janki-main" className="underline hover:text-gray-900">Library ↗</a>
        </div>
        <div className={`${showStage ? height : 'h-0'} w-full overflow-hidden rounded-xl bg-black`}>
          <div ref={stageRef} className="h-full w-full" />
        </div>
        <Panel large={!showStage} />
      </div>
    </div>
  )
}
