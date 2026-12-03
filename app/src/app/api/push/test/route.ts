import { notesRoute } from '@/lib/notesHost'
import { notify } from '@/lib/push'

export const dynamic = 'force-dynamic'

/** Sends a test notification to every one of your devices. */
export async function POST() {
  return notesRoute(async (did) => ({
    sent: await notify(did, { title: 'janki', body: 'Notifications work on this device.', url: '/settings/notifications', tag: 'test' }),
  }))
}
