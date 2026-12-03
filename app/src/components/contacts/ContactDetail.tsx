'use client'

/**
 * One contact: their details, what is coming up, their dates (birthdays,
 * anniversaries), their events with reminders, and notes. Everything is
 * written to contacts.org through /api/contacts. Their wishlists (Wishlist's
 * lists for them, and things for them on other lists) come from /api/wishlist.
 */
import { PlaceLink } from '@/components/PlaceLink'
import { useEffect, useRef, useState } from 'react'
import { api } from '@/components/chains/NextList'
import type { Contact, ContactDate, ContactEvent, ContactPhone } from '@/lib/contacts'
import { describeLink, LINK_EXAMPLES, normalizeLink } from '@/lib/contactLinks'
import { chineseSign, westernSign } from '@/lib/contactSigns'

export const contactOp = (body: Record<string, unknown>) => api<{ ok?: boolean; id?: string }>('/api/contacts', 'POST', body)

/** How many years since the date, today (an age, for a birthday). */
const yearsSince = (d: ContactDate, today: string) => {
  const [y, m, day] = today.split('-').map(Number)
  return y - d.year! - (m < d.month || (m === d.month && day < d.day) ? 1 : 0)
}
/** How old they are today, from a birthday whose year is known; null without one. */
const BIRTHDAY = /birth|bursdag|fødselsdag/i
export const ageOf = (c: Pick<Contact, 'dates'>, today: string) => {
  const b = c.dates.find((d) => d.year && BIRTHDAY.test(d.label))
  return b && today ? yearsSince(b, today) : null
}

/** Their star signs, from their birthday: the western one from the day, the Chinese one only with a year. */
export function signsOf(c: Pick<Contact, 'dates'>) {
  const b = c.dates.find((d) => BIRTHDAY.test(d.label) && d.year) ?? c.dates.find((d) => BIRTHDAY.test(d.label))
  if (!b) return null
  return { western: westernSign(b.month, b.day), chinese: b.year ? chineseSign(b.year, b.month, b.day) : null }
}

/** "♓ Pisces · 🐐 Wood Goat", from their birthday. */
export function Signs({ c, className = '' }: { c: Pick<Contact, 'dates'>; className?: string }) {
  const s = signsOf(c)
  if (!s) return null
  return (
    <span className={`block ${className}`} title="From their birthday">
      <span>{s.western.glyph} {s.western.name}</span>
      {s.chinese && <span> · {s.chinese.glyph} {s.chinese.name}</span>}
    </span>
  )
}

/** Their allergies, for a card or their page. */
export function Allergies({ list, className = '' }: { list: string[]; className?: string }) {
  if (list.length === 0) return null
  return (
    <span className={`flex flex-wrap items-baseline gap-1 ${className}`}>
      <span className="text-xs font-medium text-red-800">⚠ Allergies:</span>
      {list.map((a) => <span key={a} className="rounded bg-red-50 px-1.5 py-px text-xs text-red-800 ring-1 ring-red-200">{a}</span>)}
    </span>
  )
}
const BLOODS = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const prettyDay = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const dayLabel = (d: string, today: string) => {
  const diff = Math.round((Date.parse(`${d}T12:00:00`) - Date.parse(`${today}T12:00:00`)) / 86_400_000)
  return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : prettyDay(d)
}

