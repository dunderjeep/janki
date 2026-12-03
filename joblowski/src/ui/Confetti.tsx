'use client'

import { useEffect, useMemo } from 'react'

const COLORS = ['#4ade80', '#facc15', '#60a5fa', '#f472b6', '#a78bfa', '#fb923c']

/** A one-off shower over the whole page. Mount it to fire; it calls onDone when the last piece has landed. */
export default function Confetti({ onDone }: { onDone: () => void }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: 110 }, (_, i) => ({
        id: i,
        x: Math.random() * 100,
        drift: (Math.random() - 0.5) * 30,
        delay: Math.random() * 700,
        dur: 1800 + Math.random() * 1400,
        color: COLORS[i % COLORS.length],
        w: 6 + Math.random() * 6,
        h: 8 + Math.random() * 8,
        spin: 360 + Math.random() * 720,
        round: i % 4 === 0,
      })),
    [],
  )

  useEffect(() => {
    const t = setTimeout(onDone, 4000)
    return () => clearTimeout(t)
  }, [onDone])

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[100] overflow-hidden">
      {pieces.map((p) => (
        <span
          key={p.id}
          style={{
            position: 'absolute',
            left: `${p.x}vw`,
            top: -24,
            width: p.w,
            height: p.round ? p.w : p.h,
            background: p.color,
            borderRadius: p.round ? '50%' : 2,
            ['--drift' as string]: `${p.drift}vw`,
            ['--spin' as string]: `${p.spin}deg`,
            animation: `joblowski-confetti ${p.dur}ms ${p.delay}ms cubic-bezier(.25,.6,.5,1) forwards`,
          }}
        />
      ))}
      <style>{`
        @keyframes joblowski-confetti {
          0%   { transform: translate(0, 0) rotate(0deg); opacity: 1; }
          85%  { opacity: 1; }
          100% { transform: translate(var(--drift), 110vh) rotate(var(--spin)); opacity: 0; }
        }
      `}</style>
    </div>
  )
}
