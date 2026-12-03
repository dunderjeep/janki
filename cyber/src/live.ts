/**
 * The live checks. Each one probes the site from the outside, the way a
 * stranger would, and records exactly what it saw, so a status always comes
 * with its evidence.
 */
import tls from 'node:tls'
import { cyberHost, type HostFact, type Probe } from './host'
import type { Evidence } from './schema'
import type { NewResult, Status } from './store'

// Generous: a dev server compiles each route on its first visit.
const TIMEOUT = 15000

async function probe(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT), ...init })
}

const worst = (ev: Evidence[], warnOnly = false): Status =>
  ev.every((e) => e.ok !== false) ? 'ok' : warnOnly ? 'warn' : 'fail'

function failed(checkId: string, e: unknown, where: string): NewResult {
  return { checkId, status: 'fail', summary: `The check could not run: ${(e as Error).message}`, source: 'live', ranWhere: where }
}

/** A01: every protected page and API refuses someone with no session. */
async function access(base: string, probes: Probe[], where: string): Promise<NewResult> {
  const ev: Evidence[] = []
  for (const p of probes) {
    try {
      const res = await probe(base + p.path, { headers: { accept: p.expect === 'unauthorized' ? 'application/json' : 'text/html' } })
      const loc = res.headers.get('location') ?? ''
      const ok = p.expect === 'unauthorized'
        ? res.status === 401 || res.status === 403
        : (res.status >= 300 && res.status < 400 && /\/login|\/api\/auth\/signin|\/signed-out/.test(loc)) || res.status === 401
      ev.push({ label: p.path, value: `${res.status}${loc ? ` → ${loc.replace(base, '')}` : ''}`, ok })
    } catch (e) {
      ev.push({ label: p.path, value: (e as Error).message, ok: false })
    }
  }
  const bad = ev.filter((e) => e.ok === false).length
  return {
    checkId: 'janki.access', status: worst(ev), evidence: ev, source: 'live', ranWhere: where,
    summary: bad ? `${bad} of ${ev.length} paths answered a stranger.` : `All ${ev.length} paths refused a stranger.`,
  }
}

/** A02: the headers that tell a browser how to treat the site. */
async function headers(base: string, where: string): Promise<NewResult> {
  const res = await probe(base + '/', { headers: { accept: 'text/html' } })
  const h = res.headers
  const https = base.startsWith('https:')
  const csp = h.get('content-security-policy') ?? ''
  const ev: Evidence[] = [
    { label: 'Strict-Transport-Security', value: h.get('strict-transport-security') ?? (https ? 'missing' : 'not needed on http'), ok: https ? !!h.get('strict-transport-security') : undefined },
    { label: 'X-Content-Type-Options', value: h.get('x-content-type-options') ?? 'missing', ok: h.get('x-content-type-options') === 'nosniff' },
    { label: 'Framing refused', value: h.get('x-frame-options') ?? (/frame-ancestors/.test(csp) ? 'CSP frame-ancestors' : 'missing'), ok: !!h.get('x-frame-options') || /frame-ancestors/.test(csp) },
    { label: 'Referrer-Policy', value: h.get('referrer-policy') ?? 'missing', ok: !!h.get('referrer-policy') },
    { label: 'Content-Security-Policy', value: csp ? csp.slice(0, 120) : 'missing', ok: !!csp },
    // The part of a CSP that stops XSS: where scripts may come from.
    { label: 'CSP limits scripts', value: /(^|;)\s*(script-src|default-src)\b/.test(csp) ? 'yes' : csp ? 'no script-src or default-src' : 'no CSP', ok: /(^|;)\s*(script-src|default-src)\b/.test(csp) },
    { label: 'X-Powered-By hidden', value: h.get('x-powered-by') ?? 'hidden', ok: !h.get('x-powered-by') },
  ]
  const missing = ev.filter((e) => e.ok === false).length
  const onlyScripts = missing === 1 && ev.find((e) => e.label === 'CSP limits scripts')?.ok === false
  return {
    checkId: 'janki.headers', evidence: ev, source: 'live', ranWhere: where,
    status: missing === 0 ? 'ok' : missing <= 2 ? 'warn' : 'fail',
    summary: missing === 0 ? 'Every header is set, and the CSP limits scripts.'
      : onlyScripts ? 'Headers set. The CSP does not limit scripts yet, which needs nonces.'
      : `${missing} of ${ev.filter((e) => e.ok !== undefined).length} protections missing on ${new URL(base).host}/ (status ${res.status}).`,
  }
}

function certDays(host: string, port = 443): Promise<{ days: number; issuer: string; until: string }> {
  return new Promise((resolve, reject) => {
    const sock = tls.connect({ host, port, servername: host, timeout: TIMEOUT }, () => {
      const c = sock.getPeerCertificate()
      sock.end()
      if (!c?.valid_to) return reject(new Error('no certificate'))
      const until = new Date(c.valid_to)
      resolve({ days: Math.floor((until.getTime() - Date.now()) / 86_400_000), issuer: String(c.issuer?.O ?? c.issuer?.CN ?? ''), until: until.toISOString().slice(0, 10) })
    })
    sock.on('error', reject)
    sock.on('timeout', () => { sock.destroy(); reject(new Error('timed out')) })
  })
}

