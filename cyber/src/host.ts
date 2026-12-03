/**
 * The host: what Cyber needs from the app it runs inside. The database and who
 * is asking; the public address to probe; which of its paths must refuse a
 * stranger; and facts about its own set-up that only it can see.
 */
import { defineHost, type BaseHost, type HostDb } from '@janki/app-kit/host'

export type CyberDb = HostDb

/** A path that must refuse someone who is not signed in. */
export type Probe = {
  path: string
  /** 'unauthorized': an API answering 401 or 403. 'login': a page redirecting to sign-in. */
  expect: 'unauthorized' | 'login'
}

/** Something the host knows about itself: "sign-in is limited to listed accounts". */
export type HostFact = { check: string; label: string; ok: boolean; value: string }

export type CyberHost = BaseHost & {
  /** The address the live checks probe: the site as the world sees it. */
  selfUrl: () => string
  /** Where the checks run from, for the record: "Railway", "laptop". */
  where: () => string
  /** True on a development server, whose pages carry its own file paths on purpose. */
  dev?: () => boolean
  /** Paths that must not answer a stranger. */
  probes: Probe[]
  /** Facts about the host's own configuration. */
  facts?: () => HostFact[]
}

const slot = defineHost<CyberHost>('Cyber')

export const setCyberHost = slot.setHost
export const cyberHost = slot.host
export const db: CyberDb = slot.db
