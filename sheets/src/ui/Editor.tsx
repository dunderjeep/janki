'use client'
/**
 * One workbook in Univer. Loads it, saves it a moment after each change (and
 * at once on Ctrl+S, or before going to another workbook), and refuses to
 * overwrite a copy that changed somewhere else since it was opened.
 *
 * Univer is loaded in the browser only, the first time a workbook is opened.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { UWorkbook } from '../lib/convert'
import type { WorkbookView } from '../lib/store'
import { hostTheme, watchTheme } from './theme'

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'clash' | 'error'

export type EditorHandle = {
  /** Saves now, if anything changed. Resolves false if the save failed. */
  flush(): Promise<boolean>
  /** The sheet on show, for exporting one sheet as CSV. */
  activeSheetId(): string | null
  /** The workbook as it stands in the editor. */
  snapshot(): UWorkbook | null
}

type Props = {
  workbook: WorkbookView
  onState(state: SaveState, info?: { updatedAt?: string; error?: string }): void
}

const SAVE_AFTER = 800

/** Univer's mutations are the commands that change the workbook (type 2); the rest move the selection or the view. */
const MUTATION = 2

const Editor = forwardRef<EditorHandle, Props>(function Editor({ workbook, onState }, ref) {
  const box = useRef<HTMLDivElement>(null)
  const api = useRef<{ save(): UWorkbook | null; sheet(): string | null } | null>(null)
  const version = useRef(workbook.version)
  const saved = useRef('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef<Promise<boolean> | null>(null)
  const clash = useRef(false)
  const stateCb = useRef(onState)
  stateCb.current = onState
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState('')

  const save = async (): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (inFlight.current) await inFlight.current
    if (clash.current || !api.current) return !clash.current
    const data = api.current.save()
    if (!data) return true
    const json = JSON.stringify(data)
    if (json === saved.current) { stateCb.current('saved'); return true }
    const run = (async () => {
      stateCb.current('saving')
      try {
        const res = await fetch(`/api/sheets/books/${workbook.id}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data, version: version.current }),
        })
        const body = await res.json().catch(() => ({}))
        if (res.status === 409) { clash.current = true; stateCb.current('clash', { error: body.error }); return false }
        if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
        version.current = body.version
        saved.current = json
        // Changed again while that save was on its way: go round once more.
        const now = api.current?.save()
        stateCb.current(now && JSON.stringify(now) !== json ? 'unsaved' : 'saved', { updatedAt: body.updatedAt })
        return true
      } catch (e) {
        stateCb.current('error', { error: e instanceof Error ? e.message : 'Not saved' })
        return false
      } finally {
        inFlight.current = null
      }
    })()
    inFlight.current = run
    return run
  }
  const saveRef = useRef(save)
  saveRef.current = save

  useImperativeHandle(ref, () => ({
    flush: () => saveRef.current(),
    activeSheetId: () => api.current?.sheet() ?? null,
    snapshot: () => api.current?.save() ?? null,
  }), [])

  useEffect(() => {
    let live = true
    let dispose = () => {}
    ;(async () => {
      try {
        const [{ createUniver, LocaleType, mergeLocales, defaultTheme }, { UniverSheetsCorePreset }, { default: enUS }] = await Promise.all([
          import('@univerjs/presets'),
          import('@univerjs/preset-sheets-core'),
          import('@univerjs/preset-sheets-core/locales/en-US'),
        ])
        if (!live || !box.current) return
        let current = hostTheme(defaultTheme)
        const { univer, univerAPI } = createUniver({
          locale: LocaleType.EN_US,
          locales: { [LocaleType.EN_US]: mergeLocales(enUS) },
          theme: current.theme,
          darkMode: current.dark,
          presets: [UniverSheetsCorePreset({ container: box.current })],
        })
        const fWorkbook = univerAPI.createWorkbook(workbook.data as never)
        api.current = {
          save: () => (univerAPI.getActiveWorkbook()?.save() as unknown as UWorkbook) ?? null,
          sheet: () => univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId() ?? null,
        }
        saved.current = JSON.stringify(fWorkbook.save())
        // Work every formula out afresh, as a spreadsheet does on opening: a
        // file may carry no results, or stale ones. Results that differ are saved.
        univerAPI.getFormula().executeCalculation()

        const changes = univerAPI.addEvent(univerAPI.Event.CommandExecuted, (e) => {
          if (e.type !== MUTATION || clash.current) return
          stateCb.current('unsaved')
          if (timer.current) clearTimeout(timer.current)
          timer.current = setTimeout(() => void saveRef.current(), SAVE_AFTER)
        })
        const unwatch = watchTheme(() => {
          const next = hostTheme(defaultTheme)
          if (next.key === current.key) return
          current = next
          univerAPI.setTheme(next.theme)
          univerAPI.toggleDarkMode(next.dark)
        })
        dispose = () => {
          unwatch()
          changes.dispose()
          api.current = null
          // Univer has a React root of its own, which can't be unmounted while React is rendering this one.
          setTimeout(() => univer.dispose(), 0)
        }
        setLoading(false)
      } catch (e) {
        console.error('[sheets] editor', e)
        if (live) { setFailed(e instanceof Error ? e.message : 'The editor did not load'); setLoading(false) }
      }
    })()
    return () => {
      live = false
      // Last changes go out before Univer does. The snapshot is taken now, while it still exists.
      if (timer.current && api.current) {
        clearTimeout(timer.current)
        timer.current = null
        const data = api.current.save()
        const json = data ? JSON.stringify(data) : ''
        if (data && json !== saved.current && !clash.current) {
          const body = JSON.stringify({ data, version: version.current })
          // keepalive lets it finish if the page is going away, but only carries 64 KB.
          void fetch(`/api/sheets/books/${workbook.id}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, keepalive: body.length < 60_000, body,
          })
        }
      }
      dispose()
    }
    // One Univer per workbook: the parent remounts this with a key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Ctrl+S saves now instead of saving the web page; leaving with changes unsaved asks first.
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void saveRef.current() }
    }
    const leave = (e: BeforeUnloadEvent) => {
      if (timer.current || inFlight.current) { e.preventDefault(); e.returnValue = '' }
    }
    window.addEventListener('keydown', keys)
    window.addEventListener('beforeunload', leave)
    return () => { window.removeEventListener('keydown', keys); window.removeEventListener('beforeunload', leave) }
  }, [])

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={box} data-sheets="univer" className="absolute inset-0" />
      {loading && <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-500">Opening…</div>}
      {failed && <div className="absolute inset-0 flex items-center justify-center p-6 text-sm text-red-700">The spreadsheet editor did not load: {failed}</div>}
    </div>
  )
})

export default Editor