/** A04: http goes to https, and the certificate is healthy. */
async function transport(base: string, where: string): Promise<NewResult> {
  const url = new URL(base)
  if (url.protocol !== 'https:') {
    return { checkId: 'janki.tls', status: 'na', source: 'live', ranWhere: where, summary: `${url.host} is plain http. This check means something on the live site.`, evidence: [{ label: 'Address', value: base }] }
  }
  const ev: Evidence[] = []
  const cert = await certDays(url.hostname, Number(url.port) || 443)
  ev.push({ label: 'Certificate valid until', value: `${cert.until} (${cert.days} days)`, ok: cert.days >= 14 })
  ev.push({ label: 'Issued by', value: cert.issuer || 'unknown' })
  try {
    const res = await probe(`http://${url.host}/`)
    const loc = res.headers.get('location') ?? ''
    ev.push({ label: `http://${url.host}/`, value: `${res.status}${loc ? ` → ${loc}` : ''}`, ok: res.status >= 300 && res.status < 400 && loc.startsWith('https://') })
  } catch (e) {
    ev.push({ label: `http://${url.host}/`, value: (e as Error).message, ok: false })
  }
  const status: Status = cert.days < 7 ? 'fail' : worst(ev, true)
  return { checkId: 'janki.tls', status, evidence: ev, source: 'live', ranWhere: where, summary: status === 'ok' ? `https enforced. Certificate good for ${cert.days} days.` : 'https is not fully enforced, or the certificate is close to expiry.' }
}

/** A07: sign-in is limited, and the cookies it sets are locked down. */
async function authn(base: string, facts: HostFact[], where: string): Promise<NewResult> {
  const ev: Evidence[] = facts.filter((f) => f.check === 'janki.auth').map((f) => ({ label: f.label, value: f.value, ok: f.ok }))
  const https = base.startsWith('https:')
  const res = await probe(base + '/api/auth/csrf', { headers: { accept: 'application/json' } })
  const cookies = res.headers.getSetCookie?.() ?? []
  if (!cookies.length) ev.push({ label: 'Cookie from /api/auth/csrf', value: `none set (status ${res.status})`, ok: false })
  for (const c of cookies.slice(0, 3)) {
    const name = c.split('=')[0]
    const flags = c.split(';').slice(1).map((s) => s.trim().toLowerCase())
    const httpOnly = flags.includes('httponly')
    const secure = flags.includes('secure')
    const same = flags.find((f) => f.startsWith('samesite')) ?? ''
    ev.push({
      label: `Cookie ${name}`,
      value: [httpOnly ? 'HttpOnly' : 'not HttpOnly', secure ? 'Secure' : 'not Secure', same || 'no SameSite'].join(', '),
      ok: httpOnly && (secure || !https) && !!same,
    })
  }
  const status = worst(ev)
  return { checkId: 'janki.auth', status, evidence: ev, source: 'live', ranWhere: where, summary: status === 'ok' ? 'Sign-in is limited and its cookies are locked down.' : 'Sign-in is open to anyone, or a cookie is missing a flag.' }
}

/** A10: a page that does not exist gives a plain 404 that leaks nothing. */
async function errors(base: string, where: string, dev: boolean): Promise<NewResult> {
  const path = `/cyber-probe-${Math.random().toString(36).slice(2, 8)}`
  const res = await probe(base + path, { headers: { accept: 'text/html' } })
  const body = (await res.text()).slice(0, 200_000)
  const leaks = [
    { label: 'Stack trace lines', re: /\bat [\w.<>]+ \(.+:\d+:\d+\)/ },
    { label: 'node_modules paths', re: /node_modules\// },
    { label: 'Server file paths', re: /\/(home|app|usr\/src)\/[\w.-]+\/[\w./-]+\.(t|j)sx?/ },
  ]
  // A plain 404, or a locked site sending a stranger to sign-in: both fail closed.
  const loc = res.headers.get('location') ?? ''
  const toLogin = res.status >= 300 && res.status < 400 && /\/login|\/api\/auth\/signin/.test(loc)
  const ev: Evidence[] = [{ label: path, value: `status ${res.status}${toLogin ? ' → sign-in' : ''}`, ok: res.status === 404 || toLogin }]
  for (const l of leaks) ev.push({ label: l.label, value: l.re.test(body) ? 'found in the page' : 'none', ok: !l.re.test(body) })
  const status = worst(ev)
  // A dev server's pages name its own files for the dev tools: true, and meaningless here.
  if (dev && status !== 'ok' && new URL(base).hostname === 'localhost') {
    return { checkId: 'janki.errors', status: 'na', evidence: ev, source: 'live', ranWhere: where, summary: 'A dev server shows its file paths on purpose. Probe the live site to judge this.' }
  }
  return { checkId: 'janki.errors', status, evidence: ev, source: 'live', ranWhere: where, summary: status === 'ok' ? (toLogin ? 'An unknown page sends a stranger to sign-in and gives nothing away.' : 'A missing page is a plain 404 that gives nothing away.') : 'The error page says more than it should.' }
}

/** Runs every live check against the host's public address. */
export async function runLive(): Promise<NewResult[]> {
  const host = cyberHost()
  const base = host.selfUrl().replace(/\/+$/, '')
  const where = `${host.where()} → ${base}`
  const facts = host.facts?.() ?? []
  const runs: [string, () => Promise<NewResult>][] = [
    ['janki.access', () => access(base, host.probes, where)],
    ['janki.headers', () => headers(base, where)],
    ['janki.tls', () => transport(base, where)],
    ['janki.auth', () => authn(base, facts, where)],
    ['janki.errors', () => errors(base, where, host.dev?.() ?? false)],
  ]
  // One at a time, so the checks never crowd the server they are probing.
  const out: NewResult[] = []
  for (const [id, run] of runs) out.push(await run().catch((e) => failed(id, e, where)))
  return out
}
