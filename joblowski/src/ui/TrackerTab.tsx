'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import JobControls from './JobControls'
import {
  docOfNote,
  isDocNote,
  isEmailNote,
  OPEN_STATUSES,
  STATUSES,
  STATUS_LABEL,
  UNSENT_STATUSES,
  isHttpUrl,
  sourceLabel,
  type Application,
  type DocKind,
  type DocSummary,
  type PinnedDoc,
  type Status,
} from '../lib/types'
import { api, daysUntil, inputClass, localToday, message, primaryClass, secondaryClass, shortDate, STATUS_PILL } from './ui'

type SortKey = 'company' | 'role' | 'category' | 'status' | 'date' | 'due' | 'sent'
type Sort = { key: SortKey; desc: boolean }

/** Dates start newest first, the due date soonest first, text A to Z. */
const FIRST_DESC: Record<SortKey, boolean> = { company: false, role: false, category: false, status: false, date: true, due: false, sent: true }

/** When it went out, or for a job not sent yet, when it was added. */
const dateOf = (a: Application) => a.dateApplied ?? a.createdAt

/** Offered in the category box; anything else typed is kept too. */
const CATEGORIES = ['Software / IT', 'Kitchen']

function DueCell({ app }: { app: Application }) {
  if (!app.dueDate) return <span className="text-gray-400">—</span>
  const days = daysUntil(app.dueDate)
  const urgent = app.status === 'saved'
  const tone = urgent && days < 0 ? 'text-red-700 font-medium' : urgent && days <= 3 ? 'text-amber-700 font-medium' : 'text-gray-700'
  return (
    <span className={tone}>
      {shortDate(app.dueDate)}
      {urgent && days < 0 && ' · passed'}
      {urgent && days >= 0 && days <= 3 && ` · ${days === 0 ? 'today' : `${days}d`}`}
    </span>
  )
}

type Form = {
  company: string
  role: string
  url: string
  location: string
  category: string
  address: string
  status: Status
  parkedUntil: string
  waitingOn: string
  waitingUntil: string
  waitingTime: string
  dateApplied: string
  dueDate: string
  notes: string
  posting: string
}

const emptyForm: Form = { company: '', role: '', url: '', location: '', category: '', address: '', status: 'saved', parkedUntil: '', waitingOn: '', waitingUntil: '', waitingTime: '', dateApplied: '', dueDate: '', notes: '', posting: '' }

function DocPicker({ label, kind, pin, documents, disabled, onTailor, choice, setChoice }: {
  label: string
  kind: DocKind
  pin: PinnedDoc | null
  documents: DocSummary[]
  disabled: boolean
  onTailor: (documentId: string) => void
  choice: string
  setChoice: (id: string) => void
}) {
  const options = documents.filter((d) => d.kind === kind)
  const stillPinned = pin !== null && choice === pin.documentId
  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
      <div className="flex gap-2">
        <select className={inputClass} value={choice} disabled={disabled} onChange={(e) => setChoice(e.target.value)}>
          <option value="">None</option>
          {pin && !options.some((d) => d.id === pin.documentId) && <option value={pin.documentId}>{pin.name}</option>}
          {options.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {choice && (
          <button type="button" className={`${secondaryClass} shrink-0`} disabled={disabled} title="Make a copy just for this job, with {{company}}, {{role}} and {{date}} filled in" onClick={() => onTailor(choice)}>
            Copy
          </button>
        )}
      </div>
      {stillPinned && pin && (
        <p className="mt-1 text-xs text-gray-500">
          Copy kept from {shortDate(pin.pinnedAt)}: <a className="text-sky-800 underline" href={`/api/joblowski/revisions/${pin.revisionId}/pdf`}>PDF</a>
          {pin.changedSince && ' · the document has changed since. Moving this job to Applied takes a fresh copy.'}
        </p>
      )}
    </div>
  )
}

