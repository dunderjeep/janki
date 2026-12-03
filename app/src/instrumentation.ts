/** Next calls this once when the server starts. */
export async function register() {
  // Projects in tasks.org and dough.org get a TOUCHED stamp whenever they change.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { registerTouched } = await import('@/lib/chains/touched')
    registerTouched()
    // A contact's reminders follow their event when it moves.
    const { registerContacts } = await import('@/lib/contacts')
    registerContacts()
  }
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.JOBLOWSKI_ALERTS !== 'off') {
    await import('@/lib/joblowskiHost')
    const { startAlertTimer } = await import('joblowski/server')
    startAlertTimer()
  }
  // Push reminders (routine habits with a REMIND time), once a minute, when VAPID
  // keys are set. PUSH_REMINDERS=off keeps the laptop from sending them too.
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.PUSH_REMINDERS !== 'off') {
    const { startReminders } = await import('@/lib/push/reminders')
    startReminders()
  }
  // Mail's outbox: each reply is sent by a timer when its undo window ends; this
  // sweep catches any whose timer a restart lost. It runs even with MAIL_SYNC=off.
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.MAIL_SECRET_KEY) {
    await import('@/lib/mailHost')
    const { sendDue } = await import('mail/server')
    const g = globalThis as unknown as { __mailOutbox?: NodeJS.Timeout }
    if (!g.__mailOutbox) g.__mailOutbox = setInterval(() => void sendDue().catch((err) => console.error('[mail] outbox', err)), 30_000)
  }
  // Mail: every mailbox brought in step every 15 minutes (MAIL_SYNC=off to stop it).
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.MAIL_SYNC !== 'off' && process.env.MAIL_SECRET_KEY) {
    await import('@/lib/mailHost')
    const { syncAll } = await import('mail/server')
    const g = globalThis as unknown as { __mailTimer?: NodeJS.Timeout }
    if (!g.__mailTimer) {
      let running = false
      const tick = async () => {
        if (running) return
        running = true
        try { await syncAll() } finally { running = false }
      }
      g.__mailTimer = setInterval(() => void tick(), 15 * 60_000)
      setTimeout(() => void tick(), 60_000)
    }
  }
}
