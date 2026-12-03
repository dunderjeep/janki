/**
 * Gopher's automation rules: pre-approved decisions.
 *
 * A rule names some cases (source, ref prefix, why they are a case, how
 * severe, what Claude said) and the decision to make for them. It starts in
 * shadow: it only notes on a matching case what it would decide, and your own
 * decision on that case is scored against it. Auto mode is earned with
 * EARN_AT agreements and no disagreement since the rule last changed. In auto
 * a rule decides on its own, at most CAP_PER_DAY times a day, never on a
 * critical case or above its own top severity, and never while rules are
 * paused. Reopening a case a rule decided puts the rule back in shadow
 * (store.reopen).
 */
import { sql } from 'drizzle-orm'
import { db } from '@/db'
import { ChainError } from '@/lib/chains/errors'
import { didForUser, syncNotes } from '@/lib/notesHost'
import { decideAs, DECISION_WORDS, listCases, log, SEVERITY_RANK, type Decision, type GopherCase, type Severity } from './store'

export const EARN_AT = 3
export const CAP_PER_DAY = 10

const CONFIDENCE_RANK = { low: 1, medium: 2, high: 3 } as const
type Confidence = keyof typeof CONFIDENCE_RANK

/** Why a case is a case, as reason starts with: 'gone stale (40 days…)' matches 'gone stale'. */
export const REASONS = ['never checked', 'gone stale', 'warning', 'failing', 'the sensor could not run'] as const

export type RuleMatch = {
  /** 'cyber', 'tofu', … ; empty for any. */
  source?: string
  /** 'laptop.' matches laptop.encryption, laptop.updates…; empty for any. */
  refPrefix?: string
  /** Any of these; empty for any. */
  reasons?: string[]
  /** The most severe case the rule may touch. Never critical. */
  maxSeverity: Exclude<Severity, 'critical'>
  /** Claude must have triaged it with this verdict. */
  aiVerdict?: 'real' | 'noise' | 'unsure'
  /** …at least this sure. */
  aiMinConfidence?: Confidence
}

export type Rule = {
  id: number; name: string; enabled: boolean; mode: 'shadow' | 'auto'
  match: RuleMatch; action: Decision; note: string; quietDays: number
  version: number; shadowAgreed: number; shadowDisagreed: number
  fired: number; firedToday: number; createdAt: string; updatedAt: string
  /** May it go to auto now? */
  earned: boolean
}

const toRule = (r: Record<string, unknown>): Rule => {
  const today = new Date().toLocaleDateString('sv-SE')
  const firedOn = r.fired_on ? (typeof r.fired_on === 'string' ? r.fired_on.slice(0, 10) : new Date(r.fired_on as Date).toLocaleDateString('sv-SE')) : null
  const agreed = Number(r.shadow_agreed), disagreed = Number(r.shadow_disagreed)
  return {
    id: Number(r.id), name: r.name as string, enabled: r.enabled as boolean, mode: r.mode as Rule['mode'],
    match: r.match as RuleMatch, action: r.action as Decision, note: r.note as string, quietDays: Number(r.quiet_days),
    version: Number(r.version), shadowAgreed: agreed, shadowDisagreed: disagreed,
    fired: Number(r.fired), firedToday: firedOn === today ? Number(r.fired_today) : 0,
    createdAt: new Date(r.created_at as string).toISOString(), updatedAt: new Date(r.updated_at as string).toISOString(),
    earned: agreed >= EARN_AT && disagreed === 0,
  }
}

export async function listRules(uid: string): Promise<Rule[]> {
  const rows = await db.execute(sql`SELECT * FROM gopher.rules WHERE owner_uid = ${uid} ORDER BY id`)
  return (rows.rows as Record<string, unknown>[]).map(toRule)
}

async function getRule(uid: string, id: number): Promise<Rule> {
  const rows = await db.execute(sql`SELECT * FROM gopher.rules WHERE owner_uid = ${uid} AND id = ${id}`)
  if (!rows.rows[0]) throw new ChainError('No such rule', 404)
  return toRule(rows.rows[0] as Record<string, unknown>)
}

export async function rulesPaused(uid: string): Promise<boolean> {
  const rows = await db.execute(sql`SELECT rules_paused FROM gopher.prefs WHERE owner_uid = ${uid}`)
  return Boolean((rows.rows[0] as { rules_paused?: boolean } | undefined)?.rules_paused)
}

export async function setPaused(uid: string, paused: boolean): Promise<void> {
  await db.execute(sql`
    INSERT INTO gopher.prefs (owner_uid, rules_paused) VALUES (${uid}, ${paused})
    ON CONFLICT (owner_uid) DO UPDATE SET rules_paused = ${paused}`)
}

const SLUGGISH = /^[a-z0-9._-]{0,60}$/

