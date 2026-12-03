/**
 * Univer in the host's colours. janki's themes set CSS variables named
 * --c-<family>-<shade> ("r g b") on <html>; a theme that leaves a family out
 * keeps Univer's own colours for it. Classic sets none, so it gets Univer's
 * look with an emerald accent. A dark theme (Terminal) runs its ramps dark to
 * light, the same way Univer's own dark themes do, and turns on dark mode.
 *
 * Univer paints the grid on a canvas, so CSS can't reach it: the colours have
 * to be read out and handed over, and handed over again when the theme changes.
 */
import type { Theme } from '@univerjs/presets'

const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900'] as const

/** Univer's family → the host family it takes its colours from. */
const FAMILIES: Record<string, string> = {
  primary: 'emerald', gray: 'gray', blue: 'blue', red: 'red', orange: 'orange', yellow: 'yellow',
  green: 'green', jiqing: 'teal', indigo: 'indigo', purple: 'purple', pink: 'pink',
}

const hex = (rgb: string): string | null => {
  const m = rgb.trim().match(/^(\d+)[\s,]+(\d+)[\s,]+(\d+)$/)
  return m ? '#' + m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase() : null
}

const luminance = (h: string) => {
  const n = parseInt(h.slice(1), 16)
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
}

export type HostTheme = { theme: Theme; dark: boolean; key: string }

/** The theme the page wears now, as Univer wants it. */
export function hostTheme(base: Theme): HostTheme {
  const css = getComputedStyle(document.documentElement)
  const read = (name: string) => hex(css.getPropertyValue(`--c-${name}`))
  const white = read('white')
  // A dark janki theme runs its ramps dark to light (bg-white is the screen).
  // Univer wants light to dark always, and paints dark itself in dark mode,
  // so a dark theme's ramps are turned back round.
  const dark = !!white && luminance(white) < 0.5
  const shade = (i: number) => SHADES[dark ? SHADES.length - 1 - i : i]
  const theme = structuredClone(base) as unknown as Record<string, Record<string, string>>
  theme.primary = { ...(theme.emerald ?? theme.green) }
  for (const [mine, theirs] of Object.entries(FAMILIES)) {
    const ramp = { ...(theme[mine] ?? {}) }
    let any = false
    SHADES.forEach((s, i) => {
      const v = read(`${theirs}-${shade(i)}`)
      if (v) { ramp[s] = v; any = true }
    })
    if (any) theme[mine] = ramp
  }
  // Univer's grey runs 0 (paper) to 1000 (ink).
  const paper = dark ? read('gray-950') : white
  const ink = dark ? white : read('black')
  if (paper) theme.gray['0'] = paper
  if (ink) theme.gray['1000'] = ink
  return { theme: theme as unknown as Theme, dark, key: JSON.stringify([theme.gray, theme.primary, dark]) }
}

/** Calls back whenever <html data-theme> changes (Settings → Appearance, or moving between apps). */
export function watchTheme(onChange: () => void): () => void {
  const mo = new MutationObserver(onChange)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => mo.disconnect()
}
