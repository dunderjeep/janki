'use client'

/**
 * The drawing canvas: Excalidraw, saved to janki as you draw.
 *
 * Apple Pencil: Excalidraw switches to pen mode the first time it sees a pen
 * (pointerType "pen"), and from then on fingers pan and zoom while only the
 * pencil draws — palm rejection. The pen-mode toggle in the toolbar turns it
 * off again. Strokes take the pencil's pressure.
 *
 * Saving: a change is saved about a second after you stop drawing, and at
 * once when the tab is hidden (switching apps on the iPad). Each save carries
 * the version it was made from; if the drawing was saved from another device
 * in between, the server refuses and the page asks you to reload.
 */
import '@excalidraw/excalidraw/index.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Excalidraw, exportToSvg, getNonDeletedElements, getSceneVersion, serializeAsJSON } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, AppState, BinaryFiles } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { DrawingFull } from '@/lib/sketch/store'
import PublishPanel, { type Snapshot } from './PublishPanel'
import HistoryPanel from './HistoryPanel'

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[]
  }
}
if (typeof window !== 'undefined') window.EXCALIDRAW_ASSET_PATH = '/excalidraw-assets/'

type Status = 'saved' | 'unsaved' | 'saving' | 'conflict' | 'error'

type Scene = { elements?: unknown[]; appState?: Partial<AppState>; files?: BinaryFiles }

function fingerprint(elements: readonly unknown[], appState: AppState, files: BinaryFiles): string {
  // getSceneVersion sums element versions, so it moves on every stroke, edit and delete.
  return `${getSceneVersion(elements as never)}|${Object.keys(files).length}|${appState.viewBackgroundColor}`
}

/**
 * Freehand presets. Excalidraw draws ink `strokeWidth × 4.25` px across at
 * middle pressure, and its own width buttons stop at 1 (about 4 px) — too
 * fat for writing. These go below that; the Pencil's pressure still thins
 * and thickens every one of them.
 */
const BRUSHES = [
  { id: 'pencil', label: 'Pencil', width: 0.3, color: '#495057', opacity: 80 },
  { id: 'fine', label: 'Fine', width: 0.5, color: '#1e1e1e', opacity: 100 },
  { id: 'pen', label: 'Pen', width: 1, color: '#1e1e1e', opacity: 100 },
  { id: 'marker', label: 'Marker', width: 3, color: '#1971c2', opacity: 45 },
] as const

function brushOf(a: Pick<AppState, 'currentItemStrokeWidth' | 'currentItemStrokeColor' | 'currentItemOpacity'>): string | null {
  return (
    BRUSHES.find(
      (b) => b.width === a.currentItemStrokeWidth && b.color === a.currentItemStrokeColor && b.opacity === a.currentItemOpacity,
    )?.id ?? null
  )
}

const FOCUS_KEY = 'sketch.focus'
function readFocus(): boolean {
  try {
    return localStorage.getItem(FOCUS_KEY) === '1'
  } catch {
    return false
  }
}

