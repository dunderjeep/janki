/**
 * Check of agent tokens and /api/agent over HTTP, against a running janki
 * (best with JANKI_LOCKDOWN=1, as on Railway), and of scripts/janki-mcp.mjs.
 * Makes throwaway tokens and one throwaway step, and removes them after.
 *
 *   cd app && set -a && . ./.env.local && set +a && JANKI_URL=http://localhost:3055 npx tsx scripts/check-agent.ts
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import pg from 'pg'

const BASE = process.env.JANKI_URL ?? 'http://localhost:3055'
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

async function makeToken(uid: string, scopes: string[]) {
  const token = `jk_${randomBytes(32).toString('base64url')}`
  const id = `check-${randomBytes(4).toString('hex')}`
  await pool.query(
    `insert into agent.tokens (id, owner_uid, name, token_hash, prefix, scopes) values ($1, $2, 'check-agent', $3, $4, $5)`,
    [id, uid, createHash('sha256').update(token).digest('hex'), token.slice(0, 9), scopes])
  return token
}

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  })
  const text = await res.text()
  let json: any = null
  try { json = JSON.parse(text) } catch { /* not json */ }
  return { status: res.status, json, text }
}

/** Talks MCP to the connector: initialize, list tools, one call. */
function mcp(token: string, calls: { method: string; params?: unknown }[]): Promise<any[]> {
  return new Promise((done, fail) => {
    const child = spawn('node', [resolve(__dirname, '../../scripts/janki-mcp.mjs')], { env: { ...process.env, JANKI_URL: BASE, JANKI_TOKEN: token } })
    const out: any[] = []
    let buf = ''
    child.stdout.on('data', (d) => {
      buf += d
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        out.push(JSON.parse(buf.slice(0, i)))
        buf = buf.slice(i + 1)
        if (out.length === calls.length) { child.kill(); done(out.sort((a, b) => a.id - b.id)) }
      }
    })
    child.on('error', fail)
    setTimeout(() => { child.kill(); fail(new Error(`MCP timed out with ${out.length}/${calls.length} answers`)) }, 60_000)
    calls.forEach((c, n) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n + 1, ...c }) + '\n'))
  })
}

