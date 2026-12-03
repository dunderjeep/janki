/**
 * Guests: people playing Leopardy or Babble without an account.
 *
 * The browser makes up a random id once and keeps it in a cookie (see
 * ui/client.ts). The id is the guest's only credential, like a Firebase
 * anonymous sign-in was, so it must be unguessable: 128 bits or more.
 * A guest's uid is 'g_' + that id, which can never collide with a shell user.
 */
import type { NextRequest } from 'next/server'

export const GUEST_COOKIE = 'dj_guest'

export function guestUid(req: NextRequest): string | null {
  const id = req.cookies.get(GUEST_COOKIE)?.value ?? ''
  return /^[A-Za-z0-9_-]{22,64}$/.test(id) ? `g_${id}` : null
}

export const isGuest = (uid: string) => uid.startsWith('g_')
