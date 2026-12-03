import type { NextRequest } from 'next/server'
import { asUser } from '@/lib/chains/route'
import { ChainError } from '@/lib/chains/errors'
import { didForUser, syncNotes } from '@/lib/notesHost'
import { addNote, agreement, caseLog, decide, getCase, listCases, reopen, syncFromCyber } from '@/lib/gopher/store'
import { triage } from '@/lib/gopher/triage'
import {
  applyRules, CAP_PER_DAY, createRule, deleteRule, EARN_AT, listRules, REASONS, ruleFromCase, rulesPaused, setEnabled, setMode, setPaused, updateRule,
} from '@/lib/gopher/rules'

export const dynamic = 'force-dynamic'
// Triage all asks Claude once per case, one after another.
export const maxDuration = 300

/**
 * GET                                          { cases, agreement }   after pulling in the cyber checks
 * GET ?log=<id>                                { log }
 * POST { op: 'sync' }                          { synced, cases, agreement }
 *      { op: 'triage', id }                    { case }   Claude's opinion, nothing decided
 *      { op: 'triageAll' }                     { triaged, cases }   open cases Claude has not seen, up to 8
 *      { op: 'decide', id, decision, note?, until? }   fix | accept | false_positive
 *      { op: 'reopen', id, note? }
 *      { op: 'note', id, note }
 *      { op: 'rules' }                         { rules, paused, earnAt, capPerDay, reasons }
 *      { op: 'ruleDraft', id }                 { draft }   a rule filled in from a decided case
 *      { op: 'ruleCreate', rule }              new rules start in shadow
 *      { op: 'ruleUpdate', id, rule }          back to shadow, scores reset
 *      { op: 'ruleMode', id, mode }            shadow | auto (auto only once earned)
 *      { op: 'ruleEnabled', id, enabled }
 *      { op: 'ruleDelete', id }
 *      { op: 'pause', paused }                 stops every rule in auto
 * Rules run after a sync and after triage.
 */
export async function GET(req: NextRequest) {
  return asUser(async (uid) => {
    const logId = req.nextUrl.searchParams.get('log')
    if (logId) return { log: await caseLog(uid, idOf(logId)) }
    await syncFromCyber(uid)
    await applyRules(uid)
    return { cases: await listCases(uid), agreement: await agreement(uid) }
  })
}

function idOf(v: unknown): number {
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1) throw new ChainError('Which case?')
  return n
}

export async function POST(req: NextRequest) {
  return asUser(async (uid) => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const note = typeof body.note === 'string' ? body.note : ''
    switch (body.op) {
      case 'sync': {
        const synced = await syncFromCyber(uid)
        const ruled = await applyRules(uid)
        return { synced, ruled, cases: await listCases(uid), agreement: await agreement(uid) }
      }
      case 'triage': {
        const id = idOf(body.id)
        await triage(uid, id)
        await applyRules(uid)
        return { case: await getCase(uid, id) }
      }
      case 'triageAll': {
        const todo = (await listCases(uid)).filter((k) => k.status === 'open' && !k.ai).slice(0, 8)
        let triaged = 0
        for (const k of todo) { await triage(uid, k.id); triaged++ }
        const ruled = await applyRules(uid)
        return { ruled, triaged, left: (await listCases(uid)).filter((k) => k.status === 'open' && !k.ai).length, cases: await listCases(uid) }
      }
      case 'decide': {
        let did: string | null = null
        if (body.decision === 'fix') {
          did = await didForUser(uid)
          if (did) await syncNotes(did)
        }
        return { case: await decide(uid, did, idOf(body.id), body), agreement: await agreement(uid) }
      }
      case 'reopen':
        return { case: await reopen(uid, idOf(body.id), note) }
      case 'note':
        await addNote(uid, idOf(body.id), note)
        return { ok: true }
      case 'rules':
        return rulesState(uid)
      case 'ruleDraft': {
        const k = await getCase(uid, idOf(body.id))
        if (!k.decision) throw new ChainError('Decide the case first; the rule starts from your decision')
        return { draft: ruleFromCase(k) }
      }
      case 'ruleCreate':
        await createRule(uid, (body.rule ?? {}) as Record<string, unknown>)
        await applyRules(uid)
        return rulesState(uid)
      case 'ruleUpdate':
        await updateRule(uid, idOf(body.id), (body.rule ?? {}) as Record<string, unknown>)
        await applyRules(uid)
        return rulesState(uid)
      case 'ruleMode':
        await setMode(uid, idOf(body.id), body.mode)
        await applyRules(uid)
        return rulesState(uid)
      case 'ruleEnabled':
        await setEnabled(uid, idOf(body.id), body.enabled === true)
        await applyRules(uid)
        return rulesState(uid)
      case 'ruleDelete':
        await deleteRule(uid, idOf(body.id))
        return rulesState(uid)
      case 'pause':
        await setPaused(uid, body.paused === true)
        await applyRules(uid)
        return rulesState(uid)
      default:
        throw new ChainError('Unknown op')
    }
  })
}

async function rulesState(uid: string) {
  return {
    rules: await listRules(uid), paused: await rulesPaused(uid), earnAt: EARN_AT, capPerDay: CAP_PER_DAY, reasons: REASONS,
    cases: await listCases(uid), agreement: await agreement(uid),
  }
}
