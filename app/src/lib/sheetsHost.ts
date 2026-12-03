/**
 * janki as Sheets' host: janki's Postgres and its signed-in user.
 * Imported for its side effect by the Sheets page and API.
 */
import { auth } from '@/auth'
import { db } from '@/db'
import { setSheetsHost, type SheetsDb } from 'sheets/server'

setSheetsHost({
  db: db as unknown as SheetsDb,
  userId: async () => (await auth())?.user?.id ?? null,
})
