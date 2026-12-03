/**
 * Check of Next's contacts (lib/contacts.ts) on a throwaway DID whose notes are
 * removed after: contacts, dates, a weekly event, a party with a reminder a day
 * before, notes, the reminder following its event when it moves, and the
 * calendar and agenda seeing them.
 *
 *   cd app && set -a && . ./.env.local && set +a && npx tsx scripts/check-contacts.ts
 */
import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { noteAt, orgText, setNotesHost, updateNoteAt, type NotesDb } from 'notes/server'
import {
  addEvent, addNote, addReminder, createContact, finishReminder, updateContact, listContacts, mostActive, registerContacts, reminderStamp, setDates, updateEvent,
} from '../src/lib/contacts'
import { chineseSign, westernSign } from '../src/lib/contactSigns'
import { registerTouched } from '../src/lib/chains/touched'
import { calendarRange } from '../src/lib/calendar'
import { tasksList } from '../src/lib/orgAgenda'

const DID = 'did:plc:contactscheck0sandbox'
const day = (offset: number) => {
  const d = new Date(Date.now() + offset * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  setNotesHost({ db: drizzle(pool) as unknown as NotesDb, userId: async () => DID })
  const cleanup = () => pool.query(`delete from notes.records where did = $1`, [DID])
  await cleanup()
  registerTouched()
  registerContacts()
  try {
    // reminderStamp on its own
    assert.equal(reminderStamp({ active: true, date: '2026-12-18', day: 'Fri' }, '1d', '2026-11-26')!.date, '2026-12-17')
    assert.equal(reminderStamp({ active: true, date: '2026-12-18', day: 'Fri', time: '17:00' }, '3h', '2026-11-26')!.time, '14:00')
    assert.equal(reminderStamp({ active: true, date: '2026-11-05', day: 'Thu', repeat: '+1w' }, '1d', '2026-11-26')!.date, '2026-12-02')

    const { id: sam } = await createContact(DID, { name: 'Sam', relation: 'son', tags: ['family'], about: 'Likes trains.' })
    const { id: ola } = await createContact(DID, { name: 'Ola', relation: 'friend' })
    await setDates(DID, sam, [{ label: "Sam's birthday", year: 2015, month: Number(day(3).slice(5, 7)), day: Number(day(3).slice(8, 10)) }])
    const thursday = (() => { for (let i = 0; i < 7; i++) if (new Date(`${day(i)}T12:00:00`).getDay() === 4) return day(i); return day(0) })()
    const { id: adventure } = await addEvent(DID, sam, { title: 'Adventure day', date: thursday, repeat: '+1w' })
    const { id: party } = await addEvent(DID, sam, { title: 'Christmas party', date: day(20), time: '17:00' })
    const { id: costume } = await addReminder(DID, sam, party, { title: 'Get his costume together', lead: '1d' })
    await addNote(DID, sam, 'Wants a bike for Christmas\nThe blue one at XXL')
    await setDates(DID, ola, [{ label: "Ola's birthday", year: null, month: Number(day(2).slice(5, 7)), day: Number(day(2).slice(8, 10)) }])

    const { contacts, today } = await listContacts(DID)
    let f = contacts.find((c) => c.id === sam)!
    assert.equal(f.relation, 'son')
    assert.equal(f.about, 'Likes trains.')
    assert.deepEqual(f.tags, ['family'])
    assert.equal(f.dates[0].label, "Sam's birthday")
    assert.equal(f.dates[0].year, 2015)
    assert.equal(f.events.length, 2)
    const p = f.events.find((e) => e.id === party)!
    assert.equal(p.reminders[0].on, day(19), 'the reminder is a day before the party')
    assert.equal(f.notes[0].title, 'Wants a bike for Christmas')
    assert.equal(f.notes[0].text, 'The blue one at XXL')
    assert.ok(f.upcoming.some((u) => u.kind === 'anniversary' && u.title === "Sam's birthday (11)"), 'birthday with age is coming up')
    assert.equal(f.upcoming.filter((u) => u.title === 'Adventure day').length, 1, 'a weekly event shows once')
    assert.ok(f.upcoming.some((u) => u.kind === 'reminder' && u.date === day(19)))
    assert.ok(f.touched, 'a changed contact is stamped')
    assert.equal(mostActive(contacts, today, 5)[0].id, sam, 'Sam has things this week, so he is first')

    // Moving the party moves its reminder.
    await updateEvent(DID, sam, party, { title: 'Christmas party', date: day(25), time: '17:00' })
    f = (await listContacts(DID)).contacts.find((c) => c.id === sam)!
    assert.equal(f.events.find((e) => e.id === party)!.reminders[0].on, day(24), 'the reminder followed the party')

    // The calendar and the agenda see the contact's things.
    const cal = await calendarRange(DID, day(0), day(30))
    assert.ok(cal.entries.some((e) => e.file === 'contacts.org' && e.heading === 'Adventure day'))
    assert.ok(cal.entries.some((e) => e.file === 'contacts.org' && e.kind === 'scheduled' && e.heading === 'Get his costume together'))
    assert.ok((await tasksList(DID)).some((t) => t.heading === 'Get his costume together'), 'the reminder is an open task')

    await finishReminder(DID, sam, costume, true)
    f = (await listContacts(DID)).contacts.find((c) => c.id === sam)!
    assert.equal(f.events.find((e) => e.id === party)!.reminders[0].done, true)
    const o = (await listContacts(DID)).contacts.find((c) => c.id === ola)!
    assert.equal(o.dates[0].year, null, 'a birthday without a year keeps none')
    assert.ok(o.upcoming.some((u) => u.kind === 'anniversary' && u.title === "Ola's birthday"), 'and still comes up, with no age')
    void adventure

    // Several numbers with labels, several emails with the primary first, a job title.
    await updateContact(DID, ola, {
      jobTitle: 'Teacher at Ila school',
      company: 'Oslo kommune',
      phones: [{ number: '+47 900 00 000', label: 'mobile' }, { number: '22 33 44 55', label: 'work' }, { number: '41 00 00 00', label: '' }],
      emails: ['ola@work.no', 'ola@gmail.com'],
    })
    let o2 = (await listContacts(DID)).contacts.find((c) => c.id === ola)!
    assert.equal(o2.jobTitle, 'Teacher at Ila school')
    assert.equal(o2.company, 'Oslo kommune')
    assert.deepEqual(o2.phones, [{ number: '+47 900 00 000', label: 'mobile' }, { number: '22 33 44 55', label: 'work' }, { number: '41 00 00 00', label: null }])
    assert.equal(o2.phone, '+47 900 00 000')
    assert.deepEqual(o2.emails, ['ola@work.no', 'ola@gmail.com'])
    assert.equal(o2.email, 'ola@work.no', 'the first email is the primary')
    await assert.rejects(updateContact(DID, ola, { emails: ['not an email'] }), /not an email/)
    // An old single-value contact still reads, and the old single fields still write.
    await updateContact(DID, ola, { phone: '+47 911 11 111', email: 'ola@old.no', jobTitle: '', company: '' })
    o2 = (await listContacts(DID)).contacts.find((c) => c.id === ola)!
    assert.deepEqual(o2.phones, [{ number: '+47 911 11 111', label: null }])
    assert.deepEqual(o2.emails, ['ola@old.no'])
    assert.equal(o2.jobTitle, null)
    assert.equal(o2.company, null)
    assert.equal(o2.photo, null)

    // Links: what each is comes from its address.
    await updateContact(DID, ola, { links: ['linkedin.com/in/ola-n', 'https://www.instagram.com/ola/', 'bsky.app/profile/ola.bsky.social', 'https://mastodon.social/@ola', 'ola.no', ''] })
    const ls = (await listContacts(DID)).contacts.find((c) => c.id === ola)!.links
    assert.deepEqual(ls.map((l) => [l.kind, l.handle]), [['linkedin', '@ola-n'], ['instagram', '@ola'], ['bluesky', '@ola.bsky.social'], ['mastodon', '@ola@mastodon.social'], ['website', null]])
    assert.equal(ls[0].url, 'https://linkedin.com/in/ola-n')
    await assert.rejects(updateContact(DID, ola, { links: ['javascript:alert(1)'] }), /not a web address/)
    await assert.rejects(updateContact(DID, ola, { links: ['not a link'] }), /not a web address/)
    await updateContact(DID, ola, { links: [] })
    assert.deepEqual((await listContacts(DID)).contacts.find((c) => c.id === ola)!.links, [])

    // Allergies: a list, kept as one line split by commas.
    await updateContact(DID, ola, { allergies: 'peanuts, penicillin,  , peanuts' })
    assert.deepEqual((await listContacts(DID)).contacts.find((c) => c.id === ola)!.allergies, ['peanuts', 'penicillin'])
    await updateContact(DID, ola, { allergies: [] })
    assert.deepEqual((await listContacts(DID)).contacts.find((c) => c.id === ola)!.allergies, [])

    // Star signs: the Chinese year turns at the Lunar New Year, not on 1 January.
    assert.equal(westernSign(3, 12).name, 'Pisces')
    assert.equal(westernSign(3, 21).name, 'Aries')
    assert.equal(westernSign(12, 25).name, 'Capricorn')
    assert.equal(westernSign(1, 19).name, 'Capricorn')
    assert.equal(westernSign(1, 20).name, 'Aquarius')
    assert.equal(chineseSign(2015, 3, 12)!.name, 'Wood Goat')
    assert.equal(chineseSign(2024, 2, 9)!.name, 'Water Rabbit')
    assert.equal(chineseSign(2024, 2, 10)!.name, 'Wood Dragon')
    assert.equal(chineseSign(1984, 1, 31)!.name, 'Water Pig')

    // Blood type: one of the eight, or none.
    await updateContact(DID, ola, { bloodType: 'ab-' })
    assert.equal((await listContacts(DID)).contacts.find((c) => c.id === ola)!.bloodType, 'AB-')
    await assert.rejects(updateContact(DID, ola, { bloodType: 'C+' }), /blood type/)
    await updateContact(DID, ola, { bloodType: '' })
    assert.equal((await listContacts(DID)).contacts.find((c) => c.id === ola)!.bloodType, null)

    // A line typed with a real year but no "(%d)" still has its year, and its age coming up.
    await updateNoteAt(DID, 'contacts.org', (note) => {
      const h = note.headings.find((x) => x.title === 'Ola')!
      h.body = `%%(org-anniversary 1984 ${Number(day(3).slice(5, 7))} ${Number(day(3).slice(8))}) Ola's birthday`
    })
    o2 = (await listContacts(DID)).contacts.find((c) => c.id === ola)!
    assert.equal(o2.dates[0].year, 1984)
    const turns = Number(day(3).slice(0, 4)) - 1984
    assert.ok(o2.upcoming.some((u) => u.title === `Ola's birthday (${turns})`), 'the age is worked out')

    if (process.env.SHOW) console.log(orgText((await noteAt(DID, 'contacts.org'))!.note))
    console.log('contacts: all checks pass')
  } finally {
    await cleanup()
    await pool.end()
  }
}
main().catch((e) => { console.error(e); process.exit(1) })
