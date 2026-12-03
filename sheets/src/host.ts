/**
 * The host: what Sheets needs from the app it runs inside: the database and
 * who is asking.
 */
import { defineHost, type BaseHost, type HostDb } from '@janki/app-kit/host'

export type SheetsDb = HostDb
export type SheetsHost = BaseHost

const slot = defineHost<SheetsHost>('Sheets')

export const setSheetsHost = slot.setHost
export const sheetsHost = slot.host
export const db: SheetsDb = slot.db
