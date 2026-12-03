/// <reference path="../nodemailer.d.ts" />
/**
 * Writing back: replies, replies to all, and forwards, sent over SMTP with the
 * account's own login.
 *
 * Nothing goes at once. Each email waits in the outbox for UNDO_MS, and until
 * a sender claims it, undoing takes it back. A timer set when it is queued
 * sends it; sendDue(), run every half minute by the host, catches any whose
 * timer was lost to a restart. Claiming is one UPDATE that only succeeds while
 * the email is still due, unclaimed and not undone, so an email is sent once
 * and an undo either wins or is told it was too late.
 */
import { and, eq, isNull, lte, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTransport } from 'nodemailer'
import MailComposer from 'nodemailer/lib/mail-composer'
import { AppError } from '@janki/app-kit/api'
import { db } from '../host'
import { accounts, messages, outbox, type AccountRow, type OutboxRow } from '../schema'
import { unseal } from './crypto'
import { act, appendSent } from './imap'
import { addrOf, splitAddrs } from './addrs'

/** How long an email waits before it goes: the time there is to undo it. */
export const UNDO_MS = 10_000

export type Mode = 'reply' | 'all' | 'forward'

/** Where an account sends from: as set, or worked out from its IMAP server. */
export function smtpOf(a: Pick<AccountRow, 'host' | 'port' | 'smtpHost' | 'smtpPort'>): { host: string; port: number } {
  if (a.smtpHost) return { host: a.smtpHost, port: a.smtpPort ?? 587 }
  const h = a.host.toLowerCase()
  if (h === 'imap.gmail.com') return { host: 'smtp.gmail.com', port: 465 }
  if (h === 'imap.fastmail.com') return { host: 'smtp.fastmail.com', port: 465 }
  if (h === 'outlook.office365.com') return { host: 'smtp.office365.com', port: 587 }
  // Proton Mail Bridge: IMAP on 1143, SMTP on 1025.
  if ((h === '127.0.0.1' || h === 'localhost') && a.port === 1143) return { host: a.host, port: 1025 }
  return { host: h.replace(/^imap\./, 'smtp.'), port: 587 }
}

// ── Addresses ─────────────────────────────────────────────────────────────────

/** A list of recipients, checked: each must be an address. Returns them tidy, comma-separated. */
function recipients(v: unknown, what: string, required: boolean): string {
  const s = typeof v === 'string' ? v : ''
  const parts = splitAddrs(s)
  if (required && !parts.length) throw new AppError(`Who is it ${what}?`)
  if (parts.length > 50) throw new AppError('That is more than 50 people')
  for (const p of parts) if (!addrOf(p)) throw new AppError(`“${p}” is not an email address`)
  return parts.join(', ')
}

// ── Queueing, undoing, sending ────────────────────────────────────────────────

export type OutboxView = { id: string; state: 'waiting' | 'sending' | 'sent' | 'failed' | 'undone'; sendAt: string; error: string | null }

const view = (r: OutboxRow): OutboxView => ({
  id: r.id, sendAt: r.sendAt.toISOString(), error: r.error,
  state: r.cancelledAt ? 'undone' : r.error ? 'failed' : r.sentAt ? 'sent' : r.claimedAt ? 'sending' : 'waiting',
})

/**
 * Queues a reply to (or a forward of) one of the owner's emails. It goes in
 * UNDO_MS unless undone. `archive`: archive the email it answers once sent.
 */
export async function queueReply(uid: string, messageId: string, b: Record<string, unknown>): Promise<OutboxView> {
  const mode = b.mode
  if (mode !== 'reply' && mode !== 'all' && mode !== 'forward') throw new AppError('Reply, reply to all, or forward')
  const [m] = await db.select().from(messages).where(and(eq(messages.id, messageId), eq(messages.ownerUid, uid)))
  if (!m) throw new AppError('That email is no longer here', 404)
  const to = recipients(b.to, mode === 'forward' ? 'going to' : 'to', true)
  const cc = recipients(b.cc, 'copied to', false)
  const subject = typeof b.subject === 'string' ? b.subject.replace(/[\r\n]+/g, ' ').trim().slice(0, 900) : ''
  const body = typeof b.body === 'string' ? b.body.slice(0, 200_000) : ''
  if (!body.trim() && !subject) throw new AppError('There is nothing to send')
  // A reply carries the thread along, so the other side's mail shows it in the conversation.
  const threaded = mode !== 'forward' && m.messageId
  const [row] = await db.insert(outbox).values({
    id: nanoid(), ownerUid: uid, accountId: m.accountId, messageId: m.id, mode, toAddrs: to, ccAddrs: cc, subject, body,
    inReplyTo: threaded ? m.messageId : null,
    refs: threaded ? [...m.refs.split(/\s+/).filter(Boolean), m.messageId!].slice(-20).join(' ') : '',
    archive: b.archive === true, sendAt: new Date(Date.now() + UNDO_MS),
  }).returning()
  setTimeout(() => void sendDue().catch((err) => console.error('[mail] send', err)), UNDO_MS + 250)
  return view(row)
}

