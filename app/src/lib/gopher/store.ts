/**
 * Gopher's cases. A case is something that needs a decision: today, a cyber
 * check that fails, warns, has gone stale or was never looked at. Gopher opens
 * and closes cases on its own as the checks change; you decide what happens to
 * the ones still open. Every change is written to gopher.log and never edited.
 *
 * One live case per (source, ref). An accepted risk or a false positive stays
 * quiet until its quiet_until day, then the next sync opens it again.
 */
import { sql } from 'drizzle-orm'
import { db } from '@/db'
import { ChainError } from '@/lib/chains/errors'
import { capture } from '@/lib/chains/gtd'
import '@/lib/cyberHost'
import { latestResults } from 'cyber/server'
import { CHECKS, type CheckDef } from 'cyber/checks'

export type Severity = 'low' | 'medium' | 'high' | 'critical'
export type CaseStatus = 'open' | 'fixing' | 'accepted' | 'closed' | 'resolved'
export type Decision = 'fix' | 'accept' | 'false_positive'
export type Actor = 'you' | 'claude' | 'gopher' | 'rule'

export const SEVERITY_RANK: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1 }

export type Triage = {
  verdict: 'real' | 'noise' | 'unsure'
  why: string
  action: string
  decision: Decision
  confidence: 'low' | 'medium' | 'high'
  at: string
  model: string
}

export type CaseEvidence = {
  summary: string
  items: { label: string; value: string; ok?: boolean }[]
  ranWhere: string
  checkedAt: string | null
  source: string
  check: { id: string; title: string; why: string; steps?: string; owasp?: string; area: string; how: string; every: number }
}

/** A shadow rule's verdict on an open case. */
export type Hint = { ruleId: number; version: number; name: string; decision: Decision }

export type GopherCase = {
  id: number; source: string; ref: string; title: string; severity: Severity; status: CaseStatus
  reason: string; evidence: CaseEvidence; ai: Triage | null
  decision: Decision | null; decisionNote: string; aiAgreed: boolean | null; quietUntil: string | null; taskId: string | null
  openedAt: string; lastSeenAt: string; seenCount: number; decidedAt: string | null; closedAt: string | null
  /** 'you' or 'rule:<id>'. */
  decidedBy: string | null
  hint: Hint | null
}

export type LogEntry = { id: number; caseId: number; at: string; actor: Actor; what: string; detail: string }

const LIVE: CaseStatus[] = ['open', 'fixing']

const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString())
const day = (v: unknown) => (v == null ? null : typeof v === 'string' ? v.slice(0, 10) : new Date(v as Date).toLocaleDateString('sv-SE'))

function toCase(r: Record<string, unknown>): GopherCase {
  return {
    id: Number(r.id), source: r.source as string, ref: r.ref as string, title: r.title as string,
    severity: r.severity as Severity, status: r.status as CaseStatus, reason: r.reason as string,
    evidence: r.evidence as CaseEvidence, ai: (r.ai as Triage | null) ?? null,
    decision: (r.decision as Decision | null) ?? null, decisionNote: r.decision_note as string,
    aiAgreed: (r.ai_agreed as boolean | null) ?? null, quietUntil: day(r.quiet_until), taskId: (r.task_id as string | null) ?? null,
    openedAt: iso(r.opened_at)!, lastSeenAt: iso(r.last_seen_at)!, seenCount: Number(r.seen_count),
    decidedAt: iso(r.decided_at), closedAt: iso(r.closed_at),
    decidedBy: (r.decided_by as string | null) ?? null, hint: (r.hint as Hint | null) ?? null,
  }
}

export async function log(caseId: number, actor: Actor, what: string, detail = ''): Promise<void> {
  await db.execute(sql`INSERT INTO gopher.log (case_id, actor, what, detail) VALUES (${caseId}, ${actor}, ${what}, ${detail.slice(0, 2000)})`)
}

export async function listCases(uid: string): Promise<GopherCase[]> {
  const rows = await db.execute(sql`
    SELECT * FROM gopher.cases WHERE owner_uid = ${uid}
    ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'fixing' THEN 1 WHEN 'accepted' THEN 2 ELSE 3 END,
      CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
      opened_at DESC
    LIMIT 500`)
  return (rows.rows as Record<string, unknown>[]).map(toCase)
}

