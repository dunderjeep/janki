/** Email addresses in headers and in what people type: used on the server and in the page. */

/** "Ann <a@x.no>, b@y.no" → its parts, commas inside quotes kept. */
export function splitAddrs(s: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  let angle = false
  for (const ch of s) {
    if (ch === '"') quoted = !quoted
    else if (ch === '<') angle = true
    else if (ch === '>') angle = false
    if ((ch === ',' || ch === ';') && !quoted && !angle) { if (cur.trim()) out.push(cur.trim()); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

const EMAIL = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]+$/

/** The bare address of "Ann <a@x.no>" or "a@x.no", lower-cased; null when it isn't one. */
export function addrOf(part: string): string | null {
  const m = /<([^<>]+)>\s*$/.exec(part)
  const a = (m ? m[1] : part).trim().toLowerCase()
  return EMAIL.test(a) ? a : null
}