function Drawer({ app, documents, categories, onClose, onSaved }: {
  app: Application | null
  categories: string[]
  documents: DocSummary[]
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const router = useRouter()
  const [form, setForm] = useState<Form>(
    app
      ? {
          company: app.company,
          role: app.role,
          url: app.url ?? '',
          location: app.location ?? '',
          category: app.category ?? '',
          address: app.address ?? '',
          status: app.status,
          parkedUntil: app.parkedUntil ?? '',
          waitingOn: app.waitingOn ?? '',
          waitingUntil: app.waitingUntil ?? '',
          waitingTime: app.waitingTime ?? '',
          dateApplied: app.dateApplied ?? '',
          dueDate: app.dueDate ?? '',
          notes: app.notes,
          posting: app.posting,
        }
      : emptyForm,
  )
  const [resumeId, setResumeId] = useState(app?.resume?.documentId ?? '')
  const [letterId, setLetterId] = useState(app?.letter?.documentId ?? '')
  const [guidance, setGuidance] = useState('')
  const [drafting, setDrafting] = useState<DocKind | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [noteDate, setNoteDate] = useState(localToday)
  const [statusSaved, setStatusSaved] = useState(false)

  // What the form held when last saved, so closing can tell whether anything would be lost.
  const savedForm = useRef(JSON.stringify(form))
  const dirty = JSON.stringify(form) !== savedForm.current ||
    resumeId !== (app?.resume?.documentId ?? '') || letterId !== (app?.letter?.documentId ?? '')
  const close = () => {
    if (dirty && !busy && !window.confirm('Close without saving your changes?')) return
    onClose()
  }
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }))
  const urlBad = form.url.trim() !== '' && !isHttpUrl(form.url.trim())

  const persist = async (overrides: Partial<Form> = {}): Promise<void> => {
    const r = await send(overrides)
    // The job is saved either way; only the calendar entry is missing.
    if (r.calendar && r.calendar !== 'added') window.alert(r.calendar)
  }

  const send = async (overrides: Partial<Form>): Promise<{ calendar?: string | null }> => {
    const body = { ...form, ...overrides }
    if (app) {
      const payload: Record<string, unknown> = { ...body }
      // Only a changed choice is sent, so saving never replaces the kept copy.
      if (resumeId !== (app.resume?.documentId ?? '')) payload.resumeDocumentId = resumeId || null
      if (letterId !== (app.letter?.documentId ?? '')) payload.letterDocumentId = letterId || null
      return api<{ calendar?: string | null }>(`/api/joblowski/applications/${app.id}`, 'PATCH', payload)
    }
    const created = await api<{ id: string; existed: boolean }>('/api/joblowski/applications', 'POST', body)
    if (created.existed) throw new Error('You are already tracking a job with that link')
    return {}
  }

  const finish = async (run: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await run()
      await onSaved()
      onClose()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  const save = () => finish(persist)

  /** A status change on a tracked job is saved the moment it is picked, so closing the drawer can't lose it. */
  const changeStatus = async (status: Status) => {
    set('status', status)
    setStatusSaved(false)
    if (!app || status === 'parked') return // parking asks for a date first; Save does it
    setBusy(true)
    setError(null)
    // Sending it stamps the date applied; keep the form in step so a later Save doesn't clear it.
    const stamp = UNSENT_STATUSES.includes(form.status) && !UNSENT_STATUSES.includes(status) && !form.dateApplied ? { dateApplied: localToday() } : {}
    try {
      await api(`/api/joblowski/applications/${app.id}`, 'PATCH', { status, ...stamp })
      const cleared = { waitingOn: '', waitingUntil: '', waitingTime: '' } // a wait belongs to the status it was set in
      setForm((f) => ({ ...f, status, ...stamp, ...cleared }))
      savedForm.current = JSON.stringify({ ...JSON.parse(savedForm.current), status, ...stamp, ...cleared })
      setStatusSaved(true)
      await onSaved()
    } catch (err) {
      set('status', form.status)
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  /** Kept for later, or until a day: no due-date nag and no to-do in Dough until it is back. */
  const park = (until: string | null) => finish(() => persist({ status: 'parked', parkedUntil: until ?? '', waitingOn: '', waitingUntil: '', waitingTime: '' }))

  const logNote = async (e: FormEvent) => {
    e.preventDefault()
    if (!app || !note.trim()) return
    setBusy(true)
    setError(null)
    try {
      await api(`/api/joblowski/applications/${app.id}/log`, 'POST', { note, at: noteDate })
      setNote('')
      await onSaved()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  const removeNote = async (eventId: string) => {
    if (!app) return
    setError(null)
    try {
      await api(`/api/joblowski/applications/${app.id}/log`, 'DELETE', { eventId })
      await onSaved()
    } catch (err) {
      setError(message(err))
    }
  }
  const unpark = () =>
    finish(async () => {
      if (!app) return
      await persist({ status: 'parked' })
      await api(`/api/joblowski/applications/${app.id}`, 'PATCH', { unpark: true })
    })

  const remove = async () => {
    if (!app || !window.confirm(`Delete ${app.role} at ${app.company} from the tracker?`)) return
    setBusy(true)
    try {
      await api(`/api/joblowski/applications/${app.id}`, 'DELETE')
      await onSaved()
      onClose()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  const tailor = async (documentId: string) => {
    if (!app) return
    setBusy(true)
    setError(null)
    try {
      await persist()
      const { id } = await api<{ id: string }>(`/api/joblowski/applications/${app.id}/tailor`, 'POST', { documentId })
      router.push(`/joblowski/docs/${id}`)
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  const draft = async (kind: DocKind) => {
    if (!app) return
    setBusy(true)
    setDrafting(kind)
    setError(null)
    try {
      await persist()
      const { id } = await api<{ id: string }>(`/api/joblowski/applications/${app.id}/draft`, 'POST', {
        documentId: kind === 'resume' ? resumeId : letterId || null,
        kind,
        guidance,
      })
      router.push(`/joblowski/docs/${id}`)
    } catch (err) {
      setError(message(err))
      setBusy(false)
      setDrafting(null)
    }
  }

  const field = (label: string, key: 'company' | 'role' | 'location', required = false) => (
    <label className="block">
      <span className="block text-xs font-medium text-gray-600 mb-1">{label}{required && ' *'}</span>
      <input className={inputClass} value={form[key]} onChange={(e) => set(key, e.target.value)} />
    </label>
  )

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={close}>
      <div role="dialog" aria-modal aria-label={app ? 'Edit job' : 'Add job'} className="h-full w-full max-w-md overflow-y-auto bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-gray-900">{app ? 'Job details' : 'Add a job'}</h2>
          <button className="text-gray-500 hover:text-gray-900 text-xl leading-none" aria-label="Close" onClick={close}>×</button>
        </div>
        <div className="space-y-3">
          {field('Company', 'company', true)}
          {field('Role', 'role', true)}
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">Link to job</span>
            <span className="flex gap-2">
              <input className={`${inputClass} min-w-0 flex-1`} value={form.url} onChange={(e) => set('url', e.target.value)} placeholder="https://" />
              {/^https?:\/\/\S+$/i.test(form.url.trim()) && (
                <a
                  href={form.url.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    // A size makes the browser open a separate window, not a tab; middle-click still gives a tab.
                    e.preventDefault()
                    const w = Math.min(1200, window.screen.availWidth - 80)
                    const h = window.screen.availHeight - 80
                    window.open(form.url.trim(), '_blank', `noopener,noreferrer,width=${w},height=${h},left=40,top=40`)
                  }}
                  className="shrink-0 rounded-lg border border-gray-200 px-3 py-2 text-sm text-sky-800 hover:bg-sky-50"
                  title="Open the ad in a new window"
                >
                  Open ↗
                </a>
              )}
            </span>
            {urlBad && <span className="mt-1 block text-xs text-red-700">This must start with http:// or https://</span>}
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">Category</span>
            <input className={inputClass} list="joblowski-categories" value={form.category} onChange={(e) => set('category', e.target.value)} placeholder="Software / IT, Kitchen, …" />
            <datalist id="joblowski-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          {field('Location', 'location')}
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">Street address, for the map</span>
            <input className={inputClass} value={form.address} onChange={(e) => set('address', e.target.value)} placeholder="e.g. Gøteborggata 1, Oslo" />
            {app?.address && app.lat === null && form.address === app.address && (
              <span className="mt-1 block text-xs text-amber-800">OpenStreetMap could not find this address, so it is not on the map. Try the street and number, then the city.</span>
            )}
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">Status</span>
            <select className={inputClass} value={form.status} disabled={busy} onChange={(e) => void changeStatus(e.target.value as Status)}>
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
            {statusSaved && <span className="mt-1 block text-xs text-emerald-700">Status saved</span>}
          </label>
          {form.status === 'parked' && (
            <label className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">Comes back on (empty parks it until you say)</span>
              <input type="date" className={inputClass} value={form.parkedUntil} onChange={(e) => set('parkedUntil', e.target.value)} />
            </label>
          )}
          {form.status !== 'parked' && (
            <div className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">Waiting on</span>
              <div className="flex flex-wrap gap-2">
                <input className={`${inputClass} min-w-[9rem] flex-1`} value={form.waitingOn} onChange={(e) => set('waitingOn', e.target.value)} placeholder="the interview, their answer…" aria-label="Waiting on" />
                <input type="date" className="rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm text-gray-800" value={form.waitingUntil} onChange={(e) => set('waitingUntil', e.target.value)} aria-label="Until" />
                <input type="time" className="rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm text-gray-800" value={form.waitingTime} onChange={(e) => set('waitingTime', e.target.value)} aria-label="At" disabled={!form.waitingUntil} />
                {(form.waitingOn || form.waitingUntil) && (
                  <button type="button" className="text-xs text-gray-500 hover:text-gray-900" onClick={() => setForm((f) => ({ ...f, waitingOn: '', waitingUntil: '', waitingTime: '' }))}>Clear</button>
                )}
              </div>
              <span className="mt-1 block text-xs text-gray-500">No to-do while it waits; it comes back on the day. With a time, it goes in your calendar.</span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">Date applied</span>
              <input type="date" className={inputClass} value={form.dateApplied} onChange={(e) => set('dateApplied', e.target.value)} />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">Due date</span>
              <input type="date" className={inputClass} value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
            </label>
          </div>
          {app ? (
            <>
              <DocPicker label="Résumé" kind="resume" pin={app.resume} documents={documents} disabled={busy} onTailor={tailor} choice={resumeId} setChoice={setResumeId} />
              <DocPicker label="Cover letter" kind="letter" pin={app.letter} documents={documents} disabled={busy} onTailor={tailor} choice={letterId} setChoice={setLetterId} />
              <div className="rounded-lg bg-sky-50 p-3 space-y-2">
                <p className="text-sm font-medium text-gray-900">Draft with Claude</p>
                <label className="block">
                  <span className="sr-only">Job posting text</span>
                  <textarea className={inputClass} rows={4} value={form.posting} onChange={(e) => set('posting', e.target.value)} placeholder="Paste the job posting, or leave this empty to read the link above" />
                </label>
                <label className="block">
                  <span className="sr-only">Guidance for Claude</span>
                  <input className={inputClass} value={guidance} onChange={(e) => setGuidance(e.target.value)} placeholder="Anything to emphasise (optional)" />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={secondaryClass} disabled={busy || !resumeId} onClick={() => draft('resume')}>
                    {drafting === 'resume' ? 'Drafting…' : 'Draft résumé'}
                  </button>
                  <button type="button" className={secondaryClass} disabled={busy || !resumeId} onClick={() => draft('letter')}>
                    {drafting === 'letter' ? 'Drafting…' : 'Draft letter'}
                  </button>
                </div>
                <p className="text-xs text-gray-600">
                  {!resumeId ? 'Choose a résumé above to start from. ' : !letterId ? 'With no cover letter chosen, Claude writes one from your résumé. ' : ''}
                  Makes a new copy using only facts already in your résumé. This takes under a minute.
                </p>
              </div>
            </>
          ) : (
            <p className="text-xs text-gray-500">Once it is saved, you can attach a résumé and cover letter.</p>
          )}
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">Notes</span>
            <textarea className={inputClass} rows={4} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </label>
          {app && app.history.some((h) => isEmailNote(h.note)) && (
            <div>
              <p className="text-xs font-medium text-gray-600 mb-1">Emails</p>
              <ul className="space-y-1">
                {app.history.filter((h) => isEmailNote(h.note)).map((h) => {
                  const note = h.note as string
                  const cut = note.indexOf('\n')
                  return (
                    <li key={h.id} className="rounded-lg border border-gray-200 bg-white">
                      <details>
                        <summary className="flex cursor-pointer items-start gap-2 px-3 py-2 text-xs text-gray-700">
                          <span className="shrink-0 text-gray-500">{shortDate(h.at)}</span>
                          <span className="flex-1">{note.slice(0, cut).slice('Email from '.length)}</span>
                          <button type="button" className="text-gray-400 hover:text-red-700" title="Remove this email" aria-label="Remove this email" onClick={(e) => { e.preventDefault(); if (confirm('Remove this email from the job?')) removeNote(h.id) }}>×</button>
                        </summary>
                        <div className="max-h-96 overflow-auto whitespace-pre-wrap border-t border-gray-100 px-3 py-2 text-xs text-gray-700">{note.slice(cut).trim()}</div>
                      </details>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          {app && app.history.some((h) => isDocNote(h.note)) && (
            <div>
              <p className="text-xs font-medium text-gray-600 mb-1">Documents</p>
              <ul className="space-y-1">
                {app.history.filter((h) => isDocNote(h.note)).map((h) => {
                  const d = docOfNote(h.note as string)
                  return (
                    <li key={h.id} className="flex items-start gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700">
                      <span className="shrink-0 text-gray-500">{shortDate(h.at)}</span>
                      <span className="flex-1">
                        <a href={d.url} target="_blank" rel="noopener" className="text-sky-800 hover:underline">{d.title}</a>
                        {d.byline && <span className="block text-gray-500">{d.byline}</span>}
                      </span>
                      <button type="button" className="text-gray-400 hover:text-red-700" title="Remove this link (the document itself stays)" aria-label="Remove this document" onClick={() => removeNote(h.id)}>×</button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          {app && (
            <div>
              <p className="text-xs font-medium text-gray-600 mb-1">History</p>
              {app.history.some((h) => !isEmailNote(h.note) && !isDocNote(h.note)) && (
                <ul className="text-xs text-gray-600 space-y-0.5">
                  {app.history.filter((h) => !isEmailNote(h.note) && !isDocNote(h.note)).map((h) => (
                    <li key={h.id}>
                      {shortDate(h.at)}: {h.status ? STATUS_LABEL[h.status] : h.note}
                      {h.status === null && (
                        <button type="button" className="ml-2 text-gray-400 hover:text-red-700" title="Remove this note" aria-label="Remove this note" onClick={() => removeNote(h.id)}>×</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <form className="mt-2 flex flex-wrap gap-2" onSubmit={logNote}>
                <input className={`${inputClass} min-w-[10rem] flex-1`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Log what happened: took the test, second interview…" />
                <input type="date" className="rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm text-gray-800" value={noteDate} onChange={(e) => setNoteDate(e.target.value)} aria-label="When" />
                <button className={secondaryClass} disabled={busy || !note.trim()}>Log</button>
              </form>
              {app.source && <p className="mt-1 text-xs text-gray-500">Found via {sourceLabel(app.source)}</p>}
            </div>
          )}
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div className="flex items-center justify-between pt-1">
            <div className="flex flex-wrap items-center gap-3">
              <button className={primaryClass} disabled={busy || urlBad || !form.company.trim() || !form.role.trim()} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
              {app?.status === 'parked' && (
                <>
                  <button className={secondaryClass} disabled={busy} onClick={unpark}>Unpark</button>
                  {app.parkedUntil && <span className="text-xs text-gray-500">back on {shortDate(app.parkedUntil)}</span>}
                </>
              )}
              {app && OPEN_STATUSES.includes(app.status) && (
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"><JobControls onPark={park} /></span>
              )}
            </div>
            {app && <button className="text-sm text-gray-500 hover:text-red-700" disabled={busy} onClick={remove}>Delete</button>}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function TrackerTab({ applications, documents, reload, openJob = null, onOpened }: {
  applications: Application[]
  documents: DocSummary[]
  reload: () => Promise<void>
  /** A job to open on arrival, from a link in Dough or Next. */
  openJob?: string | null
  /** Called once that job is open, so the same link works again after the drawer is closed. */
  onOpened?: () => void
}) {
  const [filter, setFilter] = useState<Status | 'open' | 'all'>('open')
  const [sort, setSort] = useState<Sort>({ key: 'date', desc: true })
  const [category, setCategory] = useState<string>('')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Application | 'new' | null>(null)
  const reloadedFor = useRef<string | null>(null)

  useEffect(() => {
    if (!openJob) return
    const app = applications.find((a) => a.id === openJob)
    if (app) {
      setEditing(app)
      onOpened?.()
      return
    }
    // Tracked since this page loaded (from Search, Mail, another tab): fetch the list once and look again.
    if (reloadedFor.current === openJob) return
    reloadedFor.current = openJob
    void reload()
  }, [openJob, applications, onOpened, reload])

  const counts = useMemo(() => {
    const map = new Map<Status, number>()
    for (const a of applications) map.set(a.status, (map.get(a.status) ?? 0) + 1)
    return map
  }, [applications])

  // The two suggested, then any others in use, so a new one typed once is offered next time.
  const categories = useMemo(
    () => [...new Set([...CATEGORIES, ...applications.map((a) => a.category).filter((c): c is string => Boolean(c))])],
    [applications],
  )

  const shown = useMemo(() => {
    // Every word must appear somewhere in the job: "kokk oslo" finds Oslo cooks.
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const kept = applications.filter((a) => {
      if (filter === 'open' ? !OPEN_STATUSES.includes(a.status) : filter !== 'all' && a.status !== filter) return false
      if (category === '-' ? a.category : category && a.category !== category) return false
      if (!words.length) return true
      const hay = [a.company, a.role, a.category, a.location, a.address, a.notes, a.url].filter(Boolean).join(' ').toLowerCase()
      return words.every((w) => hay.includes(w))
    })
    const value = (a: Application): string | number | null => {
      switch (sort.key) {
        case 'company': return a.company.toLowerCase()
        case 'role': return a.role.toLowerCase()
        case 'category': return a.category?.toLowerCase() || null
        case 'status': return STATUSES.indexOf(a.status)
        case 'date': return dateOf(a)
        case 'due': return a.dueDate
        case 'sent': return (a.resume ? 2 : 0) + (a.letter ? 1 : 0) || null
      }
    }
    return [...kept].sort((a, b) => {
      const x = value(a)
      const y = value(b)
      // Empty cells stay at the bottom whichever way the column runs.
      if (x !== y) {
        if (x === null) return 1
        if (y === null) return -1
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
        if (c) return sort.desc ? -c : c
      }
      return dateOf(b).localeCompare(dateOf(a))
    })
  }, [applications, filter, sort, category, query])

  const header = (key: SortKey, label: string, className = '') => (
    <th className={`py-2 pr-4 whitespace-nowrap ${className}`} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      <button
        className={`font-medium hover:text-sky-800 ${sort.key === key ? 'text-gray-900' : ''}`}
        onClick={() => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: FIRST_DESC[key] }))}
        title={`Sort by ${label.toLowerCase()}`}
      >
        {label}{sort.key === key ? (sort.desc ? ' ↓' : ' ↑') : ''}
      </button>
    </th>
  )

  const open = applications.filter((a) => OPEN_STATUSES.includes(a.status)).length
  const chip = (key: Status | 'open' | 'all', label: string, n: number) => (
    <button
      key={key}
      onClick={() => setFilter(key)}
      className={`rounded-full px-3 py-1 text-xs whitespace-nowrap ${filter === key ? 'bg-sky-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
    >
      {label} {n}
    </button>
  )

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {chip('open', 'Open', open)}
        {STATUSES.map((s) => chip(s, STATUS_LABEL[s], counts.get(s) ?? 0))}
        {chip('all', 'All', applications.length)}
        <div className="ml-auto flex items-center gap-2">
          <button className={primaryClass} onClick={() => setEditing('new')}>Add job</button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="min-w-[12rem] flex-1">
          <span className="sr-only">Search the tracker</span>
          <input
            type="search"
            className={inputClass}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search company, role, notes, address…"
          />
        </label>
        <label>
          <span className="sr-only">Category</span>
          <select className="rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm text-gray-800" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c} ({applications.filter((a) => a.category === c).length})</option>
            ))}
            <option value="-">No category ({applications.filter((a) => !a.category).length})</option>
          </select>
        </label>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl bg-gray-50 p-6 text-center text-sm text-gray-600">
          {applications.length === 0 ? 'Nothing tracked yet. Add a job here, or choose Track on a search result.' : query || category ? 'No jobs match that search.' : 'No jobs with this status.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-xs font-medium text-gray-500">
                {header('company', 'Company')}
                {header('role', 'Role')}
                {header('category', 'Category', 'hidden md:table-cell')}
                {header('status', 'Status')}
                {header('date', 'Date', 'hidden sm:table-cell')}
                {header('due', 'Due')}
                {header('sent', 'Sent', 'hidden sm:table-cell')}
                <th className="py-2">Link</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.id} className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer" onClick={() => setEditing(a)}>
                  <td className="py-2.5 pr-4 font-medium text-gray-900">
                    <button className="text-left hover:underline" onClick={() => setEditing(a)}>{a.company}</button>
                  </td>
                  <td className="py-2.5 pr-4 text-gray-700 sm:min-w-[12rem]">
                    {a.role}
                    {a.category && <span className="block text-xs text-gray-500 md:hidden">{a.category}</span>}
                  </td>
                  <td className="hidden py-2.5 pr-4 text-gray-700 whitespace-nowrap md:table-cell">{a.category ?? <span className="text-gray-400">—</span>}</td>
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_PILL[a.status]}`}>{STATUS_LABEL[a.status]}</span>
                    {a.status === 'parked' && a.parkedUntil && <span className="ml-1 text-xs text-gray-500">until {shortDate(a.parkedUntil)}</span>}
                    {a.waitingOn && (
                      <span className="block text-xs text-gray-500" title="No to-do until then">
                        ⏳ {a.waitingOn}{a.waitingUntil && `, ${shortDate(a.waitingUntil)}`}{a.waitingTime && ` ${a.waitingTime}`}
                      </span>
                    )}
                  </td>
                  <td className="hidden py-2.5 pr-4 text-gray-700 whitespace-nowrap sm:table-cell">
                    {a.dateApplied
                      ? <span title="Applied">{shortDate(a.dateApplied)}</span>
                      : <span className="text-gray-400" title="Added; not applied yet">added {shortDate(a.createdAt)}</span>}
                  </td>
                  <td className="py-2.5 pr-4 whitespace-nowrap"><DueCell app={a} /></td>
                  <td className="hidden py-2.5 pr-4 text-xs text-gray-500 whitespace-nowrap sm:table-cell">{[a.resume && 'Résumé', a.letter && 'Letter'].filter(Boolean).join(', ') || '—'}</td>
                  <td className="py-2.5">
                    {a.url ? <a href={a.url} target="_blank" rel="noopener" className="text-sky-800 underline" onClick={(e) => e.stopPropagation()}>Open</a> : <span className="text-gray-400">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Drawer
          key={editing === 'new' ? 'new' : editing.id}
          app={editing === 'new' ? null : (applications.find((a) => a.id === editing.id) ?? editing)}
          categories={categories}
          documents={documents}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}
    </div>
  )
}
