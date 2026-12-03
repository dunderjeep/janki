import type { Config } from 'tailwindcss'
import stock from 'tailwindcss/colors'
import plugin from 'tailwindcss/plugin'
import { PALETTES } from './src/themes/palettes'

/*
 * Themes without touching components: every colour is
 * rgb(var(--c-<family>-<shade>, <stock value>) / <alpha>), so with no theme
 * nothing changes, and a theme (src/themes/palettes.ts) only sets the
 * variables under [data-theme="…"]. Fonts work the same way through
 * --theme-sans and --theme-mono.
 */

const FAMILIES = [
  'slate', 'gray', 'zinc', 'neutral', 'stone', 'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald',
  'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose',
] as const

const triplet = (hex: string) => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16)
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`
}
const themed = (name: string, hex: string) => `rgb(var(--c-${name}, ${triplet(hex)}) / <alpha-value>)`

const colors: Record<string, string | Record<string, string>> = {
  inherit: 'inherit',
  current: 'currentColor',
  transparent: 'transparent',
  white: themed('white', '#ffffff'),
  black: themed('black', '#000000'),
}
for (const f of FAMILIES) {
  const shades = stock[f] as Record<string, string>
  colors[f] = Object.fromEntries(Object.entries(shades).map(([s, hex]) => [s, themed(`${f}-${s}`, hex)]))
}

const themeVariables = plugin(({ addBase }) => {
  for (const [id, p] of Object.entries(PALETTES)) {
    const vars: Record<string, string> = {}
    if (p.white) vars['--c-white'] = p.white
    if (p.black) vars['--c-black'] = p.black
    for (const [family, ramp] of Object.entries(p.families)) {
      for (const [shade, rgb] of Object.entries(ramp)) vars[`--c-${family}-${shade}`] = rgb
    }
    addBase({ [`[data-theme="${id}"]`]: vars })
  }
})

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    // THINKi's stage, hat and shoe colours are named in its tool list.
    './src/lib/thinki/**/*.ts',
    '../joblowski/src/**/*.{ts,tsx}',
    '../nutrilabel/src/**/*.{ts,tsx}',
    '../mail/src/**/*.{ts,tsx}',
    '../reading/src/**/*.{ts,tsx}',
    '../sheets/src/**/*.{ts,tsx}',
    '../wishlist/src/**/*.{ts,tsx}',
    '../cyber/src/**/*.{ts,tsx}',
  ],
  theme: {
    colors,
    extend: {
      fontFamily: {
        sans: ['var(--theme-sans, var(--font-geist-sans))', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['var(--theme-mono, var(--font-geist-mono))', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [themeVariables],
}

export default config
