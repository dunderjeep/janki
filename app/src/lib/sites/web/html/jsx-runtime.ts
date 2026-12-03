/**
 * A JSX runtime that renders straight to an HTML string, for the public site's
 * pages (lib/sites/web). Next will not let a route handler use react-dom/server,
 * and the site's pages must not sit inside janki's root layout (its shell,
 * Tailwind and theme), so they are route handlers that build their HTML with
 * this. A file opts in with two pragmas, each in its own comment (TypeScript
 * reads the first; tsx, for the check scripts, also needs the second):
 *
 *     /** @jsxImportSource @/lib/sites/web/html *\/
 *     /** @jsxRuntime automatic *\/
 *
 * Everything is escaped: text and attribute values always, and the only way to
 * put markup in unescaped is `raw()`, used for the site's own CSS and script.
 * There is no dangerouslySetInnerHTML, no event handlers and no state: these
 * are server-rendered pages, and the little the browser does is in clientJs.ts.
 */

const HTML: unique symbol = Symbol('html')

/** Markup that is already safe. Only this module and `raw()` make one. */
export interface Html {
  readonly [HTML]: string
}

export type Child = Html | string | number | bigint | boolean | null | undefined | readonly Child[]

type Props = Record<string, unknown> & { children?: Child }
type Component = (props: never) => Child

const html = (s: string): Html => ({ [HTML]: s })

/** Trusted markup, put in as it is: the site's stylesheet and script only. */
export const raw = (s: string): Html => html(s)

export const isHtml = (v: unknown): v is Html => typeof v === 'object' && v !== null && HTML in v

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** The HTML of anything a component can return. */
export function render(c: Child): string {
  if (c === null || c === undefined || c === false || c === true) return ''
  if (typeof c === 'string') return escapeHtml(c)
  if (typeof c === 'number' || typeof c === 'bigint') return String(c)
  if (Array.isArray(c)) return (c as readonly Child[]).map(render).join('')
  if (isHtml(c)) return c[HTML]
  throw new TypeError('Not something that can be rendered')
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
/** Their text is not HTML, so it can only come in as raw(). */
const RAW_TEXT = new Set(['script', 'style'])

/** React's spellings, so the ported components read as they did. */
const ATTR_NAMES: Record<string, string> = {
  className: 'class',
  htmlFor: 'for',
  hrefLang: 'hreflang',
  dateTime: 'datetime',
  charSet: 'charset',
  crossOrigin: 'crossorigin',
  tabIndex: 'tabindex',
  maxLength: 'maxlength',
  spellCheck: 'spellcheck',
  autoComplete: 'autocomplete',
  readOnly: 'readonly',
  httpEquiv: 'http-equiv',
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
}

const TAG = /^[a-zA-Z][a-zA-Z0-9-]*$/
const ATTR = /^[a-zA-Z_:][-a-zA-Z0-9_:.]*$/

/** `{ aspectRatio: '4 / 5', WebkitMaskImage: … }` → `aspect-ratio:4 / 5;-webkit-mask-image:…` */
function styleText(style: Record<string, unknown>): string {
  return Object.entries(style)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => {
      const name = k.startsWith('--') ? k : k.replace(/^(Webkit|Moz|ms)/, (m) => `-${m.toLowerCase()}`).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)
      if (!ATTR.test(name.replace(/^-+/, ''))) throw new TypeError(`Bad style property ${k}`)
      return `${name}:${String(v)}`
    })
    .join(';')
}

function attrs(props: Props): string {
  let out = ''
  for (const [k, v] of Object.entries(props)) {
    if (k === 'children' || k === 'key' || v === undefined || v === null || v === false) continue
    const name = ATTR_NAMES[k] ?? k
    if (!ATTR.test(name) || /^on/i.test(name)) throw new TypeError(`Attribute ${k} is not allowed`)
    if (v === true) out += ` ${name}`
    else if (name === 'style' && typeof v === 'object') out += ` style="${escapeHtml(styleText(v as Record<string, unknown>))}"`
    else if (typeof v === 'string' || typeof v === 'number') out += ` ${name}="${escapeHtml(String(v))}"`
    else throw new TypeError(`Attribute ${k} must be text, a number or a boolean`)
  }
  return out
}

export function Fragment({ children }: { children?: Child }): Html {
  return html(render(children))
}

export function jsx(type: string | Component, props: Props): Html {
  if (typeof type === 'function') return html(render((type as (p: Props) => Child)(props)))
  if (!TAG.test(type)) throw new TypeError(`Bad tag ${type}`)
  const open = `<${type}${attrs(props)}>`
  if (VOID.has(type)) return html(open)
  const { children } = props
  if (RAW_TEXT.has(type)) {
    const parts = (Array.isArray(children) ? children : [children]).filter((c) => c !== undefined && c !== null && c !== false)
    if (!parts.every(isHtml)) throw new TypeError(`<${type}> takes raw() text only`)
  }
  return html(`${open}${render(children)}</${type}>`)
}

export const jsxs = jsx

type Attrs = { children?: Child; style?: Record<string, string | number | undefined>; [name: string]: unknown }

// eslint-disable-next-line @typescript-eslint/no-namespace
export declare namespace JSX {
  type Element = Html
  type ElementType = string | Component
  interface ElementChildrenAttribute {
    children: object
  }
  interface IntrinsicAttributes {
    key?: string | number
  }
  interface IntrinsicElements {
    [tag: string]: Attrs
  }
}