/** Takes it back, if it hasn't gone. Too late once a sender has claimed it. */
export async function undoSend(uid: string, id: string): Promise<OutboxView> {
  const [r] = await db.update(outbox).set({ cancelledAt: new Date() })
    .where(and(eq(outbox.id, id), eq(outbox.ownerUid, uid), isNull(outbox.claimedAt), isNull(outbox.cancelledAt))).returning()
  if (r) return view(r)
  const [now] = await db.select().from(outbox).where(and(eq(outbox.id, id), eq(outbox.ownerUid, uid)))
  if (!now) throw new AppError('No such email', 404)
  if (now.cancelledAt) return view(now)
  throw new AppError('Too late: it has gone', 409)
}

export async function outboxState(uid: string, id: string): Promise<OutboxView> {
  const [r] = await db.select().from(outbox).where(and(eq(outbox.id, id), eq(outbox.ownerUid, uid)))
  if (!r) throw new AppError('No such email', 404)
  return view(r)
}

/** Sends every email whose time has come and that nobody has undone or claimed. */
export async function sendDue(): Promise<number> {
  const claimed = await db.update(outbox).set({ claimedAt: new Date() })
    .where(and(isNull(outbox.claimedAt), isNull(outbox.cancelledAt), lte(outbox.sendAt, new Date()))).returning()
  for (const r of claimed) {
    try {
      await sendOne(r)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      await db.update(outbox).set({ error: whySend(err, message).slice(0, 500) }).where(eq(outbox.id, r.id))
    }
  }
  return claimed.length
}

/** Says, in words, why sending failed. */
function whySend(err: unknown, message: string): string {
  const e = err as { code?: string; responseCode?: number }
  if (e.code === 'EAUTH') return 'The mail server refused the login for sending. For Gmail, use an app password.'
  if (e.code === 'ECONNECTION' || e.code === 'ETIMEDOUT' || e.code === 'ESOCKET') return `Could not reach the server to send: ${message}`
  if (e.code === 'EENVELOPE') return `The server would not take those recipients: ${message}`
  return message
}

async function sendOne(r: OutboxRow) {
  const [a] = await db.select().from(accounts).where(eq(accounts.id, r.accountId))
  if (!a) throw new Error('The mailbox it was going from has been removed')
  const smtp = smtpOf(a)
  const raw = await new MailComposer({
    from: { address: a.address, name: a.label !== a.address ? a.label : undefined },
    to: r.toAddrs, cc: r.ccAddrs || undefined, subject: r.subject, text: r.body, date: new Date(),
    inReplyTo: r.inReplyTo ?? undefined, references: r.refs || undefined,
  }).compile().build()
  const envelope = {
    from: a.address,
    to: [...splitAddrs(r.toAddrs), ...splitAddrs(r.ccAddrs)].map(addrOf).filter((x): x is string => !!x),
  }
  const t = createTransport({
    host: smtp.host, port: smtp.port, secure: smtp.port === 465, requireTLS: smtp.port === 587,
    auth: { user: a.username, pass: unseal(a.secret) },
    connectionTimeout: 20_000, greetingTimeout: 15_000, socketTimeout: 60_000,
  })
  try {
    await t.sendMail({ envelope, raw })
  } finally {
    t.close()
  }
  await db.update(outbox).set({ sentAt: new Date() }).where(eq(outbox.id, r.id))

  // After it has gone: a copy in Sent (Gmail keeps its own), the original marked answered, and archived if asked.
  if (!/(^|\.)gmail\.com$|(^|\.)googlemail\.com$/i.test(smtp.host)) await appendSent(a, raw).catch((err) => console.error('[mail] sent copy', err instanceof Error ? err.message : err))
  if (!r.messageId) return
  const [m] = await db.select().from(messages).where(and(eq(messages.id, r.messageId), isNull(messages.removedAt)))
  if (!m) return
  if (r.mode !== 'forward') await act(a, m, 'answered').catch(() => undefined)
  // Answered counts as dealt with; archived as well, it leaves the lists. A failed archive leaves it where it is.
  const archived = r.archive && await act(a, m, 'archive').then(() => true, (err) => {
    console.error('[mail] archive after send', err instanceof Error ? err.message : err)
    return false
  })
  await db.update(messages).set({ processedAt: sql`coalesce(${messages.processedAt}, now())`, ...(archived ? { removedAt: new Date() } : {}) })
    .where(eq(messages.id, m.id))
}