const REPEATS: [string, string][] = [['', 'Once'], ['+1w', 'Every week'], ['+2w', 'Every 2 weeks'], ['+1m', 'Every month'], ['+1y', 'Every year']]
const LEADS: [string, string][] = [['1h', '1 hour before'], ['3h', '3 hours before'], ['1d', '1 day before'], ['2d', '2 days before'], ['1w', '1 week before'], ['2w', '2 weeks before']]
const leadText = (lead: string) => LEADS.find(([k]) => k === lead)?.[1] ?? `${lead} before`
const repeatText = (e: ContactEvent) => {
  const r = REPEATS.find(([k]) => k === e.repeat)?.[1]
  const wd = new Date(`${e.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })
  if (e.repeat === '+1w') return `Every ${wd}`
  if (e.repeat === '+2w') return `Every other ${wd}`
  return r && e.repeat ? r : prettyDay(e.date)
}
const ICON: Record<string, string> = { anniversary: '🎂', event: '●', reminder: '⏰' }

const input = 'w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm'
const small = 'rounded border border-gray-300 bg-white px-1.5 py-0.5 text-xs'
const btn = 'rounded bg-sky-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-50'

/** "Teacher at Ila school", or whichever of the two they have. */
export const workLine = (c: Pick<Contact, 'jobTitle' | 'company'>) =>
  c.jobTitle && c.company ? `${c.jobTitle} at ${c.company}` : c.jobTitle ?? c.company ?? ''

/** Their picture, or the first letter of their name. */
export function Avatar({ c, className }: { c: Pick<Contact, 'name' | 'photo'>; className: string }) {
  return c.photo
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={`/api/gtd/blob/${c.photo}`} alt="" className={`shrink-0 rounded-full bg-gray-100 object-cover ${className}`} />
    : (
      <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-full bg-sky-100 font-semibold text-sky-900 ${className}`}>
        {c.name.slice(0, 1).toUpperCase()}
      </span>
    )
}

/** A picture made small enough to keep: at most 512px on its longer side, as JPEG. */
async function shrink(file: File): Promise<Blob> {
  if (file.type === 'image/gif') return file
  const img = await createImageBitmap(file)
  const scale = Math.min(1, 512 / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not read that picture'))), 'image/jpeg', 0.85))
}

async function uploadPhoto(id: string, file: File) {
  const form = new FormData()
  form.set('id', id)
  form.set('photo', await shrink(file), 'photo.jpg')
  const res = await fetch('/api/contacts', { method: 'POST', body: form })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? 'Could not keep that picture')
}

/** A website as people say it: "ola.no/blog", without https:// or www. */
const siteText = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')

/**
 * The picture in a paste or a drop, as Porcupin reads one: an image file, or
 * the first <img> of copied web content (a data: address, or a web address
 * fetched through Porcupin's guarded fetch). Plain text and links are not pictures.
 */
async function pictureIn(data: DataTransfer): Promise<File | null> {
  const file = Array.from(data.files ?? []).find((f) => f.type.startsWith('image/'))
    ?? Array.from(data.items ?? []).filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).find(Boolean)
  if (file) return file
  const html = data.getData('text/html')
  const src = html ? new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src') : null
  if (!src) return null
  if (src.startsWith('data:image/')) {
    const blob = await (await fetch(src)).blob()
    return new File([blob], 'pasted', { type: blob.type })
  }
  if (!/^https?:\/\//i.test(src)) return null
  const res = await fetch('/api/porcupin/fetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: src }) })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not fetch that picture')
  const blob = await res.blob()
  return blob.type.startsWith('image/') ? new File([blob], 'pasted', { type: blob.type }) : null
}

const isEditable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

const PHONE_LABELS = ['mobile', 'home', 'work']

