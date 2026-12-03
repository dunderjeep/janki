/**
 * The colours each theme swaps in, as "r g b" triplets for Tailwind's
 * rgb(var(--c-gray-500) / <alpha-value>). Read by tailwind.config.ts only.
 *
 * A theme maps Tailwind colour families onto a few ramps. A family a theme
 * leaves out keeps its stock colours. Shades run 50 (lightest in the stock
 * palette) to 950; a dark theme runs its ramps the other way round, so
 * bg-white and bg-gray-50 become the screen and text-gray-900 the brightest
 * text, without touching a component.
 */

export type Ramp = Record<string, string>
export interface Palette {
  white?: string
  black?: string
  families: Record<string, Ramp>
}

const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950']
const ramp = (...v: string[]): Ramp => Object.fromEntries(SHADES.map((s, i) => [s, v[i]]))
const assign = (r: Ramp, ...names: string[]) => Object.fromEntries(names.map((n) => [n, r]))

// ── Cassette: Braun greys, Braun orange and yellow, Akira red ──────────────
const WARM = ramp('240 239 234', '230 229 223', '214 212 204', '190 187 178', '150 147 138', '119 117 110', '91 89 84', '67 65 61', '44 43 40', '29 29 27', '18 18 17')
const BRAUN_ORANGE = ramp('255 243 235', '255 226 207', '253 196 160', '248 160 110', '240 125 70', '232 100 44', '207 80 28', '170 62 20', '135 50 18', '108 42 16', '60 20 6')
const AKIRA = ramp('254 240 239', '253 222 220', '250 190 186', '243 143 136', '232 86 78', '215 38 30', '190 28 22', '158 22 18', '128 20 16', '104 20 16', '58 8 6')
const BRAUN_YELLOW = ramp('255 250 230', '254 242 196', '252 228 140', '249 210 80', '245 194 30', '242 183 5', '205 150 0', '165 116 0', '130 90 6', '104 72 10', '60 40 2')
const BRAUN_GREEN = ramp('238 247 241', '214 236 222', '174 216 190', '126 190 152', '82 163 114', '62 154 98', '46 124 78', '37 99 63', '31 79 51', '26 64 42', '13 36 23')
const STEEL = ramp('239 243 248', '220 229 240', '186 203 224', '140 165 200', '96 128 175', '68 102 155', '54 84 132', '45 69 108', '38 57 88', '32 48 72', '20 30 46')

// ── Terminal: phosphor ramps, dark end first ───────────────────────────────
const P_GREEN = ramp('10 22 12', '14 31 17', '22 52 26', '32 80 38', '48 125 58', '60 165 74', '74 200 90', '96 228 112', '140 245 152', '185 255 192', '220 255 224')
const P_AMBER = ramp('24 16 4', '34 23 6', '58 39 8', '92 62 10', '148 99 14', '198 134 18', '235 165 25', '255 185 40', '255 205 90', '255 225 150', '255 240 200')
const P_RED = ramp('30 8 6', '42 11 8', '70 18 12', '110 28 18', '165 42 28', '215 58 40', '255 90 60', '255 120 95', '255 160 140', '255 200 185', '255 228 220')

const NEUTRALS = ['gray', 'slate', 'zinc', 'neutral', 'stone']
const COOL = ['indigo', 'blue', 'sky', 'cyan', 'teal', 'emerald', 'green', 'lime', 'violet', 'purple', 'fuchsia']
const WARM_ACCENTS = ['red', 'rose', 'pink', 'orange', 'amber', 'yellow']

export const PALETTES: Record<string, Palette> = {
  cassette: {
    white: '246 245 240',
    black: '18 18 17',
    families: {
      ...assign(WARM, ...NEUTRALS),
      ...assign(BRAUN_ORANGE, 'indigo', 'orange', 'violet', 'purple'),
      ...assign(AKIRA, 'red', 'rose', 'pink', 'fuchsia'),
      ...assign(BRAUN_YELLOW, 'amber', 'yellow', 'lime'),
      ...assign(BRAUN_GREEN, 'green', 'emerald', 'teal'),
      ...assign(STEEL, 'sky', 'blue', 'cyan'),
    },
  },
  terminal: {
    white: '5 10 6',
    black: '0 0 0',
    families: { ...assign(P_GREEN, ...NEUTRALS, ...COOL), ...assign(P_AMBER, ...WARM_ACCENTS) },
  },
  'terminal-amber': {
    white: '10 7 3',
    black: '0 0 0',
    families: {
      ...assign(P_AMBER, ...NEUTRALS, ...COOL, 'amber', 'yellow', 'orange'),
      ...assign(P_RED, 'red', 'rose', 'pink'),
    },
  },
}