function cleanMatch(v: unknown): RuleMatch {
  const m = (v ?? {}) as Record<string, unknown>
  const str = (x: unknown) => (typeof x === 'string' ? x.trim().toLowerCase() : '')
  const source = str(m.source), refPrefix = str(m.refPrefix)
  if (!SLUGGISH.test(source)) throw new ChainError('source: letters, digits, dot and dash')
  if (!SLUGGISH.test(refPrefix)) throw new ChainError('ref prefix: letters, digits, dot and dash')
  const reasons = (Array.isArray(m.reasons) ? m.reasons : []).filter((r): r is string => (REASONS as readonly string[]).includes(r as string))
  const maxSeverity = m.maxSeverity as RuleMatch['maxSeverity']
  if (!['low', 'medium', 'high'].includes(maxSeverity)) throw new ChainError('A rule may act on low, medium or high cases, never critical')
  const aiVerdict = ['real', 'noise', 'unsure'].includes(m.aiVerdict as string) ? (m.aiVerdict as RuleMatch['aiVerdict']) : undefined
  const aiMinConfidence = (['low', 'medium', 'high'] as const).includes(m.aiMinConfidence as Confidence) ? (m.aiMinConfidence as Confidence) : undefined
  if (!source && !refPrefix && !reasons.length && !aiVerdict) throw new ChainError('Narrow it down: a source, a ref prefix, a reason or Claude\'s verdict')
  return {
    ...(source && { source }), ...(refPrefix && { refPrefix }), ...(reasons.length && { reasons }),
    maxSeverity, ...(aiVerdict && { aiVerdict }), ...(aiMinConfidence && { aiMinConfidence }),
  }
}

function cleanRule(body: Record<string, unknown>) {
  const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim().slice(0, 100) : ''
  if (!name) throw new ChainError('Give the rule a name')
  const action = body.action as Decision
  if (!['fix', 'accept', 'false_positive'].includes(action)) throw new ChainError('Action: fix, accept or false_positive')
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
  if (action !== 'fix' && !note) throw new ChainError('Say why, for the record: it goes on every case the rule decides')
  const quietDays = Math.trunc(Number(body.quietDays ?? (action === 'accept' ? 90 : 30)))
  if (!(quietDays >= 1 && quietDays <= 365)) throw new ChainError('Quiet for 1 to 365 days')
  return { name, action, note, quietDays, match: cleanMatch(body.match) }
}

export async function createRule(uid: string, body: Record<string, unknown>): Promise<Rule> {
  const r = cleanRule(body)
  const rows = await db.execute(sql`
    INSERT INTO gopher.rules (owner_uid, name, match, action, note, quiet_days)
    VALUES (${uid}, ${r.name}, ${JSON.stringify(r.match)}::jsonb, ${r.action}, ${r.note}, ${r.quietDays})
    RETURNING *`)
  return toRule(rows.rows[0] as Record<string, unknown>)
}

/** An edit is a new rule as far as trust goes: back to shadow, scores reset. */
export async function updateRule(uid: string, id: number, body: Record<string, unknown>): Promise<Rule> {
  await getRule(uid, id)
  const r = cleanRule(body)
  await db.execute(sql`
    UPDATE gopher.rules SET name = ${r.name}, match = ${JSON.stringify(r.match)}::jsonb, action = ${r.action}, note = ${r.note},
      quiet_days = ${r.quietDays}, mode = 'shadow', version = version + 1, shadow_agreed = 0, shadow_disagreed = 0, updated_at = now()
    WHERE id = ${id} AND owner_uid = ${uid}`)
  await db.execute(sql`UPDATE gopher.cases SET hint = NULL WHERE owner_uid = ${uid} AND (hint->>'ruleId')::bigint = ${id}`)
  return getRule(uid, id)
}

export async function setMode(uid: string, id: number, mode: unknown): Promise<Rule> {
  const r = await getRule(uid, id)
  if (mode === 'auto') {
    if (!r.earned) throw new ChainError(`Not yet: it needs ${EARN_AT} agreements with no disagreement (it has ${r.shadowAgreed} and ${r.shadowDisagreed})`)
  } else if (mode !== 'shadow') throw new ChainError('Mode: shadow or auto')
  await db.execute(sql`UPDATE gopher.rules SET mode = ${mode}, updated_at = now() WHERE id = ${id} AND owner_uid = ${uid}`)
  return getRule(uid, id)
}

export async function setEnabled(uid: string, id: number, enabled: boolean): Promise<Rule> {
  await getRule(uid, id)
  await db.execute(sql`UPDATE gopher.rules SET enabled = ${enabled}, updated_at = now() WHERE id = ${id} AND owner_uid = ${uid}`)
  if (!enabled) await db.execute(sql`UPDATE gopher.cases SET hint = NULL WHERE owner_uid = ${uid} AND (hint->>'ruleId')::bigint = ${id}`)
  return getRule(uid, id)
}

