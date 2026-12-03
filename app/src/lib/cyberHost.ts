/**
 * janki as Cyber's host: janki's Postgres and its signed-in user; the address
 * the live checks probe (CYBER_PROBE_URL, else AUTH_URL, else this server);
 * which janki paths must refuse a stranger; and what janki knows about its own
 * sign-in set-up. Imported for its side effect by the Cyber pages and API.
 */
import { auth } from '@/auth'
import { db } from '@/db'
import { allowList } from '@/lib/authAllow'
import { setCyberHost, type CyberDb } from 'cyber/server'

setCyberHost({
  db: db as unknown as CyberDb,
  userId: async () => (await auth())?.user?.id ?? null,
  selfUrl: () => process.env.CYBER_PROBE_URL || process.env.AUTH_URL || `http://localhost:${process.env.PORT ?? 3000}`,
  dev: () => process.env.NODE_ENV !== 'production',
  where: () => (process.env.RAILWAY_ENVIRONMENT ? `Railway (${process.env.RAILWAY_ENVIRONMENT})` : 'this laptop'),
  probes: [
    { path: '/next', expect: 'login' },
    { path: '/mail', expect: 'login' },
    { path: '/banki', expect: 'login' },
    { path: '/cyber', expect: 'login' },
    { path: '/api/wishlist/lists', expect: 'unauthorized' },
    { path: '/api/cyber/state', expect: 'unauthorized' },
    { path: '/api/sheets/books', expect: 'unauthorized' },
  ],
  facts: () => {
    const allow = allowList()
    return [{
      check: 'janki.auth',
      label: 'Sign-in limited to listed accounts (AUTH_ALLOW) on the server that ran this',
      ok: !!allow,
      value: allow ? `${allow.size} account${allow.size === 1 ? '' : 's'} listed` : 'unset: anyone with Google or Bluesky may sign in',
    }]
  },
})
