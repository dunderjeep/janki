/**
 * The host: what Mail needs from the app it runs inside.
 *
 * Besides the database and who is asking, Mail needs a key to keep mailbox
 * passwords encrypted at rest. `send` is optional: a host with lists of its
 * own (janki: Next) turns an email into an item there; without it, those
 * buttons are not shown.
 */
import { defineHost, type BaseHost, type HostDb } from '@janki/app-kit/host'

export type MailDb = HostDb

/**
 * Where an email can be sent: the host's own lists. janki offers "task" (a
 * task in Next) and "inbox" (Next's inbox, to decide later).
 */
export type SendTarget = { key: string; label: string }

export type Send = {
  targets: SendTarget[]
  /** `when`: "YYYY-MM-DD" or "YYYY-MM-DD HH:MM", to hold it until then, if the target can. */
  put: (uid: string, target: string, item: { title: string; body: string; when?: string }) => Promise<void>
}

/**
 * Filing an email as reference: something to keep and find again, not to do.
 * The host keeps it (janki: a note, shown on the page of the place chosen) and
 * may add a someday/maybe item with it. Mail then archives the email.
 */
export type ReferencePlace = {
  key: string
  label: string
  /** Heading within the Reference picker. */
  group?: string
  /**
   * A row of its own beside Reference, searched by typing, for places too many
   * to scroll (janki: "Job", the jobs in Joblowski). Words to match the email
   * by (a company name) go in `match`.
   */
  section?: string
  match?: string[]
  /**
   * Statuses the place can be moved to as the email is filed (a job: rejected),
   * and the one it has now. Filing with another one moves it.
   */
  statuses?: { key: string; label: string }[]
  status?: string
}

export type Reference = {
  /** Where a reference can go; the first is the catch-all for "not sure where". */
  places: (uid: string) => Promise<ReferencePlace[]>
  put: (uid: string, place: string, item: { title: string; body: string; from: string; date: string | null; someday?: string; status?: string }) => Promise<{ label: string; status?: string }>
}

/**
 * Reading later: the host keeps the email whole as something to read (janki:
 * in Reading). Mail then deletes it from the mailbox.
 */
export type ReadLater = {
  put: (uid: string, item: { title: string; from: string; date: Date | null; html: string | null; text: string; messageId: string | null }) => Promise<void>
}

export type MailHost = BaseHost & {
  /** 32 bytes for AES-256-GCM. Change it and every saved password must be entered again. */
  secretKey: () => Uint8Array
  send?: Send
  reference?: Reference
  reading?: ReadLater
}

const slot = defineHost<MailHost>('Mail')

export const setMailHost = slot.setHost
export const mailHost = slot.host
export const db: MailDb = slot.db
