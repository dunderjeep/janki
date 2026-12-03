/**
 * The OWASP Top 10, 2025 edition (owasp.org/Top10/2025). Each risk is placed on
 * the One Phish map, told through the story, and tied to what janki does about
 * it and the check that shows it.
 *
 * Names and order checked against owasp.org on 30 Nov 2026. The 2025 document
 * was a release candidate when last checked; the list itself was not expected
 * to change.
 */
export type OwaspRisk = {
  code: string
  name: string
  /** One line: what goes wrong. */
  short: string
  /** A few sentences, plainly. */
  what: string
  /** The same risk, told through One Phish. */
  story: string
  /** Where it lands on the map. */
  boxes: string[]
  /** What janki does about it, today. */
  janki: string
  /** The checks that give it a status, from the checks catalogue. */
  checks: string[]
  /** New in 2025, or moved. */
  change?: string
}

export const OWASP_EDITION = '2025'

export const OWASP: OwaspRisk[] = [
  {
    code: 'A01', name: 'Broken Access Control',
    short: 'People reach data or actions that are not theirs.',
    what: 'The server lets a user act outside their permissions. Reading another user’s records by changing an ID, opening an admin page, or making the server fetch an internal address. Server-side request forgery (SSRF) was folded into this category in 2025.',
    story: 'The platform holds keys to every customer’s systems. If one customer’s analyst view could read another customer’s cases, that is A01. Least privilege on the secrets vault is the same idea.',
    boxes: ['secrets', 'collector', 'case'],
    janki: 'Middleware sends every protected page to sign-in. Each app’s API answers 401 without a session, and every query filters by owner. Porcupin’s fetcher refuses private addresses, which covers the SSRF part.',
    checks: ['janki.access'],
    change: 'Still number one. Now includes SSRF.',
  },
  {
    code: 'A02', name: 'Security Misconfiguration',
    short: 'Unsafe defaults, missing headers, things left switched on.',
    what: 'The code is fine but the setup is not. Default passwords, verbose error pages, open storage buckets, debug modes in production, and missing security headers all count.',
    story: 'Terraform builds the cloud the same way every time, so one reviewed configuration is reused everywhere. A setting clicked in by hand is how misconfiguration creeps in.',
    boxes: ['terraform', 'cloud'],
    janki: 'Railway settings are clicked in by hand. Next.js sends no security headers unless next.config.ts asks for them.',
    checks: ['janki.headers'],
    change: 'Up from fifth in 2021.',
  },
  {
    code: 'A03', name: 'Software Supply Chain Failures',
    short: 'Trusting packages, tools and builds you did not check.',
    what: 'Your app is mostly other people’s code. A vulnerable or hijacked dependency, a compromised build tool, or a pipeline that anyone can change all let an attacker in without touching your own code.',
    story: 'Every change runs through the pipeline in step 14. That pipeline is where dependencies get scanned, and it is itself a target. Its keys come from the vault, never from Git.',
    boxes: ['pipeline', 'git', 'vendors'],
    janki: 'All packages sit under one lockfile. npm audit lists known vulnerabilities, but nothing runs it automatically yet.',
    checks: ['janki.deps'],
    change: 'New in 2025. Widens 2021’s Vulnerable and Outdated Components.',
  },
  {
    code: 'A04', name: 'Cryptographic Failures',
    short: 'Data travels or rests without proper encryption.',
    what: 'Sensitive data sent over plain http, stored unencrypted, protected by weak algorithms, or exposed through leaked keys.',
    story: 'Terraform’s state file holds secrets, so it stays encrypted and remote. Logs in the SIEM must be tamper-proof. Both depend on keys handled well.',
    boxes: ['secrets', 'terraform', 'siem'],
    janki: 'The live site runs on https with a certificate managed by Railway. Secrets live in environment variables, not in the repo.',
    checks: ['janki.tls'],
  },
  {
    code: 'A05', name: 'Injection',
    short: 'Untrusted input gets run as code or as a query.',
    what: 'Input that reaches an interpreter as instructions. SQL injection, shell commands, and cross-site scripting (XSS) are the classic forms.',
    story: 'The collector parses logs that attackers can influence. A crafted email subject that breaks the parser, or worse runs as code, is injection inside the defender’s own machinery.',
    boxes: ['collector', 'siem'],
    janki: 'Drizzle sends values as query parameters. React escapes text by default. The places to watch are sql.raw() and dangerouslySetInnerHTML.',
    checks: ['janki.injection'],
    change: 'Down from third in 2021.',
  },
  {
    code: 'A06', name: 'Insecure Design',
    short: 'A flaw in the plan that no amount of careful coding fixes.',
    what: 'The design itself is missing a control. No limit on password guesses, no separation between tenants, or a workflow that trusts the client. Threat modelling at design time is the fix.',
    story: '“AI suggests, a human decides” is a design decision. So is keeping one customer’s cases apart from another’s. Leave either out and no code review will put it back.',
    boxes: ['ai', 'analyst', 'case'],
    janki: 'An app owns one schema and never reads another app’s tables. Sign-in is limited by permanent account ids, not by email.',
    checks: [],
  },
  {
    code: 'A07', name: 'Authentication Failures',
    short: 'Logins and sessions that can be guessed, stolen or reused.',
    what: 'Weak passwords, no protection against password stuffing, no second factor, or sessions that never expire and travel in unsafe cookies.',
    story: 'This is Kari’s stolen login in step 3. A second factor would have stopped the attacker at the door. The contain step resets her password and kills the sessions.',
    boxes: ['identity', 'signin'],
    janki: 'Sign-in goes through Google or Bluesky, so their second factor protects you. AUTH_ALLOW limits who may sign in at all.',
    checks: ['janki.auth', 'acct.google', 'acct.github', 'acct.railway'],
  },
  {
    code: 'A08', name: 'Software or Data Integrity Failures',
    short: 'Trusting code or data without checking it was not changed.',
    what: 'Updates that are not signed, data that is deserialised without checks, and logs or builds that someone could quietly alter.',
    story: 'An analyst must trust that the logs in the SIEM are what the sensors sent. Tamper-proof logs are integrity, the I in CIA.',
    boxes: ['siem', 'pipeline'],
    janki: 'The lockfile pins exact package versions and their hashes. Database backups exist on Railway, but restoring one has not been tested.',
    checks: ['janki.backups'],
  },
  {
    code: 'A09', name: 'Security Logging & Alerting Failures',
    short: 'Attacks happen and nobody is told.',
    what: 'Failed logins, access denials and errors are not logged, or are logged where nobody looks, or never raise an alert.',
    story: 'This is Defendable’s whole business. The collector, the SIEM, the rules and the case exist so that someone is told within minutes. Most customers have this failure, which is why they buy MDR.',
    boxes: ['collector', 'siem', 'detect', 'case'],
    janki: 'Railway keeps the logs. Nothing alerts you about failed sign-ins or errors yet.',
    checks: ['janki.alerting'],
    change: 'Renamed in 2025 to stress alerting.',
  },
  {
    code: 'A10', name: 'Mishandling of Exceptional Conditions',
    short: 'Errors that fail open, leak details or leave things half done.',
    what: 'When something goes wrong the system lets the request through, shows a stack trace, or leaves data half written. Good error handling fails closed and says little to the outside.',
    story: 'The collector must never drop data. If a vendor’s API errors at 03:00 the collector retries and records the gap. A collector that silently skips is a blind spot for an attacker.',
    boxes: ['collector', 'pipeline'],
    janki: 'app-kit turns API errors into short JSON messages. Error pages should never show a stack trace to the browser.',
    checks: ['janki.errors'],
    change: 'New in 2025.',
  },
]
