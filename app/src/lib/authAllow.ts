/**
 * Who may sign in, for a janki on the open internet (like app.example.com).
 *
 * AUTH_ALLOW is a comma-separated list of `provider:accountId` entries, the
 * permanent id each provider gives an account (not an email, which can change
 * hands):
 *
 *   AUTH_ALLOW=google:115065252323103186311,bluesky:did:plc:6awoh433wevty6e2pkfs7bkp
 *
 * Find them with: SELECT provider, provider_account_id FROM auth.accounts;
 *
 * Unset or empty, anyone may sign in (the laptop's behaviour). Set, everyone
 * else is refused before any user or account row is written.
 */
export function allowList(raw = process.env.AUTH_ALLOW): Set<string> | null {
  const entries = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return entries.length ? new Set(entries) : null
}

export function maySignIn(provider: string, accountId: string | null | undefined, raw?: string): boolean {
  const allow = allowList(raw)
  if (!allow) return true
  if (!accountId) return false
  return allow.has(`${provider}:${accountId}`)
}