async function main() {
  const { rows } = await pool.query(`select user_id from auth.accounts where provider_account_id like 'did:%' limit 1`)
  assert.ok(rows[0], 'needs a user with a linked Bluesky account')
  const uid = rows[0].user_id as string
  let stepId: string | null = null
  const full = await makeToken(uid, ['chains', 'bills'])
  try {
    // No token, a made-up token, and a session-only route without a session.
    assert.equal((await call('GET', '/api/agent')).status, 401)
    assert.equal((await call('GET', '/api/agent/projects/money', `jk_${'x'.repeat(43)}`)).status, 401)
    assert.equal((await call('GET', '/api/agent/projects/money', 'Basic abc')).status, 401)
    assert.equal((await call('GET', '/api/settings/agent-tokens')).status, 401)
    console.log('✓ no token, a wrong token and no session are refused')

    const who = await call('GET', '/api/agent', full)
    assert.equal(who.status, 200, who.text)
    assert.deepEqual(who.json.scopes, ['chains', 'bills'])

    // Scope: a bills-only token cannot touch the outlines.
    const billsOnly = await makeToken(uid, ['bills'])
    assert.equal((await call('GET', '/api/agent/projects/money', billsOnly)).status, 403)
    assert.equal((await call('POST', '/api/agent/chains/money', billsOnly, { op: 'add', place: 'last', title: 'x' })).status, 403)
    assert.equal((await call('GET', '/api/agent/bills', billsOnly)).status, 200)
    console.log('✓ scopes hold: a bills-only token gets 403 on Dough')

    const money = await call('GET', '/api/agent/projects/money', full)
    assert.equal(money.status, 200, money.text)
    assert.ok(Array.isArray(money.json.projects) && money.json.projects.length > 0)
    const project = money.json.projects.find((p: any) => p.state === 'active')
    assert.ok(project, 'an active project')
    console.log(`✓ projects: ${money.json.projects.length} in money; needs a move: ${money.json.projects.filter((p: any) => p.needsMove).map((p: any) => p.title).join(', ') || 'none'}`)
    assert.equal((await call('GET', '/api/agent/projects/life', full)).status, 200)
    assert.equal((await call('GET', '/api/agent/projects/nope', full)).status, 404)

    // Add a step, tick it, see it counted done, delete it.
    const added = await call('POST', '/api/agent/chains/money', full, { op: 'add', place: 'last', anchor: project.id, title: 'check-agent throwaway step' })
    assert.equal(added.status, 200, added.text)
    stepId = added.json.id
    let p = (await call('GET', '/api/agent/projects/money', full)).json.projects.find((x: any) => x.id === project.id)
    assert.ok(p.steps.some((s: any) => s.id === stepId && s.todo === 'TODO'))
    assert.equal((await call('POST', '/api/agent/chains/money', full, { op: 'set', id: stepId, field: 'todo', value: 'DONE' })).status, 200)
    p = (await call('GET', '/api/agent/projects/money?done=1', full)).json.projects.find((x: any) => x.id === project.id)
    const ticked = p.steps.find((s: any) => s.id === stepId)
    assert.equal(ticked?.todo, 'DONE')
    assert.equal((await call('POST', '/api/agent/chains/money', full, { op: 'set', id: stepId, field: 'nope', value: 'x' })).status, 400)
    assert.equal((await call('POST', '/api/agent/chains/money', full, { op: 'delete', id: stepId })).status, 200)
    stepId = null
    p = (await call('GET', '/api/agent/projects/money?done=1', full)).json.projects.find((x: any) => x.id === project.id)
    assert.ok(!p.steps.some((s: any) => s.title === 'check-agent throwaway step'))
    console.log(`✓ add, tick, bad field refused, delete: in "${project.title}"`)

    // Tee-up: a step teed up for today puts its project on the badge; teed up for tomorrow, it is off today.
    const teeProject = money.json.projects.find((x: any) => x.state === 'active' && !x.needsMove) ?? project
    const tee = await call('POST', '/api/agent/chains/money', full, { op: 'add', place: 'last', anchor: teeProject.id, title: 'check-agent tee-up step' })
    assert.equal(tee.status, 200, tee.text)
    stepId = tee.json.id
    const today = money.json.today as string
    assert.match(today, /^\d{4}-\d{2}-\d{2}$/)
    const teedToday = await call('POST', '/api/agent/close', full, { stepId, day: today })
    assert.equal(teedToday.status, 200, teedToday.text)
    let m = (await call('GET', '/api/agent/projects/money', full)).json
    let need = m.needsMove.find((n: any) => n.frontId === teeProject.id)
    assert.equal(need?.kind, 'teed', JSON.stringify(m.needsMove))
    assert.equal(m.projects.find((x: any) => x.id === teeProject.id).needsMove, 'teed up for today')
    assert.equal(need.step.id, stepId)
    assert.equal((await call('POST', '/api/agent/close', full, { stepId, day: 'soon' })).status, 400)
    const plan = await call('GET', '/api/agent/close', full)
    assert.equal(plan.status, 200, plan.text)
    const planned = plan.json.fronts.find((f: any) => f.id === teeProject.id)
    assert.ok(planned?.options.some((o: any) => o.id === stepId), 'the teed step is an option')
    assert.equal(plan.json.fronts.some((f: any) => money.json.projects.find((x: any) => x.id === f.id)?.state !== 'active'), false, 'only active projects')
    const closed = await call('POST', '/api/agent/close', full, { picks: [{ frontId: teeProject.id, stepId }] })
    assert.equal(closed.status, 200, closed.text)
    assert.equal(closed.json.tomorrow, plan.json.tomorrow)
    m = (await call('GET', '/api/agent/projects/money', full)).json
    assert.ok(!m.needsMove.some((n: any) => n.frontId === teeProject.id), 'teed up for tomorrow: off today\'s badge')
    assert.ok(m.projects.find((x: any) => x.id === teeProject.id).steps.some((s: any) => s.id === stepId && s.scheduled?.includes(plan.json.tomorrow)))
    assert.equal((await call('POST', '/api/agent/close', full, { picks: [{ frontId: money.json.projects.find((x: any) => x.id !== teeProject.id).id, stepId }] })).status, 409)
    assert.equal((await call('POST', '/api/agent/chains/money', full, { op: 'delete', id: stepId })).status, 200)
    stepId = null
    console.log(`✓ tee-up: today puts "${teeProject.title}" on the badge as teed up; close today moves it to ${plan.json.tomorrow} and off; a step from another project is refused`)

    const next = await call('GET', '/api/agent/next', full)
    assert.equal(next.status, 200, next.text)
    assert.ok(Array.isArray(next.json.next))
    const bills = await call('GET', '/api/agent/bills', full)
    assert.equal(bills.status, 200, bills.text)
    assert.ok(Array.isArray(bills.json.open))
    assert.equal((await call('POST', '/api/agent/bills', full, { payee: 'x', due: 'soon' })).status, 400)
    console.log(`✓ next (${next.json.next.length} actions) and bills (${bills.json.open.length} open); a bad bill is refused`)

    // The connector, as Claude Code drives it.
    const [init, list, projects, bad, closePlan] = await mcp(full, [
      { method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '0' } } },
      { method: 'tools/list' },
      { method: 'tools/call', params: { name: 'janki_projects', arguments: { domain: 'money' } } },
      { method: 'tools/call', params: { name: 'janki_done', arguments: { domain: 'money', id: '00000000-0000-0000-0000-000000000000' } } },
      { method: 'tools/call', params: { name: 'janki_close_today', arguments: {} } },
    ])
    assert.equal(init.result.serverInfo.name, 'janki')
    assert.ok(list.result.tools.length >= 9)
    assert.ok(!projects.result.isError, projects.result.content[0].text)
    assert.ok(JSON.parse(projects.result.content[0].text).projects.length > 0)
    assert.equal(bad.result.isError, true)
    assert.ok(!closePlan.result.isError, closePlan.result.content[0].text)
    assert.ok(Array.isArray(JSON.parse(closePlan.result.content[0].text).fronts))
    assert.ok(list.result.tools.some((t: any) => t.name === 'janki_tee_up'))
    assert.ok(['janki_site_layout', 'janki_site_layout_save', 'janki_site_copy', 'janki_site_copy_save', 'janki_site_publish'].every((n) => list.result.tools.some((t: any) => t.name === n)))
    console.log(`✓ MCP: ${list.result.tools.length} tools; janki_projects answers; an unknown id comes back as a tool error ("${bad.result.content[0].text}")`)

    // Sites: the scope is needed; the layout and copy read; stale saves and publishes are refused, nothing written.
    assert.equal((await call('GET', '/api/agent/sites/cc/layout', full)).status, 403)
    const sites = await makeToken(uid, ['sites'])
    assert.equal((await call('GET', '/api/agent/projects/money', sites)).status, 403)
    const layout = await call('GET', '/api/agent/sites/cc/layout', sites)
    assert.equal(layout.status, 200, layout.text)
    assert.ok(Array.isArray(layout.json.blocks) && Number.isInteger(layout.json.version))
    const v = layout.json.version
    const stale = await call('PUT', '/api/agent/sites/cc/layout', sites, { blocks: layout.json.blocks, version: v + 1 })
    assert.equal(stale.status, 409, stale.text)
    assert.equal((await call('POST', '/api/agent/sites/cc/layout', sites, { version: v + 1 })).status, 409)
    const resaved = await call('PUT', '/api/agent/sites/cc/layout', sites, { blocks: layout.json.blocks, version: v })
    assert.equal(resaved.status, 200, resaved.text)
    assert.ok(Number.isInteger(resaved.json.version))
    assert.equal((await call('GET', '/api/agent/sites/nope/layout', sites)).status, 404)
    const copy = await call('GET', '/api/agent/sites/cc/copy', sites)
    assert.equal(copy.status, 200, copy.text)
    assert.ok(/# Projects/i.test(copy.json.markdown))
    // Only an org-file doc has a sha to check; a plain doc would really be saved, so it is not tried.
    if (copy.json.sha) {
      const staleCopy = await call('PUT', '/api/agent/sites/cc/copy', sites, { markdown: copy.json.markdown + '\nx', expectedSha: 'not-the-sha' })
      assert.equal(staleCopy.status, 409, staleCopy.text)
    }
    assert.equal((await call('GET', '/api/agent/sites/cc/copy', sites)).json.markdown, copy.json.markdown)
    console.log(`✓ sites: layout v${v} (${layout.json.blocks.length} blocks) and copy "${copy.json.doc.title}" read; stale save and publish refused, nothing written`)

    // Revoked tokens stop at once.
    await pool.query(`update agent.tokens set revoked_at = now() where owner_uid = $1 and name = 'check-agent'`, [uid])
    assert.equal((await call('GET', '/api/agent', full)).status, 401)
    console.log('✓ a revoked token is refused')
  } finally {
    if (stepId) await call('POST', '/api/agent/chains/money', full, { op: 'delete', id: stepId }).catch(() => {})
    await pool.query(`delete from agent.tokens where owner_uid = $1 and name = 'check-agent'`, [uid])
    await pool.end()
  }
  console.log('All agent checks passed')
}

main().catch((e) => { console.error(e); process.exit(1) })
