/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
import type { Child } from './html/jsx-runtime'
import { safeHref, type Inline, type RichText, type Text } from './parse'
import type { PostInline } from './markdown'

function node(n: Inline | PostInline): Child {
  if (typeof n === 'string') return n
  if ('code' in n) return <code>{n.code}</code>
  if ('b' in n) return <strong>{nodes(n.b)}</strong>
  if ('i' in n) return <em>{nodes(n.i)}</em>
  // the parsers already dropped unsafe links; check again so nothing else can slip one in
  if (!safeHref(n.href)) return nodes(n.c)
  return <a href={n.href}>{nodes(n.c)}</a>
}

export const nodes = (r: RichText | PostInline[]): Child => r.map(node)

/** Copy as elements, never raw HTML. */
export function Rich({ text }: { text: Text }) {
  return typeof text === 'string' ? text : nodes(text)
}
