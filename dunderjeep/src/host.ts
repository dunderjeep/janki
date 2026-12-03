/**
 * The host: what DunderJeep needs from the app it runs inside.
 *
 * Besides the database and who is signed in, two optional slots:
 * - `displayName`, for a host's name on a Leopardy game and a writer's name
 *   on the NaNo leaderboard. Without it, names are left blank.
 * - `complete`, a model call that returns JSON matching a schema, for
 *   generating a Leopardy board from a topic. Without it, the Generate button
 *   is hidden; a host that must not spend money (a demo) leaves it out.
 *
 * People who are not signed in can still play Leopardy and Babble as guests:
 * see ./guest.
 */
import { defineHost, type BaseHost, type HostDb } from '@janki/app-kit/host'

export type DunderjeepDb = HostDb

export type Complete = (req: { system: string; prompt: string; schema: Record<string, unknown> }) => Promise<unknown>

export type DunderjeepHost = BaseHost & {
  displayName?: (uid: string) => Promise<string | null>
  complete?: Complete
}

const slot = defineHost<DunderjeepHost>('DunderJeep')

export const setDunderjeepHost = slot.setHost
export const dunderjeepHost = slot.host
export const db: DunderjeepDb = slot.db