export async function getCase(uid: string, id: number): Promise<GopherCase> {
  const rows = await db.execute(sql`SELECT * FROM gopher.cases WHERE owner_uid = ${uid} AND id = ${id}`)
  const r = rows.rows[0] as Record<string, unknown> | undefined
  if (!r) throw new ChainError('No such case', 404)
  return toCase(r)
}

export async function caseLog(uid: string, id: number): Promise<LogEntry[]> {
  await getCase(uid, id)
  const rows = await db.execute(sql`SELECT * FROM gopher.log WHERE case_id = ${id} ORDER BY at, id`)
  return (rows.rows as Record<string, unknown>[]).map((r) => ({
    id: Number(r.id), caseId: Number(r.case_id), at: iso(r.at)!, actor: r.actor as Actor, what: r.what as string, detail: r.detail as string,
  }))
}

/** What a cyber check says right now: a problem with a severity, or nothing to do. */
type Finding = { severity: Severity; reason: string; evidence: CaseEvidence } | null

function checkInfo(c: CheckDef): CaseEvidence['check'] {
  return { id: c.id, title: c.title, why: c.why, steps: c.steps, owasp: c.owasp, area: c.area, how: c.how, every: c.every }
}

function findingFor(c: CheckDef, r: Awaited<ReturnType<typeof latestResults>>[string] | undefined, now: Date): Finding {
  const check = checkInfo(c)
  if (!r) {
    return {
      severity: 'low', reason: 'never checked',
      evidence: { summary: c.how === 'live' ? 'Never run. Press Run checks in Cyber.' : 'Nobody has looked at this yet.', items: [], ranWhere: '', checkedAt: null, source: 'cyber', check },
    }
  }
  const evidence: CaseEvidence = { summary: r.summary, items: r.evidence, ranWhere: r.ranWhere, checkedAt: r.checkedAt, source: `cyber · ${r.source}`, check }
  if (r.status === 'fail') return { severity: 'high', reason: 'failing', evidence }
  if (r.status === 'warn') return { severity: 'medium', reason: 'warning', evidence }
  const ageDays = (now.getTime() - new Date(r.checkedAt).getTime()) / 86_400_000
  if (ageDays > c.every) return { severity: 'low', reason: `gone stale (${Math.floor(ageDays)} days, every ${c.every})`, evidence }
  return null
}

const titleFor = (c: CheckDef) => `${c.owasp ? `${c.owasp} · ` : ''}${c.title}`

type Tally = { opened: number; resolved: number; changed: number }

/** The newest case for each ref of a source. */
async function latestBySource(uid: string, source: string): Promise<Map<string, GopherCase>> {
  const rows = await db.execute(sql`
    SELECT DISTINCT ON (ref) * FROM gopher.cases
    WHERE owner_uid = ${uid} AND source = ${source}
    ORDER BY ref, opened_at DESC`)
  return new Map((rows.rows as Record<string, unknown>[]).map((r) => [r.ref as string, toCase(r)]))
}

/**
 * One thing a source looked at, brought into the cases: a new problem opens a
 * case, a changed one is updated, one that went away resolves its case, and an
 * accepted risk or false positive whose quiet time is over opens again.
 * `f` null means the source found nothing wrong; `okSummary` says what it saw.
 */
