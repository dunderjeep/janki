/**
 * Org `file:` links, resolved to a note path the way Emacs would find the file.
 *
 * Notes are stored by their path under the org directory ('daily/2026-11-18.org',
 * 'goals.org'). A link written in Emacs names the file one of several ways:
 *   [[file:goals.org][goals]]              relative to the file the link is in
 *   [[file:../goals.org]]                  same, from daily/
 *   [[file:~/org/goals.org]]               home-relative
 *   [[file:/home/me/org/goals.org::*Plan]] absolute, with a search option
 * All of these come down to 'goals.org'. The `::` search option is dropped: the
 * link opens the file's note, not the heading inside it.
 */

/** The org directory as Emacs links spell it; used to strip absolute and ~ forms. */
const ORG_ROOTS = [/^~\/org\//, /^\/home\/[^/]+\/org\//, /^\/Users\/[^/]+\/org\//]

/**
 * The note path a `file:` link points at, or null if the target is not a file link
 * or leaves the org directory. `from` is the path of the note the link sits in.
 */
export function orgFilePath(target: string, from = ''): string | null {
  const m = /^file:(.+)$/.exec(target.trim())
  if (!m) return null
  let p = m[1].split('::')[0]
  try { p = decodeURIComponent(p) } catch { /* a literal % — keep as written */ }

  let rooted = false
  for (const r of ORG_ROOTS) if (r.test(p)) { p = p.replace(r, ''); rooted = true; break }
  if (!rooted && (p.startsWith('/') || p.startsWith('~'))) return null

  const parts = rooted ? [] : from.split('/').slice(0, -1)
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') { if (!parts.length) return null; parts.pop() } else parts.push(seg)
  }
  return parts.length ? parts.join('/') : null
}
