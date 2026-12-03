/**
 * The host: what Joblowski needs from the app it runs inside.
 *
 * Joblowski runs embedded in a larger app (janki) and on its own on a desktop.
 * Each host calls setJoblowskiHost() once at start-up with its database and a way
 * to know who is asking; nothing else in Joblowski knows which host it is in.
 * The mechanics are shared with every janki app, in @janki/app-kit.
 */
import { defineHost, type BaseHost, type HostDb } from '@janki/app-kit/host'

/** A Drizzle database holding the `joblowski` schema: node-postgres, PGlite, … */
export type JoblowskiDb = HostDb

/** One structured request to Claude: a system prompt, a JSON schema for the answer, and the user turn. */
export type ClaudeRequest = { model: string; system: string; schema: object; content: string; what: string }

export type JoblowskiHost = BaseHost & {
  /**
   * Optional: the host's own way of reaching Claude, returning the answer
   * matching `schema`. Left out, Joblowski calls the API with ANTHROPIC_API_KEY.
   * Throw a JoblowskiError for anything the person should see.
   */
  askClaude?: (request: ClaudeRequest) => Promise<unknown>
  /**
   * Optional: puts an appointment in the host's calendar, such as an interview
   * a job is waiting on. Left out, a wait's time is only kept on the job.
   */
  addToCalendar?: (uid: string, event: CalendarEvent) => Promise<void>
}

/** An appointment for the host's calendar: a day, a start time (HH:MM), where, and notes. */
export type CalendarEvent = { title: string; date: string; time: string; location: string | null; notes: string }

const slot = defineHost<JoblowskiHost>('Joblowski')

export const setJoblowskiHost = slot.setHost
export const joblowskiHost = slot.host
/** The host's database, looked up on each use, so modules can import it before the host is set. */
export const db: JoblowskiDb = slot.db