async function reconcile(uid: string, source: string, ref: string, title: string, f: Finding, k: GopherCase | undefined, okSummary: string, t: Tally): Promise<void> {
  const today = new Date().toLocaleDateString('sv-SE')
  const live = k && LIVE.includes(k.status)

  if (!f) {
    if (live) {
      await db.execute(sql`UPDATE gopher.cases SET status = 'resolved', closed_at = now(), last_seen_at = now() WHERE id = ${k.id}`)
      await log(k.id, 'gopher', 'resolved', `Fine now: ${okSummary}`)
      t.resolved++
    }
    return
  }

  if (live) {
    const worse = SEVERITY_RANK[f.severity] > SEVERITY_RANK[k.severity]
    const better = SEVERITY_RANK[f.severity] < SEVERITY_RANK[k.severity]
    const fresh = f.evidence.checkedAt !== k.evidence.checkedAt
    if (worse || better || fresh || f.reason !== k.reason) {
      await db.execute(sql`
        UPDATE gopher.cases SET severity = ${f.severity}, reason = ${f.reason}, evidence = ${JSON.stringify(f.evidence)}::jsonb,
          last_seen_at = now(), seen_count = seen_count + 1
        WHERE id = ${k.id}`)
      if (worse) await log(k.id, 'gopher', 'worse', `${k.severity} → ${f.severity}: ${f.reason}. ${f.evidence.summary}`)
      else if (better) await log(k.id, 'gopher', 'better', `${k.severity} → ${f.severity}: ${f.reason}. ${f.evidence.summary}`)
      else await log(k.id, 'gopher', 'seen again', `${f.reason}. ${f.evidence.summary}`)
      t.changed++
    }
    return
  }

  // Quiet: an accepted risk or false positive whose day has not come.
  if (k && (k.status === 'accepted' || k.status === 'closed') && k.quietUntil && k.quietUntil > today) return

  const ins = await db.execute(sql`
    INSERT INTO gopher.cases (owner_uid, source, ref, title, severity, reason, evidence)
    VALUES (${uid}, ${source}, ${ref}, ${title}, ${f.severity}, ${f.reason}, ${JSON.stringify(f.evidence)}::jsonb)
    RETURNING id`)
  const id = Number((ins.rows[0] as { id: number }).id)
  const back = k && (k.status === 'accepted' || k.status === 'closed')
  await log(id, 'gopher', 'opened', back
    ? `Back after case #${k.id} (${k.status === 'accepted' ? 'risk accepted' : 'false positive'} until ${k.quietUntil}). ${f.reason}: ${f.evidence.summary}`
    : `${f.reason}: ${f.evidence.summary}`)
  t.opened++
}

/** Brings the cases in line with Cyber's checks. */
export async function syncFromCyber(uid: string): Promise<Tally> {
  const results = await latestResults(uid)
  const now = new Date()
  const t: Tally = { opened: 0, resolved: 0, changed: 0 }
  const latest = await latestBySource(uid, 'cyber')
  for (const c of CHECKS) {
    await reconcile(uid, 'cyber', c.id, titleFor(c), findingFor(c, results[c.id], now), latest.get(c.id), `the check passes: ${results[c.id]?.summary ?? ''}`, t)
  }
  return t
}

/**
 * A sensor's report: something outside janki looked at one thing and says
 * whether it is fine. The Railway drift check (scripts/gopher-drift.mjs) is
 * the first. Sent with an agent token that has the gopher scope.
 */
export type SensorReport = {
  source: string; ref: string; title: string
  status: 'ok' | 'warn' | 'fail' | 'error'
  summary: string
  items?: { label: string; value: string; ok?: boolean }[]
  ranWhere?: string
  why?: string; steps?: string
}

const SLUG = /^[a-z0-9][a-z0-9._-]{0,59}$/

export async function reportFinding(uid: string, body: Record<string, unknown>): Promise<{ case: GopherCase | null } & Tally> {
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
  const source = str(body.source, 60), ref = str(body.ref, 60), title = str(body.title, 200)
  if (!SLUG.test(source) || source === 'cyber') throw new ChainError('source: lowercase letters, digits, dot, dash; not "cyber"')
  if (!SLUG.test(ref)) throw new ChainError('ref: lowercase letters, digits, dot, dash')
  if (!title) throw new ChainError('A title is needed')
  const status = body.status as SensorReport['status']
  if (!['ok', 'warn', 'fail', 'error'].includes(status)) throw new ChainError('status: ok, warn, fail or error')
  const summary = str(body.summary, 1000)
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 60).map((i) => {
    const x = (i ?? {}) as Record<string, unknown>
    return { label: str(x.label, 200), value: str(x.value, 500), ...(typeof x.ok === 'boolean' ? { ok: x.ok } : {}) }
  }).filter((i) => i.label)

  const evidence: CaseEvidence = {
    summary, items, ranWhere: str(body.ranWhere, 200), checkedAt: new Date().toISOString(), source,
    check: { id: ref, title, why: str(body.why, 600), steps: str(body.steps, 600) || undefined, area: source, how: 'sensor', every: 7 },
  }
  const f: Finding = status === 'ok' ? null
    : status === 'fail' ? { severity: 'high', reason: 'failing', evidence }
    : status === 'warn' ? { severity: 'medium', reason: 'warning', evidence }
    : { severity: 'low', reason: 'the sensor could not run', evidence }

  const t: Tally = { opened: 0, resolved: 0, changed: 0 }
  const latest = await latestBySource(uid, source)
  await reconcile(uid, source, ref, title, f, latest.get(ref), summary, t)
  const now = (await latestBySource(uid, source)).get(ref) ?? null
  return { case: now, ...t }
}

