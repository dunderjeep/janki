/**
 * The host: what Reading needs from the app it runs inside. The database and
 * who is asking; other apps (Mail, in janki) add to the list through the
 * shell's adapter calling addDocument. A host with projects can also take a
 * document under one (janki: a Next project's Documents tab).
 */
import type { S3Client } from '@aws-sdk/client-s3'
import { defineHost, type BaseHost, type HostDb } from '@janki/app-kit/host'

export type ReadingDb = HostDb
/** A project a document can be filed under, in the host's own words. */
export type HostProject = {
  id: string
  title: string
  group: string
  /** A block of its own in the File menu, found by typing, for places too many to list (janki: "job", the jobs in Joblowski). */
  section?: string
}

export type ReadingHost = BaseHost & {
  /** The projects a document can go under; leave out when the host has none. */
  projects?: (uid: string) => Promise<HostProject[]>
  /** Puts document `docId` on project `projectId`'s page. */
  attachToProject?: (uid: string, projectId: string, docId: string) => Promise<void>
  /**
   * A language model answering with JSON that matches `schema`: Books uses it
   * to read a reading list written by hand into books to import. Leave out
   * and the import takes one book per line instead.
   */
  complete?: (o: { system: string; prompt: string; schema: Record<string, unknown> }) => Promise<unknown>
  /**
   * A public web page, for Watching to read a link pasted in (a review, a
   * Letterboxd page) for the title it names. Only public addresses, every
   * redirect checked. Leave out and such links are read from their address alone.
   */
  fetchPage?: (url: string) => Promise<{ html: string; url: string }>
  /** A picture from a public address, for a poster a page names that no catalogue has. */
  fetchImage?: (url: string) => Promise<{ bytes: Buffer; type: string }>
  /**
   * An S3-compatible bucket for Listening's uploaded music files, under
   * `listen/<uid>/`. Leave out and Listening takes links only.
   */
  bucket?: { client: S3Client; name: string }
}

const slot = defineHost<ReadingHost>('Reading')

export const setReadingHost = slot.setHost
export const readingHost = slot.host
export const db: ReadingDb = slot.db
