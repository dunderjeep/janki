/**
 * janki as Joblowski's host: Joblowski uses janki's Postgres and its signed-in user.
 * Imported for its side effect by every entry into Joblowski (the API route, the
 * pages, the alert timer and Dough's job actions), so whichever runs first
 * sets the host.
 */
import { auth } from '@/auth'
import { db } from '@/db'
import { setJoblowskiHost } from 'joblowski/server'
import { claudeAsk } from '@/lib/claudeCli'
import { didForUser, syncNotes } from '@/lib/notesHost'
import { createEvent } from '@/lib/calendar'

setJoblowskiHost({
  db,
  userId: async () => (await auth())?.user?.id ?? null,
  askClaude: claudeAsk,
  // A wait with a time (the interview at 10:00) becomes an appointment in
  // schedule.org, so Next's calendar and Emacs's agenda both show it.
  addToCalendar: async (uid, e) => {
    const did = await didForUser(uid)
    if (!did) throw new Error('link a Bluesky account to use your notes')
    await syncNotes(did)
    await createEvent(did, { title: e.title, date: e.date, time: e.time, location: e.location, notes: e.notes, tags: ['job'] })
  },
})