export async function saveTriage(uid: string, id: number, t: Triage): Promise<GopherCase> {
  await getCase(uid, id)
  await db.execute(sql`UPDATE gopher.cases SET ai = ${JSON.stringify(t)}::jsonb WHERE id = ${id}`)
  await log(id, 'claude', 'triaged', `${t.verdict}, ${t.confidence} confidence. Suggests ${t.decision.replace('_', ' ')}. ${t.why}`)
  return getCase(uid, id)
}

const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE') }

export const DECISION_WORDS: Record<Decision, string> = { fix: 'fix it', accept: 'accept the risk', false_positive: 'false positive' }

/** Who decides: you, or a rule in auto mode. */
export type By = { kind: 'you' } | { kind: 'rule'; id: number; name: string }

/**
 * Makes a decision on an open case. Everything that decides, you or a rule,
 * comes through here, so the case and the log look the same either way.
 *   fix             a task in Next's inbox; the case closes itself when the check passes
 *   accept          the risk is accepted; quiet until a day
 *   false_positive  not a real problem; quiet until a day
 */
export async function decideAs(uid: string, did: string | null, k: GopherCase, decision: Decision, note: string, until: string | null, by: By): Promise<GopherCase> {
  if (!LIVE.includes(k.status)) throw new ChainError('This case is not open. Reopen it first.')
  const agreed = k.ai ? k.ai.decision === decision : null
  const decidedBy = by.kind === 'you' ? 'you' : `rule:${by.id}`
  const actor: Actor = by.kind === 'you' ? 'you' : 'rule'
  const who = by.kind === 'rule' ? `Rule "${by.name}": ` : ''

  if (decision === 'fix') {
    if (k.status === 'fixing') throw new ChainError('Already a task in Next')
    if (!did) throw new ChainError('Link a Bluesky account so Gopher can put the task in Next', 403)
    const detail = [
      `Gopher case #${k.id} (${k.severity}): ${k.reason}.`,
      k.evidence.summary,
      k.evidence.check.steps ? `How to check: ${k.evidence.check.steps}` : '',
      k.ai ? `Claude suggests: ${k.ai.action}` : '',
      note ? `Note: ${note}` : '',
      by.kind === 'rule' ? `Made by the Gopher rule "${by.name}".` : '',
      `The case closes itself when the check passes.`,
    ].filter(Boolean).join('\n\n')
    const taskId = await capture(did, `Fix: ${k.evidence.check.title}`, detail)
    await db.execute(sql`
      UPDATE gopher.cases SET status = 'fixing', decision = 'fix', decision_note = ${note}, ai_agreed = ${agreed},
        task_id = ${taskId}, decided_at = now(), decided_by = ${decidedBy}, hint = NULL WHERE id = ${k.id}`)
    await log(k.id, actor, 'decided', `${who}Fix it. Task in Next's inbox.${note ? ` ${note}` : ''}`)
    return getCase(uid, k.id)
  }

  if (!note) throw new ChainError(decision === 'accept' ? 'Say why the risk is acceptable' : 'Say why it is not a real problem')
  const day = until ?? addDays(decision === 'accept' ? 90 : 30)
  if (day <= new Date().toLocaleDateString('sv-SE')) throw new ChainError('Pick a day after today')
  const status: CaseStatus = decision === 'accept' ? 'accepted' : 'closed'
  await db.execute(sql`
    UPDATE gopher.cases SET status = ${status}, decision = ${decision}, decision_note = ${note}, ai_agreed = ${agreed},
      quiet_until = ${day}, decided_at = now(), closed_at = now(), decided_by = ${decidedBy}, hint = NULL WHERE id = ${k.id}`)
  await log(k.id, actor, 'decided', `${who}${decision === 'accept' ? 'Risk accepted' : 'False positive'} until ${day}. ${note}`)
  return getCase(uid, k.id)
}

