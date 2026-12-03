'use client'

/**
 * Pick a theme for everywhere, and let any app wear its own. Kept in a cookie
 * (this browser), applied at once: themes are only CSS variables, so nothing
 * reloads.
 */

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Logo from '@/components/Logo'
import { imageSrc } from '@/lib/porcupin/types'
import { AREAS, THEMES, applyTheme, readPrefs, savePrefs, type ThemeId, type ThemePrefs } from '@/themes/list'

export default function Appearance() {
  const router = useRouter()
  const [prefs, setPrefs] = useState<ThemePrefs | null>(null)
  useEffect(() => setPrefs(readPrefs()), [])

  const change = (next: ThemePrefs) => {
    setPrefs(next)
    savePrefs(next)
    applyTheme()
    // The home page draws its grid differently in Cassette, on the server.
    router.refresh()
  }

  if (!prefs) return <div className="max-w-xl mx-auto px-6 py-8" />

  const setApp = (prefix: string, v: string) => {
    const apps = { ...prefs.apps }
    if (v === '') delete apps[prefix]
    else apps[prefix] = v as ThemeId
    change({ ...prefs, apps })
  }

  return (
    <div className="max-w-xl mx-auto px-6 py-8">
      <h2 className="text-sm font-semibold text-gray-900">Everywhere</h2>
      <p className="mt-1 text-sm text-gray-500">The look of every app that has no theme of its own.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {THEMES.map((t) => {
          const on = prefs.all === t.id
          return (
            <button key={t.id} onClick={() => change({ ...prefs, all: t.id })} aria-pressed={on}
              className={`flex gap-3 rounded-xl border p-3 text-left transition-colors ${on ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 hover:border-gray-400'}`}>
              <Swatch colours={t.swatch} />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-900">{t.label}</span>
                <span className="block text-xs leading-snug text-gray-500">{t.blurb}</span>
              </span>
            </button>
          )
        })}
      </div>

      <LogoPicker prefs={prefs} onChange={change} />

      <h2 className="mt-8 text-sm font-semibold text-gray-900">Per app</h2>
      <p className="mt-1 text-sm text-gray-500">Give an app a look of its own, say Next as a terminal.</p>
      <ul className="mt-3 divide-y divide-gray-100 rounded-xl border border-gray-200">
        {AREAS.map((a) => {
          const own = prefs.apps[a.prefix]
          const t = THEMES.find((x) => x.id === own)
          return (
            <li key={a.prefix} className="flex items-center gap-3 px-3 py-2">
              <Swatch colours={(t ?? THEMES.find((x) => x.id === prefs.all)!).swatch} small faded={!own} />
              <span className="flex-1 text-sm text-gray-800">{a.label}</span>
              <select value={own ?? ''} onChange={(e) => setApp(a.prefix, e.target.value)}
                aria-label={`Theme for ${a.label}`}
                className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm text-gray-700">
                <option value="">Same as everywhere</option>
                {THEMES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-xs text-gray-400">Kept in this browser.</p>
    </div>
  )
}

function Swatch({ colours: [bg, ink, accent], small, faded }: { colours: [string, string, string]; small?: boolean; faded?: boolean }) {
  return (
    <span aria-hidden className={`relative shrink-0 overflow-hidden rounded-md ring-1 ring-black/10 ${small ? 'h-6 w-6' : 'h-12 w-12'} ${faded ? 'opacity-40' : ''}`}
      style={{ background: bg }}>
      <span className="absolute left-[18%] top-[22%] h-[14%] w-[55%]" style={{ background: ink }} />
      <span className="absolute left-[18%] top-[48%] h-[14%] w-[35%]" style={{ background: ink, opacity: 0.6 }} />
      <span className="absolute bottom-[14%] right-[14%] h-[22%] w-[22%] rounded-full" style={{ background: accent }} />
    </span>
  )
}

type Choice = { url: string; label: string }

/** The logo's icon: each theme's own, or a picture of yours from Porcupin or Sketch. */
function LogoPicker({ prefs, onChange }: { prefs: ThemePrefs; onChange: (p: ThemePrefs) => void }) {
  const [source, setSource] = useState<'porcupin' | 'sketch' | null>(null)
  const [choices, setChoices] = useState<Choice[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!source) return
    setChoices(null); setError('')
    const load = source === 'porcupin'
      ? fetch('/api/scatterbrain/pins').then((r) => r.json()).then((x: { pins?: { id: string; title: string | null; filename: string; nsfw: boolean }[] }) =>
          (x.pins ?? []).filter((p) => !p.nsfw).map((p) => ({ url: imageSrc(p.id, 'thumb'), label: p.title ?? p.filename })))
      : fetch('/api/sketch/drawings').then((r) => r.json()).then((x: unknown) => {
          const list = (Array.isArray(x) ? x : (x as { drawings?: unknown[] }).drawings ?? []) as { id: string; title: string; hasSvg: boolean }[]
          return list.filter((d) => d.hasSvg).map((d) => ({ url: `/api/sketch/drawings/${encodeURIComponent(d.id)}/svg`, label: d.title }))
        })
    load.then(setChoices).catch(() => setError('Could not load those pictures'))
  }, [source])

  const pick = (logo: string | undefined) => {
    const { logo: _old, ...rest } = prefs // eslint-disable-line @typescript-eslint/no-unused-vars
    onChange(logo ? { ...rest, logo } : rest)
  }

  const tab = (on: boolean) => `rounded-lg border px-3 py-1.5 text-sm ${on ? 'border-indigo-500 bg-indigo-50 text-gray-900' : 'border-gray-200 text-gray-600 hover:border-gray-400'}`

  return (
    <>
      <h2 className="mt-8 text-sm font-semibold text-gray-900">Logo</h2>
      <p className="mt-1 text-sm text-gray-500">Each theme brings its own; or put a picture of yours in its place, in every theme.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="rounded-lg border border-gray-200 bg-white px-3 py-2"><Logo className="h-9" /></span>
        <button onClick={() => { pick(undefined); setSource(null) }} className={tab(!prefs.logo && !source)}>The theme&apos;s own</button>
        <button onClick={() => setSource('porcupin')} className={tab(source === 'porcupin')}>From Porcupin</button>
        <button onClick={() => setSource('sketch')} className={tab(source === 'sketch')}>From Sketch</button>
      </div>
      {source && (
        <div className="mt-3 rounded-xl border border-gray-200 p-3">
          {error && <p className="text-sm text-red-700">{error}</p>}
          {!choices && !error && <p className="text-sm text-gray-400">Loading…</p>}
          {choices?.length === 0 && <p className="text-sm text-gray-500">Nothing there yet{source === 'sketch' ? ' (a drawing gets a picture once it has been saved)' : ''}.</p>}
          {choices && choices.length > 0 && (
            <div className="grid max-h-72 grid-cols-5 gap-2 overflow-y-auto sm:grid-cols-6">
              {choices.map((c) => (
                <button key={c.url} onClick={() => pick(c.url)} title={c.label} aria-pressed={prefs.logo === c.url}
                  className={`aspect-square overflow-hidden rounded-lg border bg-white ${prefs.logo === c.url ? 'border-indigo-500 ring-2 ring-indigo-500' : 'border-gray-200 hover:border-gray-400'}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={c.url} alt={c.label} loading="lazy" className="h-full w-full object-cover"
                    // A pin with no picture of its own (a link, a video) has nothing to show here.
                    onError={(e) => { (e.currentTarget.parentElement as HTMLElement).hidden = true }} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}
