/**
 * Mail's HTTP API. A host mounts it at /api/mail/[...path]:
 *
 *   export { GET, POST, PUT, PATCH, DELETE } from 'mail/api'
 */
import { createApi, AppError, type Route } from '@janki/app-kit/api'
import { mailHost } from './host'
import {
  accountFolders, addAccount, addRule, getMessage, listAccounts, listMessages, listRules, messageAction, processMany, processMessage, PROVIDERS, referencePlaces,
  removeAccount, removeRule, syncNow, testLogin, toProcess, updateAccount, type Decision,
} from './lib/store'
import type { Action } from './lib/imap'
import { outboxState, queueReply, undoSend, UNDO_MS } from './lib/send'

/** Everything the Mail page starts with. */
export async function mailPageData(uid: string) {
  const [accounts, messages, rules, waiting] = await Promise.all([listAccounts(uid), listMessages(uid, { todo: true }), listRules(uid), toProcess(uid)])
  return { accounts, messages, rules, waiting, undoMs: UNDO_MS, providers: PROVIDERS, targets: mailHost().send?.targets ?? [], reading: !!mailHost().reading }
}

const ACTIONS: Action[] = ['seen', 'unseen', 'archive', 'trash']

/** A decision from a request, checked: anything unknown is refused, never taken as a delete. */
function decisionFrom(v: unknown): Decision {
  const d = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  if (d.kind === 'archive' || d.kind === 'trash' || d.kind === 'keep' || d.kind === 'read') return { kind: d.kind }
  if (d.kind === 'reference' && typeof d.place === 'string' && d.place) {
    return {
      kind: 'reference', place: d.place,
      someday: typeof d.someday === 'string' ? d.someday.slice(0, 300) : undefined,
      status: typeof d.status === 'string' && d.status ? d.status.slice(0, 40) : undefined,
    }
  }
  if (d.kind === 'send' && typeof d.target === 'string') {
    return {
      kind: 'send', target: d.target,
      title: typeof d.title === 'string' ? d.title : undefined,
      when: typeof d.when === 'string' && d.when ? d.when : undefined,
      archive: d.archive !== false,
    }
  }
  throw new AppError('No such decision')
}

const routes: Route[] = [
  ['GET', 'state', async ({ uid }) => mailPageData(uid)],
  ['GET', 'messages', async ({ uid, q }) => ({
    messages: await listMessages(uid, {
      q: q.get('q') ?? undefined, accountId: q.get('account') ?? undefined,
      unread: q.get('unread') === '1', todo: q.get('todo') === '1', before: q.get('before') ?? undefined,
    }),
    waiting: await toProcess(uid),
  })],
  ['GET', 'messages/:id', async ({ uid, p }) => getMessage(uid, p.id)],
  // body: { decision: Decision, always?: boolean }
  ['POST', 'messages/:id/process', async ({ uid, p, body }) => {
    const b = await body()
    return processMessage(uid, p.id, decisionFrom(b.decision), b.always === true)
  }],
  // body: { ids: string[], kind: 'archive' | 'trash' | 'keep' | 'read' | 'seen' }
  ['POST', 'messages/bulk', async ({ uid, body }) => {
    const b = await body()
    return processMany(uid, b.ids, { kind: String(b.kind) } as Parameters<typeof processMany>[2])
  }],
  ['GET', 'reference/places', async ({ uid }) => referencePlaces(uid)],
  ['GET', 'rules', async ({ uid }) => ({ rules: await listRules(uid) })],
  ['POST', 'rules', async ({ uid, body }) => ({ rules: await addRule(uid, await body()) })],
  ['DELETE', 'rules/:id', async ({ uid, p }) => ({ rules: await removeRule(uid, p.id) })],
  // A reply, reply to all, or forward, sent after the undo window. body: { mode, to, cc?, subject, body, archive? }
  ['POST', 'messages/:id/reply', async ({ uid, p, body }) => queueReply(uid, p.id, await body())],
  ['GET', 'outbox/:id', async ({ uid, p }) => outboxState(uid, p.id)],
  // Undo, while it is still waiting.
  ['DELETE', 'outbox/:id', async ({ uid, p }) => undoSend(uid, p.id)],
  ['POST', 'messages/:id/:action', async ({ uid, p }) => {
    if (!ACTIONS.includes(p.action as Action)) throw new AppError('No such action', 404)
    return messageAction(uid, p.id, p.action as Action)
  }],

  ['POST', 'accounts/test', async ({ body }) => ({ folders: await testLogin(await body()) })],
  ['POST', 'accounts', async ({ uid, body }) => addAccount(uid, await body())],
  ['PATCH', 'accounts/:id', async ({ uid, p, body }) => updateAccount(uid, p.id, await body())],
  ['DELETE', 'accounts/:id', async ({ uid, p }) => removeAccount(uid, p.id)],
  ['GET', 'accounts/:id/folders', async ({ uid, p }) => ({ folders: await accountFolders(uid, p.id) })],
  ['POST', 'accounts/:id/sync', async ({ uid, p }) => syncNow(uid, p.id)],
]

export const { GET, POST, PUT, PATCH, DELETE } = createApi('mail', mailHost, routes)
