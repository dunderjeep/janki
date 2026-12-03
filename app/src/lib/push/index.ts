/**
 * Push notifications: janki reaching your phone when no janki tab is open.
 *
 * Web Push: each device that allows notifications gives janki a subscription
 * (an endpoint at its push service plus two keys). janki signs each message
 * with its VAPID key and the push service wakes the device's service worker
 * (public/sw.js), which shows it. The payload is encrypted for the device, so
 * the push service (Apple's, for an iPhone) carries it without reading it.
 *
 * On an iPhone this works only for janki added to the Home Screen, and
 * notifications are allowed from there (Settings → Notifications).
 *
 * VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (npx web-push generate-vapid-keys) and
 * VAPID_SUBJECT (a mailto: or https: URL the push services can reach you at).
 * Without the keys janki has no push, and says so.
 */
import { sql } from 'drizzle-orm'
import webpush from 'web-push'
import { db } from '@/db'

export type PushMessage = {
  title: string
  body?: string
  /** Where tapping it goes: '/daily'. */
  url?: string
  /** A newer notification with the same tag replaces the older one. */
  tag?: string
}

export type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } }

let configured: boolean | null = null

/** The public key a browser subscribes with, or null if push is not set up. */
export function publicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null
}

function ready(): boolean {
  if (configured !== null) return configured
  const pub = publicKey(), priv = process.env.VAPID_PRIVATE_KEY?.trim()
  if (!pub || !priv) return (configured = false)
  webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@localhost', pub, priv)
  return (configured = true)
}

export const pushEnabled = () => ready()

const validTz = (tz: unknown): string => {
  if (typeof tz !== 'string' || !tz) return 'UTC'
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz } catch { return 'UTC' }
}

/** Keeps a device's subscription; a device subscribing again replaces its old row. */
export async function subscribe(did: string, sub: Subscription, tz: unknown, label: unknown): Promise<void> {
  if (!/^https:\/\//.test(sub?.endpoint ?? '') || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('Not a push subscription')
  const name = typeof label === 'string' ? label.slice(0, 80) : ''
  await db.execute(sql`
    insert into push.subscriptions (endpoint, owner_did, p256dh, auth, tz, label)
    values (${sub.endpoint}, ${did}, ${sub.keys.p256dh}, ${sub.keys.auth}, ${validTz(tz)}, ${name})
    on conflict (endpoint) do update set owner_did = excluded.owner_did, p256dh = excluded.p256dh,
      auth = excluded.auth, tz = excluded.tz, label = excluded.label`)
}

export async function unsubscribe(did: string, endpoint: string): Promise<void> {
  await db.execute(sql`delete from push.subscriptions where owner_did = ${did} and endpoint = ${endpoint}`)
}

type Row = { endpoint: string; p256dh: string; auth: string; tz: string; label: string; created_at: string }

export async function devices(did: string): Promise<Row[]> {
  const { rows } = await db.execute(sql`
    select endpoint, p256dh, auth, tz, label, created_at from push.subscriptions
    where owner_did = ${did} order by created_at`)
  return rows as Row[]
}

/** Everyone with a device to push to, with the time zone of their newest device. */
export async function owners(): Promise<{ did: string; tz: string }[]> {
  const { rows } = await db.execute(sql`
    select distinct on (owner_did) owner_did as did, tz from push.subscriptions
    order by owner_did, created_at desc`)
  return rows as { did: string; tz: string }[]
}

/**
 * Sends a message to every device of one person. A device the push service
 * says is gone (404/410: the app was removed, or permission withdrawn) is
 * forgotten. Returns how many devices took it.
 */
export async function notify(did: string, msg: PushMessage): Promise<number> {
  if (!ready()) return 0
  const payload = JSON.stringify(msg)
  let sent = 0
  for (const d of await devices(did)) {
    try {
      await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { TTL: 60 * 60 })
      sent++
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) await unsubscribe(did, d.endpoint)
      else console.error('[push]', status ?? '', (err as Error).message)
    }
  }
  return sent
}

/**
 * Claims a reminder for a day: true the first time, false ever after, so it
 * is sent once however many ticks, restarts or servers see it due.
 */
export async function claim(did: string, key: string, day: string): Promise<boolean> {
  const { rows } = await db.execute(sql`
    insert into push.sent (owner_did, key, day) values (${did}, ${key}, ${day})
    on conflict do nothing returning key`)
  return rows.length > 0
}

/** Gives a claim back, when nothing could be sent, so the next tick tries again. */
export async function unclaim(did: string, key: string, day: string): Promise<void> {
  await db.execute(sql`delete from push.sent where owner_did = ${did} and key = ${key} and day = ${day}`)
}
