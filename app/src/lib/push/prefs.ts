/**
 * Opt-in push messages, per person. Each is off until turned on in
 * Settings → Notifications; a missing row is off.
 */
import { sql } from 'drizzle-orm'
import { db } from '@/db'

export const PREF_KEYS = ['dough'] as const
export type PrefKey = (typeof PREF_KEYS)[number]
export type Pref = { enabled: boolean; at: string }

export const DEFAULT_PREF: Pref = { enabled: false, at: '08:00' }

export async function prefsOf(did: string): Promise<Record<PrefKey, Pref>> {
  const { rows } = await db.execute<{ key: PrefKey; enabled: boolean; at: string }>(sql`
    select key, enabled, at from push.prefs where owner_did = ${did}`)
  const out = Object.fromEntries(PREF_KEYS.map((k) => [k, { ...DEFAULT_PREF }])) as Record<PrefKey, Pref>
  for (const r of rows) if (PREF_KEYS.includes(r.key)) out[r.key] = { enabled: r.enabled, at: r.at }
  return out
}

export async function setPref(did: string, key: unknown, enabled: unknown, at: unknown): Promise<void> {
  if (!PREF_KEYS.includes(key as PrefKey)) throw new Error('Unknown notification')
  if (typeof enabled !== 'boolean') throw new Error('enabled is true or false')
  if (typeof at !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) throw new Error('Give a time as HH:MM')
  await db.execute(sql`
    insert into push.prefs (owner_did, key, enabled, at) values (${did}, ${key as string}, ${enabled}, ${at})
    on conflict (owner_did, key) do update set enabled = excluded.enabled, at = excluded.at, updated_at = now()`)
}

/** The janki user whose notes are this DID's: push is keyed by DID, Dough by user. */
export async function userForDid(did: string): Promise<string | null> {
  const { rows } = await db.execute<{ user_id: string }>(sql`
    select user_id from auth.accounts where provider = 'bluesky' and provider_account_id = ${did} limit 1`)
  return rows[0]?.user_id ?? null
}
