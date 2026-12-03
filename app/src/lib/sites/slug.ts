/**
 * A writing page's slug (WRITING-AND-PINS.md): lower-case ASCII letters,
 * digits and single dashes, at most 60; æ→ae, ø→o, å→a. Pure, so the publish
 * form can show the slug a title will make before it is published.
 */
export const MAX_SLUG = 60
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const validSlug = (s: unknown): s is string => typeof s === 'string' && s.length <= MAX_SLUG && SLUG_RE.test(s)

/** Cuts to `max` without leaving a dash at the end. */
const cut = (s: string, max: number) => s.slice(0, max).replace(/-+$/, '')

export function slugify(title: string, max = MAX_SLUG): string {
  const ascii = title
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/å/g, 'a')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
  return cut(ascii.replace(/[^a-z0-9]+/g, '-').replace(/^-+/, ''), max) || 'post'
}

/** `base`, else base-2, base-3 …, the first that `taken` does not have; always within 60. */
export function freeSlug(base: string, taken: (slug: string) => boolean): string {
  if (!taken(base)) return base
  for (let i = 2; ; i++) {
    const tail = `-${i}`
    const s = `${cut(base, MAX_SLUG - tail.length)}${tail}`
    if (!taken(s)) return s
  }
}
