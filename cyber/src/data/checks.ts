/**
 * Everything checked about your own systems. A live check runs on the server
 * when you press Run checks and probes janki from the outside. A manual check
 * is one you look at yourself and mark, with a note; it goes stale after
 * `every` days.
 */
export type Area = 'janki' | 'accounts' | 'laptop'
export type CheckDef = {
  id: string
  area: Area
  title: string
  how: 'live' | 'manual'
  /** Days before a result counts as stale. */
  every: number
  owasp?: string
  /** The One Phish box that plays this part. */
  box: string
  why: string
  /** For a manual check: what to look at. */
  steps?: string
}

export const AREAS: { id: Area; title: string; sub: string }[] = [
  { id: 'janki', title: 'janki', sub: 'The live site, probed from outside' },
  { id: 'accounts', title: 'Accounts', sub: 'The logins everything hangs on' },
  { id: 'laptop', title: 'Laptop', sub: 'Your Ubuntu machine' },
]

export const CHECKS: CheckDef[] = [
  { id: 'janki.access', area: 'janki', title: 'Protected pages and APIs refuse strangers', how: 'live', every: 7, owasp: 'A01', box: 'collector',
    why: 'Without a session, every app page should send you to sign-in and every app API should answer 401.' },
  { id: 'janki.headers', area: 'janki', title: 'Security headers', how: 'live', every: 7, owasp: 'A02', box: 'cloud',
    why: 'Headers tell the browser to stay on https, refuse framing, trust only declared content types and load scripts from known places.' },
  { id: 'janki.tls', area: 'janki', title: 'https and its certificate', how: 'live', every: 7, owasp: 'A04', box: 'cloud',
    why: 'Plain http should redirect to https, and the certificate should not be close to expiry.' },
  { id: 'janki.auth', area: 'janki', title: 'Sign-in limited and cookies locked down', how: 'live', every: 7, owasp: 'A07', box: 'signin',
    why: 'Only your accounts may sign in. Session cookies should be Secure, HttpOnly and SameSite.' },
  { id: 'janki.errors', area: 'janki', title: 'Errors say little', how: 'live', every: 7, owasp: 'A10', box: 'collector',
    why: 'A missing page should be a plain 404 with no stack trace or file paths in it.' },
  { id: 'janki.deps', area: 'janki', title: 'npm audit has no high or critical findings', how: 'manual', every: 14, owasp: 'A03', box: 'pipeline',
    why: 'Known vulnerabilities in packages are the easiest way in.', steps: 'In the janki folder run: npm audit --omit=dev. Note the high and critical counts.' },
  { id: 'janki.injection', area: 'janki', title: 'No raw SQL or raw HTML from input', how: 'manual', every: 90, owasp: 'A05', box: 'collector',
    why: 'Drizzle and React are safe by default. The exceptions are the places to read.', steps: 'Search the repo for sql.raw( and dangerouslySetInnerHTML. Check each one never takes user input.' },
  { id: 'janki.backups', area: 'janki', title: 'A database backup has been restored', how: 'manual', every: 90, owasp: 'A08', box: 'cloud',
    why: 'A backup you have never restored is a hope. Availability is the A in CIA.', steps: 'Restore the latest Railway Postgres backup into a scratch database and open a few tables.' },
  { id: 'janki.alerting', area: 'janki', title: 'Something tells you when things go wrong', how: 'manual', every: 90, owasp: 'A09', box: 'detect',
    why: 'Logs nobody reads catch nothing. You need an alert for failed sign-ins and crashes.', steps: 'Mark it fine once you get a message (email or phone) for a failed sign-in or a crash.' },
  { id: 'acct.google', area: 'accounts', title: 'Google has a second factor', how: 'manual', every: 180, owasp: 'A07', box: 'identity',
    why: 'Google signs you in to janki and holds your mail. It is Kari’s Login box.', steps: 'myaccount.google.com → Security → 2-Step Verification is on. A passkey or security key is best.' },
  { id: 'acct.github', area: 'accounts', title: 'GitHub has a second factor', how: 'manual', every: 180, owasp: 'A07', box: 'git',
    why: 'Whoever controls GitHub can change the code that runs janki.', steps: 'github.com → Settings → Password and authentication → Two-factor authentication is on.' },
  { id: 'acct.railway', area: 'accounts', title: 'Railway has a second factor', how: 'manual', every: 180, owasp: 'A07', box: 'cloud',
    why: 'Railway holds the database and every secret in its variables.', steps: 'railway.com → Account → Security → two-factor authentication is on.' },
  { id: 'acct.passwords', area: 'accounts', title: 'Passwords live in a password manager', how: 'manual', every: 180, box: 'secrets',
    why: 'One reused password turns one breach into many.', steps: 'Every important login is in your password manager and none is reused.' },
  { id: 'laptop.encryption', area: 'laptop', title: 'Disk encryption', how: 'manual', every: 365, owasp: 'A04', box: 'laptop',
    why: 'A lost laptop with an unencrypted disk is a data breach.', steps: 'Run lsblk -f and look for crypto_LUKS under your main disk.' },
  { id: 'laptop.updates', area: 'laptop', title: 'Updates installed', how: 'manual', every: 14, box: 'laptop',
    why: 'Most attacks use flaws that already have a fix.', steps: 'Run: apt list --upgradable. Install what is waiting, then mark it.' },
  { id: 'laptop.screenlock', area: 'laptop', title: 'Screen locks when you walk away', how: 'manual', every: 365, box: 'laptop',
    why: 'An unlocked laptop skips every login on this page.', steps: 'Settings → Privacy → Screen lock is on, with a short delay.' },
  { id: 'laptop.backup', area: 'laptop', title: 'Laptop files are backed up', how: 'manual', every: 30, box: 'laptop',
    why: 'Ransomware and dead disks both end the same way without a backup.', steps: 'Your backup ran in the last week and you can open a file from it.' },
]

export const CHECK_BY: Record<string, CheckDef> = Object.fromEntries(CHECKS.map((c) => [c.id, c]))