export async function deleteRule(uid: string, id: number): Promise<void> {
  await getRule(uid, id)
  await db.execute(sql`UPDATE gopher.cases SET hint = NULL WHERE owner_uid = ${uid} AND (hint->>'ruleId')::bigint = ${id}`)
  await db.execute(sql`DELETE FROM gopher.rules WHERE id = ${id} AND owner_uid = ${uid}`)
}

/** Does this rule cover this case? */
export function matches(r: Rule, k: GopherCase): boolean {
  const m = r.match
  if (k.severity === 'critical' || SEVERITY_RANK[k.severity] > SEVERITY_RANK[m.maxSeverity]) return false
  if (m.source && k.source !== m.source) return false
  if (m.refPrefix && !k.ref.startsWith(m.refPrefix)) return false
  if (m.reasons?.length && !m.reasons.some((x) => k.reason.startsWith(x))) return false
  if (m.aiVerdict) {
    if (!k.ai || k.ai.verdict !== m.aiVerdict) return false
    if (m.aiMinConfidence && CONFIDENCE_RANK[k.ai.confidence] < CONFIDENCE_RANK[m.aiMinConfidence]) return false
  }
  return true
}

/** A rule filled in from a case you decided: the starting point for "make a rule from this". */
export function ruleFromCase(k: GopherCase): Record<string, unknown> {
  const reason = REASONS.find((x) => k.reason.startsWith(x))
  const dot = k.ref.indexOf('.')
  return {
    name: `${k.decision ? DECISION_WORDS[k.decision] : 'decide'}: ${k.evidence.check.title}`.slice(0, 100),
    action: k.decision ?? 'fix',
    note: k.decisionNote,
    quietDays: k.quietUntil ? Math.max(1, Math.round((new Date(k.quietUntil).getTime() - Date.now()) / 86_400_000)) : 30,
    match: {
      source: k.source,
      refPrefix: dot > 0 ? k.ref.slice(0, dot + 1) : k.ref,
      reasons: reason ? [reason] : [],
      maxSeverity: k.severity === 'critical' ? 'high' : k.severity,
      ...(k.ai && { aiVerdict: k.ai.verdict, aiMinConfidence: k.ai.confidence }),
    },
  }
}

const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE') }

/**
 * Runs the rules over the open cases. For each case the first matching
 * enabled rule (oldest first) speaks: in shadow it notes what it would
 * decide; in auto, if allowed, it decides. A case no rule covers loses any
 * old shadow note.
 */
export async function applyRules(uid: string): Promise<{ decided: number; noted: number }> {
  const rules = (await listRules(uid)).filter((r) => r.enabled)
  const open = (await listCases(uid)).filter((k) => k.status === 'open')
  if (!open.length) return { decided: 0, noted: 0 }
  const paused = await rulesPaused(uid)
  let did: string | null | undefined
  let decided = 0, noted = 0

  for (const k of open) {
    const r = rules.find((x) => matches(x, k))
    if (!r) {
      if (k.hint) await db.execute(sql`UPDATE gopher.cases SET hint = NULL WHERE id = ${k.id}`)
      continue
    }

    const canAct = r.mode === 'auto' && !paused && r.firedToday < CAP_PER_DAY
    if (canAct) {
      if (r.action === 'fix' && did === undefined) {
        did = await didForUser(uid)
        if (did) await syncNotes(did)
      }
      try {
        await decideAs(uid, did ?? null, k, r.action, r.note, r.action === 'fix' ? null : addDays(r.quietDays), { kind: 'rule', id: r.id, name: r.name })
      } catch (e) {
        await log(k.id, 'rule', 'could not decide', `Rule "${r.name}": ${(e as Error).message}`)
        continue
      }
      const today = new Date().toLocaleDateString('sv-SE')
      await db.execute(sql`
        UPDATE gopher.rules SET fired = fired + 1,
          fired_today = CASE WHEN fired_on = ${today}::date THEN fired_today + 1 ELSE 1 END, fired_on = ${today}::date
        WHERE id = ${r.id}`)
      r.firedToday++
      decided++
      continue
    }

    if (k.hint?.ruleId === r.id && k.hint.version === r.version) continue
    const hint = { ruleId: r.id, version: r.version, name: r.name, decision: r.action }
    await db.execute(sql`UPDATE gopher.cases SET hint = ${JSON.stringify(hint)}::jsonb WHERE id = ${k.id}`)
    const why = r.mode === 'auto' ? (paused ? ' (rules are paused)' : ' (it has decided its 10 for today)') : ''
    await log(k.id, 'rule', 'would decide', `Rule "${r.name}" would decide: ${DECISION_WORDS[r.action]}${why}. Your decision will be scored against it.`)
    noted++
  }
  return { decided, noted }
}
