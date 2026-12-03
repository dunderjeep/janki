'use client'

/**
 * Renders a drawing for publishing, in the browser (Excalidraw's exporter needs
 * a DOM). The server cleans what this makes, detects its ink and builds the
 * PNG and the centre lines; see lib/sketch/svgArt.ts.
 *
 * A drawing with the slot's frame is exported as just that frame: clipped to
 * it, at its aspect, without the frame's own outline or name. Otherwise the
 * whole drawing is exported with a little padding.
 */
import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement, ExcalidrawFrameLikeElement } from '@excalidraw/excalidraw/element/types'

const PADDING = 16

export interface Rendered {
  svg: string
  origin: { x: number; y: number }
  frameId: string | null
}

type Scene = { elements?: readonly unknown[]; appState?: Partial<AppState>; files?: BinaryFiles }

const isFrame = (e: ExcalidrawElement): e is ExcalidrawFrameLikeElement => e.type === 'frame' || e.type === 'magicframe'

/** `slotKey`: prefer the frame named after that slot (a slot's drawing starts with one). */
export async function renderForPublish(scene: Scene, slotKey?: string): Promise<Rendered> {
  if (typeof window !== 'undefined' && !window.EXCALIDRAW_ASSET_PATH) window.EXCALIDRAW_ASSET_PATH = '/excalidraw-assets/'
  const { exportToSvg, getCommonBounds, getNonDeletedElements } = await import('@excalidraw/excalidraw')
  const live = getNonDeletedElements((scene.elements ?? []) as ExcalidrawElement[])
  if (!live.some((e) => !isFrame(e))) throw new Error('Draw something first: there is nothing to publish')
  const frames = live.filter(isFrame)
  const frame = (slotKey ? frames.find((f) => f.name === slotKey) : undefined) ?? (frames.length === 1 ? frames[0] : null)

  const svgEl = await exportToSvg({
    elements: live,
    appState: {
      ...(scene.appState ?? {}),
      exportBackground: false,
      exportEmbedScene: false,
      exportWithDarkMode: false,
      frameRendering: { enabled: true, name: false, outline: false, clip: true },
    },
    files: scene.files ?? {},
    exportPadding: PADDING,
    exportingFrame: frame,
  })

  let origin: { x: number; y: number }
  if (frame) origin = { x: frame.x, y: frame.y }
  else {
    // As Excalidraw does: the bounds of the top-level elements, less the padding.
    const frameIds = new Set(frames.map((f) => f.id))
    const roots = live.filter((e) => frameIds.has(e.id) || !e.frameId || !frameIds.has(e.frameId))
    const [minX, minY] = getCommonBounds(roots)
    origin = { x: minX - PADDING, y: minY - PADDING }
  }
  return { svg: svgEl.outerHTML, origin, frameId: frame?.id ?? null }
}

export interface PublishTarget {
  slotId?: string
  alt?: string
  gallery?: { title?: string; caption?: string; alt?: string }
}

export interface PublishReply {
  rev: number
  ink: 'mono' | 'color'
  files: { svg: string; png: string; line: string | null }
  warning?: string
}

/** Renders `scene` (saved as `version`) and publishes it to a slot or the gallery. */
export async function publishDrawing(drawingId: string, version: number, scene: Scene, target: PublishTarget, slotKey?: string): Promise<PublishReply> {
  const art = await renderForPublish(scene, slotKey)
  const res = await fetch(`/api/sketch/drawings/${drawingId}/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, ...art, ...target }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? `Could not publish (${res.status})`)
  return json as PublishReply
}

/** Fetches a saved drawing and publishes it as it is now (for Republish on a slot card). */
export async function republishSaved(drawingId: string, target: PublishTarget, slotKey?: string): Promise<PublishReply> {
  const res = await fetch(`/api/sketch/drawings/${drawingId}`)
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d.error ?? 'Could not load the drawing')
  return publishDrawing(drawingId, d.version, d.scene, target, slotKey)
}

/** Where the signed-in owner sees a published file (the public route serves the art owner's only). */
export const mineUrl = (path: string) => `/api/sketch/mine/${path}`