export default function SketchEditor({ drawing }: { drawing: DrawingFull }) {
  const api = useRef<ExcalidrawImperativeAPI | null>(null)
  const version = useRef(drawing.version)
  const savedPrint = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef<Promise<void> | null>(null)
  const blocked = useRef(false)
  /**
   * The drawing as of Excalidraw's last onChange. Saves read this, never the
   * Excalidraw API: once you leave the page the canvas is torn down and its
   * API reports an empty scene, and a save made from that (the autosave timer
   * firing just after "← Sketches") wiped drawings.
   */
  const latest = useRef<{ elements: readonly ExcalidrawElement[]; appState: AppState; files: BinaryFiles } | null>(null)
  const [status, setStatus] = useState<Status>('saved')
  const [message, setMessage] = useState('')
  const [title, setTitle] = useState(drawing.title)
  const savedTitle = useRef(drawing.title)
  const titleRef = useRef(title)
  titleRef.current = title
  const [brush, setBrush] = useState<string | null>(null)
  // Focus: the canvas covers the whole screen and Excalidraw's side panel hides.
  const [focus, setFocus] = useState(false)
  useEffect(() => setFocus(readFocus()), [])
  function toggleFocus() {
    setFocus((f) => {
      try {
        localStorage.setItem(FOCUS_KEY, f ? '0' : '1')
      } catch {}
      return !f
    })
  }

  function pickBrush(b: (typeof BRUSHES)[number]) {
    const a = api.current
    if (!a) return
    a.updateScene({
      appState: { currentItemStrokeWidth: b.width, currentItemStrokeColor: b.color, currentItemOpacity: b.opacity },
    })
    a.setActiveTool({ type: 'freedraw' })
    setBrush(b.id)
  }

  const scene = drawing.scene as Scene
  const initialData = useRef({
    elements: (scene.elements ?? []) as never,
    appState: { ...(scene.appState ?? {}) },
    files: scene.files ?? {},
    scrollToContent: true,
  })

  const save = useCallback(async (): Promise<void> => {
    if (blocked.current) return
    if (inFlight.current) await inFlight.current
    const snap = latest.current
    if (!snap || savedPrint.current === null) return
    const { elements, appState, files } = snap
    const print = fingerprint(elements, appState, files)
    const titleNow = titleRef.current.trim() || 'Untitled sketch'
    if (print === savedPrint.current && titleNow === savedTitle.current) return

    const run = (async () => {
      setStatus('saving')
      try {
        const live = getNonDeletedElements(elements)
        // An empty canvas has no picture; the list shows a placeholder instead.
        const svgEl = live.length
          ? await exportToSvg({
              elements: live,
              appState: { ...appState, exportBackground: true, exportEmbedScene: false },
              files,
              exportPadding: 16,
            })
          : null
        const body = JSON.stringify({
          baseVersion: version.current,
          title: titleNow,
          scene: JSON.parse(serializeAsJSON(live, appState, files, 'local')),
          svg: svgEl ? svgEl.outerHTML : null,
        })
        const res = await fetch(`/api/sketch/drawings/${drawing.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body,
        })
        const json = await res.json().catch(() => ({}))
        if (res.status === 409) {
          blocked.current = true
          setStatus('conflict')
          setMessage(json.error ?? 'Saved elsewhere')
          return
        }
        if (!res.ok) throw new Error(json.error ?? `Save failed (${res.status})`)
        version.current = json.version
        savedPrint.current = print
        savedTitle.current = titleNow
        // Something may have changed while the request was out.
        const now = latest.current
        const after = now ? fingerprint(now.elements, now.appState, now.files) : print
        setStatus(after === print ? 'saved' : 'unsaved')
      } catch (err) {
        setStatus('error')
        setMessage(err instanceof Error ? err.message : String(err))
      }
    })()
    inFlight.current = run
    await run
    inFlight.current = null
  }, [drawing.id])

  const schedule = useCallback(
    (delay = 1200) => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void save(), delay)
    },
    [save],
  )

  // The first onChange after load is Excalidraw restoring the scene, not an edit.
  const onChange = useCallback(
    (elements: readonly unknown[], appState: AppState, files: BinaryFiles) => {
      const b = brushOf(appState)
      setBrush((cur) => (cur === b ? cur : b))
      latest.current = { elements: elements as readonly ExcalidrawElement[], appState, files }
      const print = fingerprint(elements, appState, files)
      if (savedPrint.current === null) {
        savedPrint.current = print
        return
      }
      if (print !== savedPrint.current && !blocked.current) {
        setStatus('unsaved')
        schedule()
      }
    },
    [schedule],
  )

  useEffect(() => {
    if (title.trim() !== savedTitle.current) schedule(800)
  }, [title, schedule])

  // Leaving the page: no timer may fire later; save what is unsaved now, from the snapshot.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      void save()
    },
    [save],
  )

  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') void save()
    }
    const warn = (e: BeforeUnloadEvent) => {
      if (status === 'unsaved' || status === 'saving') e.preventDefault()
    }
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('beforeunload', warn)
    return () => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('beforeunload', warn)
    }
  }, [save, status])

  // Publish and History save first, then work from exactly what was saved.
  const [panel, setPanel] = useState<null | 'publish' | 'history'>(null)
  const flush = useCallback(async (): Promise<Snapshot | string> => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    await save()
    if (blocked.current) return 'This drawing was saved from somewhere else; reload it first'
    const snap = latest.current
    if (!snap) return 'The canvas is still loading'
    if (fingerprint(snap.elements, snap.appState, snap.files) !== savedPrint.current) return 'Not saved yet; try again'
    return {
      version: version.current,
      scene: { elements: getNonDeletedElements(snap.elements), appState: snap.appState, files: snap.files },
    }
  }, [save])
  const flushVersion = useCallback(async () => {
    const s = await flush()
    return typeof s === 'string' ? s : s.version
  }, [flush])
  const restored = useCallback(() => {
    // This canvas is stale now: never save from it again, and load the restored drawing.
    blocked.current = true
    if (timer.current) clearTimeout(timer.current)
    window.location.reload()
  }, [])

  const label: Record<Status, string> = {
    saved: 'Saved',
    unsaved: 'Unsaved…',
    saving: 'Saving…',
    conflict: 'Not saved',
    error: 'Not saved',
  }

  return (
    <div
      className={
        focus
          ? 'fixed inset-0 z-50 flex flex-col bg-white h-[100dvh]'
          : 'flex flex-col h-[calc(100dvh-3.5rem)] max-sm:h-[calc(100dvh-6rem)]'
      }
    >
      <div className="flex items-center gap-3 px-3 py-1.5 border-b border-gray-200 bg-white text-sm">
        <Link href="/sketch" className="text-gray-500 hover:text-gray-900 shrink-0" onClick={() => void save()}>
          ← Sketches
        </Link>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Title"
          className="min-w-0 flex-1 bg-transparent font-medium outline-none focus:ring-1 focus:ring-gray-300 rounded px-1"
        />
        <span
          className={`shrink-0 ${status === 'conflict' || status === 'error' ? 'text-red-600' : 'text-gray-400'}`}
          title={message}
        >
          {label[status]}
        </span>
        {status === 'error' && (
          <button className="shrink-0 text-blue-600" onClick={() => void save()}>
            Retry
          </button>
        )}
        <div className="flex shrink-0 rounded-lg border border-gray-200 overflow-hidden" role="group" aria-label="Brushes">
          {BRUSHES.map((b) => (
            <button
              key={b.id}
              onClick={() => pickBrush(b)}
              aria-pressed={brush === b.id}
              title={`${b.label} — freehand at width ${b.width}`}
              className={`px-2.5 py-1 flex items-center gap-1.5 border-l first:border-l-0 border-gray-200 ${
                brush === b.id ? 'bg-violet-100 text-violet-900' : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              <span
                className="inline-block rounded-full"
                style={{ width: 14, height: Math.max(1.5, b.width * 4.25), background: b.color, opacity: b.opacity / 100 }}
              />
              <span className="max-md:hidden">{b.label}</span>
            </button>
          ))}
        </div>
        <button
          onClick={() => setPanel((p) => (p === 'history' ? null : 'history'))}
          aria-pressed={panel === 'history'}
          className={`shrink-0 rounded-lg border px-2.5 py-1 ${panel === 'history' ? 'border-violet-300 bg-violet-100 text-violet-900' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
          title="Earlier states of this drawing, to look at or restore"
        >
          History
        </button>
        <button
          onClick={() => setPanel((p) => (p === 'publish' ? null : 'publish'))}
          aria-pressed={panel === 'publish'}
          className={`shrink-0 rounded-lg border px-2.5 py-1 ${panel === 'publish' ? 'border-violet-300 bg-violet-100 text-violet-900' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
          title="Publish a frozen copy to a website slot, or make it public"
        >
          Publish
        </button>
        <button
          onClick={toggleFocus}
          aria-pressed={focus}
          className={`shrink-0 rounded-lg border px-2.5 py-1 ${focus ? 'border-violet-300 bg-violet-100 text-violet-900' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
          title="Hide janki's header and the side panel, for more room to draw"
        >
          {focus ? 'Exit focus' : 'Focus'}
        </button>
        <a
            href={`/api/sketch/drawings/${drawing.id}/svg`}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 text-gray-500 hover:text-gray-900 max-sm:hidden"
            title="The saved drawing as an image — this link embeds anywhere in janki"
          >
            SVG
          </a>
      </div>
      {status === 'conflict' && (
        <div className="px-3 py-2 bg-amber-50 border-b border-amber-200 text-sm text-amber-900 flex items-center gap-3">
          <span>{message}. Your latest strokes here are not saved.</span>
          <button className="underline" onClick={() => window.location.reload()}>
            Reload the saved version
          </button>
        </div>
      )}
      <div className="relative flex-1 min-h-0" style={{ touchAction: 'none' }}>
        {panel === 'publish' && <PublishPanel drawingId={drawing.id} title={title} flush={flush} onClose={() => setPanel(null)} />}
        {panel === 'history' && <HistoryPanel drawingId={drawing.id} flush={flushVersion} onRestored={restored} onClose={() => setPanel(null)} />}
        <Excalidraw
          initialData={initialData.current}
          excalidrawAPI={(a) => {
            api.current = a
          }}
          onChange={onChange as never}
          name={title}
          autoFocus
          zenModeEnabled={focus}
          UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false } }}
        />
      </div>
    </div>
  )
}
