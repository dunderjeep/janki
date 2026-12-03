'use client'

import dynamic from 'next/dynamic'
import type { DrawingFull } from '@/lib/sketch/store'

/** Excalidraw touches window at import time, so it only ever loads in the browser. */
const SketchEditor = dynamic(() => import('./SketchEditor'), {
  ssr: false,
  loading: () => <div className="p-6 text-sm text-gray-400">Loading canvas…</div>,
})

export default function EditorLoader({ drawing }: { drawing: DrawingFull }) {
  return <SketchEditor drawing={drawing} />
}