/** Their emails, the primary one marked, and their numbers, each with a label. */
function ListsEditor({ emails, setEmails, primary, setPrimary, phones, setPhones }: {
  emails: string[]; setEmails: (e: string[]) => void
  primary: number; setPrimary: (i: number) => void
  phones: ContactPhone[]; setPhones: (p: ContactPhone[]) => void
}) {
  return (
    <>
      <fieldset className="text-xs text-gray-600 sm:col-span-2">
        <legend className="mb-0.5">Emails <span className="text-gray-400">(● is the primary)</span></legend>
        <div className="space-y-1">
          {emails.map((e, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <input type="radio" name="primaryEmail" checked={primary === i} onChange={() => setPrimary(i)} title="Primary email"
                aria-label={`Make ${e || 'this'} the primary email`} className="accent-sky-700" />
              <input type="email" value={e} onChange={(ev) => setEmails(emails.map((x, j) => (j === i ? ev.target.value : x)))} className={input} placeholder="name@example.com" />
              <button type="button" className="px-1 text-gray-400 hover:text-red-700" title="Remove this email"
                onClick={() => { setEmails(emails.filter((_, j) => j !== i)); setPrimary(primary > i ? primary - 1 : primary === i ? 0 : primary) }}>×</button>
            </div>
          ))}
        </div>
        <button type="button" className="mt-1 text-[11px] text-sky-800 hover:underline" onClick={() => setEmails([...emails, ''])}>+ email</button>
      </fieldset>
      <fieldset className="text-xs text-gray-600 sm:col-span-2">
        <legend className="mb-0.5">Phone numbers</legend>
        <div className="space-y-1">
          {phones.map((p, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <input value={p.number} onChange={(ev) => setPhones(phones.map((x, j) => (j === i ? { ...x, number: ev.target.value } : x)))} className={input} placeholder="+47 900 00 000" />
              <input value={p.label ?? ''} list="phone-labels" onChange={(ev) => setPhones(phones.map((x, j) => (j === i ? { ...x, label: ev.target.value } : x)))}
                className={`${input} !w-28`} placeholder="mobile" aria-label="Label" />
              <button type="button" className="px-1 text-gray-400 hover:text-red-700" title="Remove this number"
                onClick={() => setPhones(phones.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
        </div>
        <datalist id="phone-labels">{PHONE_LABELS.map((l) => <option key={l} value={l} />)}</datalist>
        <button type="button" className="mt-1 text-[11px] text-sky-800 hover:underline" onClick={() => setPhones([...phones, { number: '', label: phones.length ? null : 'mobile' }])}>+ number</button>
      </fieldset>
    </>
  )
}

/** Their websites, or their social links: paste an address, and what it is shows beside it. */
function LinksEditor({ what, hint, add, examples, links, setLinks }: {
  what: string; hint: string; add: string; examples: string[]; links: string[]; setLinks: (l: string[]) => void
}) {
  return (
    <fieldset className="text-xs text-gray-600 sm:col-span-2">
      <legend className="mb-0.5">{what} <span className="text-gray-400">({hint})</span></legend>
      <div className="space-y-1">
        {links.map((l, i) => {
          const url = normalizeLink(l)
          return (
            <div key={i} className="flex items-center gap-1.5">
              <input value={l} onChange={(ev) => setLinks(links.map((x, j) => (j === i ? ev.target.value : x)))} className={input}
                placeholder={examples[i % examples.length]} aria-label="Link" />
              <span className={`w-24 shrink-0 truncate ${url || !l.trim() ? 'text-gray-500' : 'text-red-700'}`}>
                {!l.trim() ? '' : url ? describeLink(url).name : 'not an address'}
              </span>
              <button type="button" className="px-1 text-gray-400 hover:text-red-700" title="Remove this link"
                onClick={() => setLinks(links.filter((_, j) => j !== i))}>×</button>
            </div>
          )
        })}
      </div>
      <button type="button" className="mt-1 text-[11px] text-sky-800 hover:underline" onClick={() => setLinks([...links, ''])}>{add}</button>
    </fieldset>
  )
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="border-t border-gray-100 pt-3">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export default function ContactDetail({ contact: c, today, onChanged, onClose, onFlash }: {
  contact: Contact
  today: string
  onChanged: () => Promise<void>
  onClose: () => void
  onFlash: (text: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState<'date' | 'event' | null>(null)
  const [remindFor, setRemindFor] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [emails, setEmails] = useState<string[]>([])
  const [primary, setPrimary] = useState(0)
  const [phones, setPhones] = useState<ContactPhone[]>([])
  const [links, setLinks] = useState<string[]>([])
  const [sites, setSites] = useState<string[]>([])
  const photoInput = useRef<HTMLInputElement>(null)
  const takePicture = async (data: DataTransfer) => {
    try {
      const file = await pictureIn(data)
      if (!file) return false
      if (c.photo && !window.confirm(`Replace ${c.name}'s picture with this one?`)) return true
      await run(() => uploadPhoto(c.id, file), 'Picture saved')
    } catch (e) { onFlash(e instanceof Error ? e.message : String(e)) }
    return true
  }
  const takeRef = useRef(takePicture)
  takeRef.current = takePicture
  // Paste a picture anywhere on the page while a contact is open. In a field,
  // words are pasted as words; a picture with no words still becomes theirs.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const data = e.clipboardData
      if (!data) return
      const hasPicture = Array.from(data.items ?? []).some((i) => i.kind === 'file' && i.type.startsWith('image/')) || /<img[\s>]/i.test(data.getData('text/html'))
      if (!hasPicture) return
      if (isEditable(e.target) && data.getData('text/plain') !== '') return
      e.preventDefault()
      void takeRef.current(data)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const startEditing = () => {
    setEmails(c.emails.length ? c.emails : [''])
    setPrimary(0)
    setPhones(c.phones.length ? c.phones : [{ number: '', label: 'mobile' }])
    const social = c.links.filter((l) => l.kind !== 'website').map((l) => l.url)
    const own = c.links.filter((l) => l.kind === 'website').map((l) => l.url)
    setLinks(social.length ? social : [''])
    setSites(own.length ? own : [''])
    setEditing(true)
  }

  const run = async (work: () => Promise<unknown>, said?: string) => {
    if (busy) return false
    setBusy(true)
    try {
      await work()
      await onChanged()
      if (said) onFlash(said)
      return true
    } catch (e) {
      onFlash(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  const setDates = (dates: ContactDate[], said: string) => run(() => contactOp({ op: 'dates', id: c.id, dates }), said)

  return (
    <article className="space-y-3 rounded-xl border border-sky-200 bg-white p-4">
      <header className="flex items-start justify-between gap-3">
        <button type="button" className="group relative shrink-0 rounded-full" title={`${c.photo ? 'Change their picture' : 'Add a picture'}: click, drop one here, or paste one`}
          disabled={busy} onClick={() => photoInput.current?.click()}
          onDragOver={(e) => { if (Array.from(e.dataTransfer.types).some((t) => t === 'Files' || t === 'text/html')) e.preventDefault() }}
          onDrop={(e) => { e.preventDefault(); void takePicture(e.dataTransfer) }}>
          <Avatar c={c} className="h-16 w-16 text-2xl" />
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
            {c.photo ? 'Change' : '+ Photo'}
          </span>
        </button>
        <input ref={photoInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void run(() => uploadPhoto(c.id, file), 'Picture saved')
          }} />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-gray-900 break-words">{c.name}</h2>
          {(c.jobTitle || c.company) && <p className="text-sm text-gray-700 break-words">{workLine(c)}</p>}
          <p className="text-xs text-gray-500">
            {[c.relation, ageOf(c, today) !== null && `age ${ageOf(c, today)}`, ...c.tags.map((t) => `#${t}`)].filter(Boolean).join(' · ') || 'No relation set'}
          </p>
          <Signs c={c} className="mt-0.5 text-xs text-gray-600" />
        </div>
        <span className="flex shrink-0 flex-wrap justify-end gap-3 text-xs">
          <button className="text-sky-800 hover:underline" onClick={() => (editing ? setEditing(false) : startEditing())}>{editing ? 'Cancel' : 'Edit'}</button>
          <button className="text-gray-500 hover:text-gray-800" onClick={onClose}>× close</button>
        </span>
      </header>

      {editing ? (
        <form className="grid gap-2 sm:grid-cols-2" onSubmit={async (e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          // The primary email goes first.
          const ordered = [emails[primary], ...emails.filter((_, i) => i !== primary)].map((x) => x?.trim()).filter(Boolean)
          const ok = await run(() => contactOp({
            op: 'update', id: c.id, contact: {
              name: f.get('name'), relation: f.get('relation'), jobTitle: f.get('jobTitle'), company: f.get('company'), allergies: f.get('allergies'), bloodType: f.get('bloodType'), address: f.get('address'), about: f.get('about'),
              emails: ordered, phones: phones.filter((p) => p.number.trim()), links: [...sites, ...links].filter((l) => l.trim()),
              tags: String(f.get('tags') ?? '').split(/[,\s]+/).filter(Boolean),
            },
          }), 'Saved')
          if (ok) setEditing(false)
        }}>
          <label className="text-xs text-gray-600">Name<input name="name" defaultValue={c.name} className={input} required /></label>
          <label className="text-xs text-gray-600">Relation<input name="relation" defaultValue={c.relation ?? ''} placeholder="son, friend, client…" className={input} /></label>
          <label className="text-xs text-gray-600">Job title<input name="jobTitle" defaultValue={c.jobTitle ?? ''} placeholder="Teacher" className={input} /></label>
          <label className="text-xs text-gray-600">Company<input name="company" defaultValue={c.company ?? ''} placeholder="Ila school" className={input} /></label>
          <label className="text-xs text-gray-600">Blood type
            <select name="bloodType" defaultValue={c.bloodType ?? ''} className={input}>
              <option value="">Not known</option>
              {BLOODS.map((b) => <option key={b} value={b}>{b.replace('-', '−')}</option>)}
            </select>
          </label>
          <label className="text-xs text-gray-600">Allergies<input name="allergies" defaultValue={c.allergies.join(', ')} placeholder="peanuts, penicillin" className={input} /></label>
          <ListsEditor emails={emails} setEmails={setEmails} primary={primary} setPrimary={setPrimary} phones={phones} setPhones={setPhones} />
          <LinksEditor what="Websites" hint="their own sites, blogs, shops" add="+ website" examples={['example.com']} links={sites} setLinks={setSites} />
          <LinksEditor what="Social links" hint="LinkedIn, Instagram, Bluesky… paste the address" add="+ link" examples={LINK_EXAMPLES.map(([, e]) => e).slice(0, -1)} links={links} setLinks={setLinks} />
          <label className="text-xs text-gray-600 sm:col-span-2">Address<input name="address" defaultValue={c.address ?? ''} placeholder="Gøteborggata 1, Oslo" className={input} /></label>
          <label className="text-xs text-gray-600 sm:col-span-2">Tags<input name="tags" defaultValue={c.tags.join(', ')} placeholder="family, school" className={input} /></label>
          <label className="text-xs text-gray-600 sm:col-span-2">About<textarea name="about" defaultValue={c.about} rows={3} className={input} /></label>
          <div className="flex items-center justify-between sm:col-span-2">
            <span className="flex items-center gap-3">
              <button className={btn} disabled={busy}>Save</button>
              {c.photo && (
                <button type="button" className="text-xs text-gray-500 hover:text-red-700 hover:underline"
                  onClick={() => run(() => contactOp({ op: 'removePhoto', id: c.id }), 'Picture removed')}>Remove picture</button>
              )}
            </span>
            <button type="button" className="text-xs text-red-700 hover:underline" onClick={async () => {
              if (!window.confirm(`Delete ${c.name}, with their events and notes? This cannot be undone.`)) return
              if (await run(() => contactOp({ op: 'delete', id: c.id }), `Deleted ${c.name}`)) onClose()
            }}>Delete contact</button>
          </div>
        </form>
      ) : (c.phones.length > 0 || c.emails.length > 0 || c.links.length > 0 || c.address || c.bloodType || c.allergies.length > 0 || c.about) && (
        <div className="space-y-1 text-sm text-gray-700">
          {c.phones.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-0.5">
              {c.phones.map((p, i) => (
                <li key={i}>
                  <span aria-hidden className="mr-1 text-xs">📞</span>
                  <a className="text-sky-800 hover:underline" href={`tel:${p.number.replace(/[^\d+]/g, '')}`}>{p.number}</a>
                  {p.label && <span className="ml-1 text-xs text-gray-500">{p.label}</span>}
                </li>
              ))}
            </ul>
          )}
          {c.emails.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-0.5">
              {c.emails.map((e, i) => (
                <li key={e}>
                  <span aria-hidden className="mr-1 text-xs">✉</span>
                  <a className="text-sky-800 hover:underline" href={`mailto:${e}`}>{e}</a>
                  {i === 0 && c.emails.length > 1 && <span className="ml-1 rounded bg-sky-50 px-1 text-[10px] text-sky-800">primary</span>}
                </li>
              ))}
            </ul>
          )}
          {c.links.some((l) => l.kind === 'website') && (
            <ul className="flex flex-wrap gap-x-4 gap-y-0.5">
              {c.links.filter((l) => l.kind === 'website').map((l) => (
                <li key={l.url} className="min-w-0">
                  <span aria-hidden className="mr-1 text-xs">🌐</span>
                  <a className="break-all text-sky-800 hover:underline" href={l.url} target="_blank" rel="noopener noreferrer">{siteText(l.url)}</a>
                </li>
              ))}
            </ul>
          )}
          {c.links.some((l) => l.kind !== 'website') && (
            <ul className="flex flex-wrap gap-1.5 pt-0.5">
              {c.links.filter((l) => l.kind !== 'website').map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" title={l.url}
                    className="inline-flex items-baseline gap-1 rounded-full border border-gray-200 px-2 py-0.5 text-xs hover:border-sky-300 hover:bg-sky-50">
                    <span className="font-medium text-gray-800">{l.name}</span>
                    {l.handle && <span className="text-gray-500">{l.handle}</span>}
                  </a>
                </li>
              ))}
            </ul>
          )}
          <Allergies list={c.allergies} />
          {c.bloodType && <p><span aria-hidden className="mr-1 text-xs">🩸</span>Blood type {c.bloodType.replace('-', '−')}</p>}
          {c.address && <p>📍 <PlaceLink place={c.address} className="text-sky-800 hover:underline" /></p>}
          {c.about && <p className="whitespace-pre-wrap text-gray-600">{c.about}</p>}
        </div>
      )}

      <Section title="Coming up">
        {c.upcoming.length === 0
          ? <p className="text-xs text-gray-400">Nothing in the next 60 days.</p>
          : (
            <ul className="space-y-0.5 text-sm">
              {c.upcoming.map((u, i) => (
                <li key={i} className="flex items-baseline gap-2">
                  <span aria-hidden className="w-4 shrink-0 text-center text-xs text-gray-400">{ICON[u.kind]}</span>
                  <span className="w-24 shrink-0 text-xs tabular-nums text-gray-500">{dayLabel(u.date, today)}{u.time ? ` ${u.time}` : ''}</span>
                  <span className="min-w-0 break-words text-gray-800">{u.title}</span>
                </li>
              ))}
            </ul>
          )}
      </Section>

      <Section title="Dates" action={<button className="text-xs text-sky-800 hover:underline" onClick={() => setAdding(adding === 'date' ? null : 'date')}>+ date</button>}>
        {adding === 'date' && (
          <form className="mb-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const [y, m, d] = String(f.get('date')).split('-').map(Number)
            const next = [...c.dates, { label: String(f.get('label')), year: f.get('noyear') ? null : y, month: m, day: d }]
            if (await setDates(next, 'Date added')) setAdding(null)
          }}>
            <label className="text-xs text-gray-600">What<input name="label" defaultValue={`${c.name}'s birthday`} className={small} required /></label>
            <label className="text-xs text-gray-600">Day<input name="date" type="date" className={small} required /></label>
            <label className="flex items-center gap-1 text-xs text-gray-600"><input name="noyear" type="checkbox" /> year unknown</label>
            <button className={btn} disabled={busy}>Add</button>
          </form>
        )}
        {c.dates.length === 0 && adding !== 'date' && <p className="text-xs text-gray-400">No birthdays or anniversaries yet.</p>}
        <ul className="space-y-0.5 text-sm">
          {c.dates.map((d, i) => (
            <li key={i} className="group flex items-baseline gap-2">
              <span aria-hidden className="w-4 shrink-0 text-center text-xs">🎂</span>
              <span className="min-w-0 flex-1 text-gray-800">{d.label}</span>
              <span className="shrink-0 text-xs text-gray-500">{d.day} {MONTHS[d.month - 1]}{d.year ? ` ${d.year} · ${yearsSince(d, today)} years` : ''}</span>
              <button className="shrink-0 text-xs text-gray-300 hover:text-red-700" title="Remove this date"
                onClick={() => setDates(c.dates.filter((_, j) => j !== i), 'Date removed')}>×</button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Events" action={<button className="text-xs text-sky-800 hover:underline" onClick={() => setAdding(adding === 'event' ? null : 'event')}>+ event</button>}>
        {adding === 'event' && (
          <form className="mb-2 grid gap-2 rounded-lg bg-gray-50 p-2 sm:grid-cols-2" onSubmit={async (e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const remind = String(f.get('remind') ?? '').trim()
            const ok = await run(async () => {
              const { id } = await contactOp({
                op: 'addEvent', id: c.id,
                event: { title: f.get('title'), date: f.get('date'), time: f.get('time') || null, repeat: f.get('repeat') || null },
              })
              if (remind && id) await contactOp({ op: 'addReminder', id: c.id, item: id, reminder: { title: remind, lead: f.get('lead') } })
            }, 'Event added')
            if (ok) setAdding(null)
          }}>
            <label className="text-xs text-gray-600 sm:col-span-2">What<input name="title" placeholder="Adventure day" className={input} required /></label>
            <label className="text-xs text-gray-600">Day<input name="date" type="date" defaultValue={today} className={input} required /></label>
            <label className="text-xs text-gray-600">Time (optional)<input name="time" type="time" className={input} /></label>
            <label className="text-xs text-gray-600">Repeats
              <select name="repeat" className={input}>{REPEATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <span />
            <label className="text-xs text-gray-600">Reminder (optional)<input name="remind" placeholder="Get his costume together" className={input} /></label>
            <label className="text-xs text-gray-600">When
              <select name="lead" defaultValue="1d" className={input}>{LEADS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <div className="sm:col-span-2"><button className={btn} disabled={busy}>Add event</button></div>
          </form>
        )}
        {c.events.length === 0 && adding !== 'event' && <p className="text-xs text-gray-400">No events yet.</p>}
        <ul className="space-y-2">
          {c.events.map((e) => (
            <li key={e.id} className="rounded-lg border border-gray-100 px-2.5 py-1.5">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 text-sm font-medium text-gray-900 break-words">{e.title}</span>
                <button className="shrink-0 text-xs text-gray-300 hover:text-red-700" title="Remove this event and its reminders"
                  onClick={() => window.confirm(`Remove ${e.title}?`) && run(() => contactOp({ op: 'remove', id: c.id, item: e.id }), `Removed ${e.title}`)}>×</button>
              </div>
              <p className="text-xs text-gray-500">
                {repeatText(e)}{e.time ? `, ${e.time}${e.endTime ? `–${e.endTime}` : ''}` : ''}
                {e.next ? (e.repeat ? ` · next ${dayLabel(e.next, today)}` : '') : ' · over'}
              </p>
              {e.reminders.length > 0 && (
                <ul className="mt-1 space-y-0.5">
                  {e.reminders.map((r) => (
                    <li key={r.id} className="flex items-baseline gap-2 text-xs">
                      <input type="checkbox" checked={r.done} disabled={busy} className="h-3.5 w-3.5 translate-y-[2px] accent-emerald-600"
                        aria-label={`Done: ${r.title}`}
                        onChange={() => run(() => contactOp({ op: 'reminderDone', id: c.id, item: r.id, done: !r.done }), r.done ? `Back on: ${r.title}` : `Done: ${r.title}`)} />
                      <span className={`min-w-0 flex-1 ${r.done ? 'text-gray-400 line-through' : 'text-gray-800'}`}>⏰ {r.title}</span>
                      <span className="shrink-0 text-gray-500">{leadText(r.lead)}{r.on && !r.done ? ` (${dayLabel(r.on, today)})` : ''}</span>
                      <button className="shrink-0 text-gray-300 hover:text-red-700" title="Remove this reminder"
                        onClick={() => run(() => contactOp({ op: 'remove', id: c.id, item: r.id }), 'Reminder removed')}>×</button>
                    </li>
                  ))}
                </ul>
              )}
              {remindFor === e.id ? (
                <form className="mt-1.5 flex flex-wrap items-center gap-1.5" onSubmit={async (ev) => {
                  ev.preventDefault()
                  const f = new FormData(ev.currentTarget)
                  const ok = await run(() => contactOp({ op: 'addReminder', id: c.id, item: e.id, reminder: { title: f.get('title'), lead: f.get('lead') } }), 'Reminder set')
                  if (ok) setRemindFor(null)
                }}>
                  <input name="title" placeholder="What needs doing" className={`${small} min-w-0 flex-1`} required autoFocus />
                  <select name="lead" defaultValue="1d" className={small}>{LEADS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  <button className={btn} disabled={busy}>Set</button>
                  <button type="button" className="text-xs text-gray-500" onClick={() => setRemindFor(null)}>cancel</button>
                </form>
              ) : (
                <button className="mt-1 text-[11px] text-sky-800 hover:underline" onClick={() => setRemindFor(e.id)}>+ reminder</button>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Wishlists contactId={c.id} name={c.name} next={c.upcoming.find((u) => u.kind === 'anniversary')?.date ?? null} />

      <Section title="Notes">
        <form className="mb-2" onSubmit={async (e) => {
          e.preventDefault()
          if (await run(() => contactOp({ op: 'addNote', id: c.id, text: note }), 'Note added')) setNote('')
        }}>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={`What's going on with ${c.name}? The first line is its title.`}
            className={input}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit() }} />
          <div className="mt-1 flex items-center justify-between">
            <span className="text-[11px] text-gray-400">Ctrl+Enter to add</span>
            <button className={btn} disabled={busy || !note.trim()}>Add note</button>
          </div>
        </form>
        <ul className="space-y-2">
          {c.notes.map((n) => (
            <li key={n.id} className="group rounded-lg bg-gray-50 px-2.5 py-1.5">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 text-sm font-medium text-gray-900 break-words">{n.title}</span>
                {n.at && <span className="shrink-0 text-[11px] text-gray-400">{prettyDay(n.at.slice(0, 10))}</span>}
                <button className="shrink-0 text-xs text-gray-300 hover:text-red-700" title="Remove this note"
                  onClick={() => window.confirm('Remove this note?') && run(() => contactOp({ op: 'remove', id: c.id, item: n.id }), 'Note removed')}>×</button>
              </div>
              {n.text && <p className="whitespace-pre-wrap text-xs text-gray-600">{n.text}</p>}
            </li>
          ))}
        </ul>
      </Section>
    </article>
  )
}

type ForContact = {
  lists: { id: string; title: string; count: number; wanted: number; occasionOn: string | null }[]
  items: { id: string; title: string; listId: string; listTitle: string; status: string; image: number | null }[]
}

/** Lists for them in Wishlist, and things for them on other lists; or a list to start. */
function Wishlists({ contactId, name, next }: { contactId: string; name: string; next: string | null }) {
  const [data, setData] = useState<ForContact | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let live = true
    fetch(`/api/wishlist/contact/${encodeURIComponent(contactId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live) setData(d) })
      .catch(() => undefined)
    return () => { live = false }
  }, [contactId])
  const start = async () => {
    setErr('')
    const res = await fetch('/api/wishlist/lists', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: `For ${name}`, contactIds: [contactId], occasionOn: next }),
    })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) return setErr(d.error ?? 'Could not start the list')
    window.location.href = `/wishlist?list=${d.id}`
  }
  const open = data?.items.filter((i) => i.status !== 'got') ?? []
  return (
    <Section title="Wishlists" action={<button className="text-[11px] text-sky-800 hover:underline" onClick={start}>+ start a list for {name}</button>}>
      {!data ? <p className="text-xs text-gray-400">…</p> : data.lists.length === 0 && open.length === 0 ? (
        <p className="text-xs text-gray-500">No wishlist for {name} yet.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {data.lists.map((l) => (
            <li key={l.id}>
              <a href={`/wishlist?list=${l.id}`} className="text-sky-800 hover:underline">🎁 {l.title}</a>
              <span className="ml-1.5 text-xs text-gray-500">{l.wanted} still to get{l.occasionOn ? ` · by ${prettyDay(l.occasionOn)}` : ''}</span>
            </li>
          ))}
          {open.map((i) => (
            <li key={i.id} className="flex items-center gap-2">
              {i.image
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={`/api/wishlist/items/${i.id}/image?v=${i.image}`} alt="" className="h-6 w-6 rounded bg-white object-contain ring-1 ring-black/10" />
                : <span className="h-6 w-6 rounded bg-gray-100" />}
              <a href={`/wishlist?list=${i.listId}`} className="min-w-0 truncate text-gray-800 hover:underline">{i.title}</a>
              <span className="shrink-0 text-xs text-gray-400">on {i.listTitle}{i.status === 'bought' ? ' · bought' : ''}</span>
            </li>
          ))}
        </ul>
      )}
      {err && <p className="mt-1 text-xs text-red-700">{err}</p>}
    </Section>
  )
}