/** Your decision on a case. A shadow rule's verdict on it is scored against yours. */
export async function decide(uid: string, did: string | null, id: number, body: Record<string, unknown>): Promise<GopherCase> {
  const k = await getCase(uid, id)
  const decision = body.decision as Decision
  if (!['fix', 'accept', 'false_positive'].includes(decision)) throw new ChainError('Decide fix, accept or false_positive')
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : ''
  const until = typeof body.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.until) ? body.until : null
  const out = await decideAs(uid, did, k, decision, note, until, { kind: 'you' })
  if (k.hint) {
    const same = k.hint.decision === decision
    // Only counts for the version of the rule that made the verdict.
    const counted = await db.execute(sql`
      UPDATE gopher.rules SET
        shadow_agreed = shadow_agreed + ${same ? 1 : 0},
        shadow_disagreed = shadow_disagreed + ${same ? 0 : 1},
        mode = CASE WHEN ${same} THEN mode ELSE 'shadow' END
      WHERE id = ${k.hint.ruleId} AND owner_uid = ${uid} AND version = ${k.hint.version}
      RETURNING id`)
    if (counted.rows.length) {
      await log(k.id, 'rule', same ? 'agreed' : 'disagreed',
        `Rule "${k.hint.name}" would have decided ${DECISION_WORDS[k.hint.decision]}; you decided ${DECISION_WORDS[decision]}.`)
    }
  }
  return out
}

/** Back to open, to decide again. Reopening a rule's decision takes the rule back to shadow. */
export async function reopen(uid: string, id: number, note: string): Promise<GopherCase> {
  const k = await getCase(uid, id)
  if (k.status === 'open') return k
  await db.execute(sql`
    UPDATE gopher.cases SET status = 'open', decision = NULL, decision_note = '', ai_agreed = NULL, quiet_until = NULL,
      decided_at = NULL, closed_at = NULL, decided_by = NULL, hint = NULL WHERE id = ${id}`)
  await log(id, 'you', 'reopened', note.slice(0, 1000))
  const m = /^rule:(\d+)$/.exec(k.decidedBy ?? '')
  if (m) {
    const back = await db.execute(sql`
      UPDATE gopher.rules SET mode = 'shadow', shadow_disagreed = shadow_disagreed + 1, updated_at = now()
      WHERE id = ${Number(m[1])} AND owner_uid = ${uid} RETURNING name`)
    const name = (back.rows[0] as { name?: string } | undefined)?.name
    if (name) await log(id, 'rule', 'demoted', `You reopened a decision made by rule "${name}", so it is back in shadow mode.`)
  }
  return getCase(uid, id)
}

export async function addNote(uid: string, id: number, note: string): Promise<void> {
  await getCase(uid, id)
  if (!note.trim()) throw new ChainError('Write a note')
  await log(id, 'you', 'note', note.trim().slice(0, 2000))
}

/** How often your decisions matched Claude's, by verdict: what automation will be built on. */
export async function agreement(uid: string): Promise<{ decided: number; withAi: number; agreed: number }> {
  const rows = await db.execute(sql`
    SELECT count(*) FILTER (WHERE decision IS NOT NULL) AS decided,
           count(*) FILTER (WHERE ai_agreed IS NOT NULL) AS with_ai,
           count(*) FILTER (WHERE ai_agreed) AS agreed
    FROM gopher.cases WHERE owner_uid = ${uid}`)
  const r = rows.rows[0] as Record<string, unknown>
  return { decided: Number(r.decided), withAi: Number(r.with_ai), agreed: Number(r.agreed) }
}
