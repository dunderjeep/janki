/**
 * Themes: which ones exist, which apps can have their own, and the cookie that
 * says which you chose. No palettes in here (those are in palettes.ts, read by
 * Tailwind at build time), so this stays small enough for the browser.
 *
 * A theme is a value of <html data-theme>. Every Tailwind colour reads a CSS
 * variable that falls back to its stock value, so a theme only overrides the
 * variables it cares about, plus anything in globals.css under its name. No
 * component has to know themes exist.
 */

export type ThemeId = 'classic' | 'cassette' | 'terminal' | 'terminal-amber'

export const THEMES: { id: ThemeId; label: string; blurb: string; swatch: [string, string, string] }[] = [
  { id: 'classic', label: 'Classic', blurb: 'White, grey and indigo: janki as it was.', swatch: ['#FFFFFF', '#111827', '#4F46E5'] },
  { id: 'cassette', label: 'Cassette', blurb: 'Braun by way of Neo-Tokyo: warm greys, one yellow, Akira red. The home grid becomes a device.', swatch: ['#ECEBE6', '#2B2A27', '#E8642C'] },
  { id: 'terminal', label: 'Terminal', blurb: '1980s green phosphor: black screen, glowing text, buttons in reverse video.', swatch: ['#050A06', '#4AC85A', '#EBA519'] },
  { id: 'terminal-amber', label: 'Terminal (amber)', blurb: 'The same screen in amber phosphor.', swatch: ['#0A0703', '#EBA519', '#FF5A3C'] },
]

/** Places that can have a theme of their own; the longest matching prefix wins. "/" is the home page only. */
export const AREAS: { prefix: string; label: string }[] = [
  { prefix: '/', label: 'Home' },
  { prefix: '/next', label: 'Next' },
  { prefix: '/quilt/org', label: 'Focus' },
  { prefix: '/org', label: 'Org' },
  { prefix: '/daily', label: 'Daily' },
  { prefix: '/dough', label: 'Dough' },
  { prefix: '/mail', label: 'Mail' },
  { prefix: '/reading', label: 'Reading' },
  { prefix: '/sheets', label: 'Sheets' },
  { prefix: '/cyber', label: 'Cyber' },
  { prefix: '/gopher', label: 'Gopher' },
  { prefix: '/srs', label: 'SRS' },
  { prefix: '/courses', label: 'Courses' },
  { prefix: '/quilt', label: 'Quilt' },
  { prefix: '/banki', label: 'Banki' },
  { prefix: '/bokki', label: 'Bokki' },
  { prefix: '/porcupin', label: 'Porcupin' },
  { prefix: '/sketch', label: 'Sketch' },
  { prefix: '/scatterbrain', label: 'Scatterbrain' },
  { prefix: '/joblowski', label: 'Joblowski' },
  { prefix: '/nutrilabel', label: 'NutriLabel' },
  { prefix: '/radio', label: 'Radio Lab' },
  { prefix: '/music', label: 'Piano & Voice' },
]

export const THEME_COOKIE = 'janki-theme'

export interface ThemePrefs {
  /** Everywhere without a choice of its own. */
  all: ThemeId
  /** Area prefix → theme. */
  apps: Record<string, ThemeId>
  /** Your own picture for the logo's icon, over every theme's: a Porcupin pin or Sketch drawing URL. */
  logo?: string
}

/** Only janki's own image URLs: they end up inside CSS url(""), so nothing that could break out of it. */
const LOGO_RE = /^\/api\/(porcupin\/pins|sketch\/drawings)\/[A-Za-z0-9_-]+\/(image|svg)(\?[A-Za-z0-9=&]*)?$/
export const isLogoUrl = (v: unknown): v is string => typeof v === 'string' && v.length < 300 && LOGO_RE.test(v)

const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v)

export function parsePrefs(raw: string | undefined | null): ThemePrefs {
  try {
    const p = JSON.parse(decodeURIComponent(raw ?? ''))
    const apps: Record<string, ThemeId> = {}
    for (const [k, v] of Object.entries(p?.apps ?? {})) if (typeof k === 'string' && k.startsWith('/') && isTheme(v)) apps[k] = v
    return { all: isTheme(p?.all) ? p.all : 'classic', apps, ...(isLogoUrl(p?.logo) ? { logo: p.logo } : {}) }
  } catch {
    return { all: 'classic', apps: {} }
  }
}

const covers = (prefix: string, path: string) =>
  path === prefix || (prefix !== '/' && path.startsWith(prefix + '/'))

/** The theme a page wears. Mirrored by THEME_SCRIPT below; change both together. */
export function themeFor(prefs: ThemePrefs, path: string): ThemeId {
  let best = ''
  let theme = prefs.all
  for (const [prefix, t] of Object.entries(prefs.apps)) {
    if (covers(prefix, path) && prefix.length > best.length) { best = prefix; theme = t }
  }
  return theme
}

/**
 * Runs in <head> before the first paint, so a themed page never flashes white.
 * Plain ES5, kept the same as themeFor.
 */
export const THEME_SCRIPT = `(function(){try{
var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=([^;]*)/);
var p=m?JSON.parse(decodeURIComponent(m[1])):{};var a=p.apps||{};var path=location.pathname;
var best='',t=p.all||'classic';
for(var k in a){if((path===k||(k!=='/'&&path.indexOf(k+'/')===0))&&k.length>best.length){best=k;t=a[k]}}
var h=document.documentElement;h.setAttribute('data-theme',t);
if(typeof p.logo==='string'&&p.logo.length<300&&new RegExp(${JSON.stringify(LOGO_RE.source)}).test(p.logo)){h.setAttribute('data-logo-custom','');h.style.setProperty('--logo-image','url("'+p.logo+'")')}
}catch(e){}})()`

export function readPrefs(): ThemePrefs {
  const m = document.cookie.match(new RegExp(`(?:^|; )${THEME_COOKIE}=([^;]*)`))
  return parsePrefs(m?.[1])
}

export function savePrefs(p: ThemePrefs) {
  document.cookie = `${THEME_COOKIE}=${encodeURIComponent(JSON.stringify(p))}; path=/; max-age=31536000; samesite=lax`
}

export function applyTheme(path = location.pathname) {
  const prefs = readPrefs()
  const h = document.documentElement
  h.setAttribute('data-theme', themeFor(prefs, path))
  if (prefs.logo) {
    h.setAttribute('data-logo-custom', '')
    h.style.setProperty('--logo-image', `url("${prefs.logo}")`)
  } else {
    h.removeAttribute('data-logo-custom')
    h.style.removeProperty('--logo-image')
  }
}
