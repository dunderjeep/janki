/**
 * Agent tokens (migration 0065): keys made in Settings → Agent access, so a
 * helper on the laptop can use /api/agent/* as you without a browser session.
 *
 * A token is "jk_" and 43 url-safe characters (32 random bytes). Only its
 * SHA-256 is stored, so a copy of the database does not give the tokens away.
 * Each token has scopes; a route names the one it needs.
 */
import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'

export const SCOPES = ['chains', 'bills', 'sites', 'gopher'] as const
export type Scope = (typeof SCOPES)[number]

export const SCOPE_LABELS: Record<Scope, string> = {
  chains: 'Dough and Next: read projects and steps, add, tick, move and delete steps',
  bills: 'Bills: read bills and add new ones',
  sites: 'Your websites: read and change the front page layout and the site copy doc, and publish them',
  gopher: 'Gopher: report findings from a sensor (such as the Railway drift check); opens and resolves cases, nothing else',
}

export type TokenInfo = {
  id: string
  name: string
  prefix: string
  scopes: Scope[]
  createdAt: string
  lastUsedAt: string | null
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const TOKEN = /^jk_[A-Za-z0-9_-]{43}$/

export async function createToken(uid: string, name: string, scopes: string[]): Promise<{ token: string; info: TokenInfo }> {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!clean) throw new Error('Give the token a name')
  const wanted = [...new Set(scopes)].filter((s): s is Scope => (SCOPES as readonly string[]).includes(s))
  if (wanted.length === 0) throw new Error('Pick at least one thing it may do')
  const token = `jk_${randomBytes(32).toString('base64url')}`
  const id = nanoid()
  const prefix = token.slice(0, 9)
  const { rows } = await db.execute(sql`
    insert into agent.tokens (id, owner_uid, name, token_hash, prefix, scopes)
    values (${id}, ${uid}, ${clean}, ${hash(token)}, ${prefix}, ${sql.raw(`array[${wanted.map((s) => `'${s}'`).join(',')}]::text[]`)})
    returning created_at`)
  const createdAt = new Date(rows[0].created_at as string).toISOString()
  return { token, info: { id, name: clean, prefix, scopes: wanted, createdAt, lastUsedAt: null } }
}

export async function listTokens(uid: string): Promise<TokenInfo[]> {
  const { rows } = await db.execute(sql`
    select id, name, prefix, scopes, created_at, last_used_at from agent.tokens
    where owner_uid = ${uid} and revoked_at is null order by created_at desc`)
  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    prefix: r.prefix as string,
    scopes: r.scopes as Scope[],
    createdAt: new Date(r.created_at as string).toISOString(),
    lastUsedAt: r.last_used_at ? new Date(r.last_used_at as string).toISOString() : null,
  }))
}

/** Revokes one of your tokens. True if there was one to revoke. */
export async function revokeToken(uid: string, id: string): Promise<boolean> {
  const { rows } = await db.execute(sql`
    update agent.tokens set revoked_at = now()
    where id = ${id} and owner_uid = ${uid} and revoked_at is null returning id`)
  return rows.length > 0
}

/** Whose token this is and what it may do, or null for an unknown or revoked one. */
export async function verifyToken(token: string): Promise<{ uid: string; scopes: Scope[] } | null> {
  if (!TOKEN.test(token)) return null
  const { rows } = await db.execute(sql`
    update agent.tokens set last_used_at = now()
    where token_hash = ${hash(token)} and revoked_at is null
    returning owner_uid, scopes`)
  if (rows.length === 0) return null
  return { uid: rows[0].owner_uid as string, scopes: rows[0].scopes as Scope[] }
}
