'use client'

/**
 * The cassette-futurism skin (Braun by way of Neo-Tokyo) for the home grid: the grid as one piece of
 * hardware. A pale chassis with screws and a speaker grille, an LCD readout,
 * the four-band cassette stripe, and each app as a flat-coloured key with a
 * real bottom edge that presses in. Colours are a small fixed palette, so the
 * tiles' Tailwind gradients are mapped onto it rather than shown.
 */

import { useEffect, useState, type ReactNode } from 'react'


export interface Key { bg: string; edge: string; ink: string; /** The colour code in the key's corner. */ dot?: string }

/*
 * Braun, not a toy shop: the keys themselves are neutral (white, light grey,
 * charcoal) and the app's colour survives only as a small code dot, as on a
 * Rams calculator. One key gets to be yellow, the way the ET 66's "=" is:
 * Focus, the one you should press first. Red is kept for things that call
 * for you (badges, REC), Akira's red.
 */
const WHITE = { bg: '#F4F2EC', edge: '#C8C5BC', ink: '#1D1D1B' }
const LIGHT = { bg: '#D8D6CF', edge: '#A9A69D', ink: '#1D1D1B' }
const DARK  = { bg: '#2B2A27', edge: '#0E0E0D', ink: '#EDEBE4' }
export const YELLOW = { bg: '#F2B705', edge: '#B98A00', ink: '#1D1D1B' }
export const AKIRA = '#D7261E'

const DOTS: Record<string, string> = {
  amber: '#F2B705', orange: '#E8642C', yellow: '#F2B705', red: AKIRA, rose: AKIRA, pink: '#E77D9A',
  indigo: '#3D63C9', blue: '#3D63C9', sky: '#3C8FC9', violet: '#8C7BC4', fuchsia: '#B565C2', purple: '#B565C2',
  green: '#3E9A62', emerald: '#3E9A62', teal: '#3B9A93',
}

/** Which key a tile's gradient ("from-amber-400 to-orange-700") becomes. */
export function keyFor(tile: string, href: string): Key {
  if (href === '/quilt/org') return YELLOW
  const m = /from-([a-z]+)-(\d+)/.exec(tile)
  const family = m ? m[1] : 'slate'
  const dot = DOTS[family]
  switch (family) {
    case 'amber': case 'orange': case 'yellow': case 'red': case 'rose': case 'pink':
      return { ...WHITE, dot }
    case 'indigo': case 'blue': case 'sky': case 'violet': case 'fuchsia': case 'purple': case 'gray':
      return { ...DARK, dot }
    default:
      return { ...LIGHT, dot } // green, emerald, teal, stone, slate, none
  }
}

/** Colour emoji look stuck-on against flat keys; print them in one ink instead. */
export const isEmoji = (s: string) => /\p{Extended_Pictographic}/u.test(s)

const two = (n: number) => String(n).padStart(2, '0')
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** Ticks once a second; null until mounted, so the server's time never disagrees with the browser's. */
function useNow() {
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => {
    setNow(new Date())
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  return now
}

/** This week, Monday first, today lit. */
function Week({ now }: { now: Date }) {
  const monday = new Date(now)
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7))
  return (
    <div className="flex gap-[3px]" aria-label="This week">
      {Array.from({ length: 7 }, (_, i) => {
        const d = new Date(monday)
        d.setDate(monday.getDate() + i)
        const today = d.toDateString() === now.toDateString()
        return (
          <span key={i} aria-current={today ? 'date' : undefined}
            className={`flex w-6 flex-col items-center rounded-[3px] py-0.5 leading-none ${today ? 'cs-lcd-on' : 'opacity-60'}`}>
            <span className="text-[8px] tracking-[0.1em]">{DAYS[d.getDay()][0]}</span>
            <span className="text-[11px] tabular-nums">{d.getDate()}</span>
          </span>
        )
      })}
    </div>
  )
}

/** The chassis around the grid: one LCD strip (clock, date, week, counts) and the controls, then the keys. */
export function Chassis({ count, waiting, controls, children }: {
  count: number
  waiting: number
  controls: ReactNode
  children: ReactNode
}) {
  const now = useNow()
  return (
    <div className="cs-chassis relative rounded-[22px] px-3 pb-5 pt-4 sm:px-6 sm:pb-6">
      {['left-2 top-2', 'right-2 top-2', 'left-2 bottom-2', 'right-2 bottom-2'].map((p) => (
        <span key={p} aria-hidden className={`cs-screw absolute ${p}`} />
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <div className="cs-lcd flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-2 rounded-[8px] px-3 py-2 font-mono uppercase">
          <div className="flex flex-col text-[9px] leading-tight tracking-[0.22em] opacity-80">
            <span>janki-1</span>
            <span>ジャンキ</span>
            <span className="flex items-center gap-1"><span className="cs-rec" aria-hidden />rec</span>
          </div>
          <span className="text-[2rem] tabular-nums leading-none">
            {now ? `${two(now.getHours())}:${two(now.getMinutes())}` : '--:--'}
            <span className="text-lg opacity-70">{now ? `:${two(now.getSeconds())}` : ':--'}</span>
          </span>
          <div className="flex flex-col text-[10px] leading-tight tracking-[0.2em]">
            <span>{now ? DAYS[now.getDay()] : ''}</span>
            <span className="opacity-80">{now ? `${two(now.getDate())} ${MONTHS[now.getMonth()]} ${now.getFullYear()}` : ''}</span>
          </div>
          {now && <Week now={now} />}
          <div className="flex flex-col text-[10px] leading-tight tracking-[0.2em] opacity-80">
            <span>{two(count)} ch</span>
            <span>{waiting ? `${waiting} waiting` : 'all clear'}</span>
          </div>
          <div className="ml-auto hidden lg:flex items-end gap-[3px] h-6" aria-hidden>
            {Array.from({ length: 12 }, (_, i) => (
              <span key={i} className="cs-meter w-[4px]" style={{ animationDelay: `${(i * 137) % 900}ms` }} />
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">{controls}</div>
      </div>

      <div aria-hidden className="cs-stripe mt-3 h-1 rounded-full" />

      <div className="mt-5">{children}</div>
    </div>
  )
}

/** A hardware push-button for the controls row. */
export function CsButton({ on, onClick, children, label }: {
  on?: boolean
  onClick: () => void
  children: ReactNode
  label?: string
}) {
  return (
    <button onClick={onClick} aria-pressed={on} aria-label={label}
      className={`cs-btn font-mono text-[11px] uppercase tracking-[0.16em] px-3 py-1.5 ${on ? 'cs-btn-on' : ''}`}>
      {children}
    </button>
  )
}
