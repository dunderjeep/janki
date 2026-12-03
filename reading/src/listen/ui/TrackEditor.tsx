'use client'
/** One track: its names and tags, its cover, where it plays from, and taking it away. */
import { useRef, useState } from 'react'
import { artUrl, player, toItem } from '../player/engine'
import { Art } from '../player/Panel'
import { api, btn, dur, field, findOn, KIND_LABEL, KIND_STYLE, msg, primary, TO_LISTEN, type TrackView } from './bits'

export default function TrackEditor({ track, onChanged, onRemoved, onClose }: {
  track: TrackView; onChanged: (t: TrackView) => void; onRemoved: (id: string) => void; onClose: () => void
}) {
  const [t, setT] = useState(track)
  const [f, setF] = useState({ title: track.title, artist: track.artist, album: track.album, trackNo: track.trackNo?.toString() ?? '', year: track.year?.toString() ?? '', tags: track.tags.join(', ') })
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pic = useRef<HTMLInputElement>(null)

  const done = (n: TrackView) => { setT(n); onChanged(n) }
  const go = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn() } catch (e) { setError(msg(e)) } setBusy(false) }

  const save = () => go(async () => {
    const num = (s: string) => (s.trim() ? Number(s) : null)
    done(await api<TrackView>(`tracks/${t.id}`, 'PATCH', {
      title: f.title, artist: f.artist, album: f.album, trackNo: num(f.trackNo), year: num(f.year),
      tags: f.tags.split(',').map((x) => x.trim()).filter(Boolean),
    }))
    onClose()
  })

  const heard = t.tags.includes(TO_LISTEN)
  const on = findOn(t)

  return (
    <div className="space-y-4">
      <div className="flex gap-4">
        <div className="w-32 shrink-0 space-y-1">
          <Art src={artUrl(t)} title={t.title} className="w-32" />
          <div className="flex flex-wrap gap-1">
            <button className={btn} onClick={() => pic.current?.click()}>Picture…</button>
            {t.art && <button className={btn} onClick={() => go(async () => done(await api<TrackView>(`tracks/${t.id}/art`, 'PUT', { none: true })))}>None</button>}
          </div>
          <input ref={pic} type="file" accept="image/*" className="hidden" onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            const fd = new FormData()
            fd.append('file', file)
            void go(async () => done(await api<TrackView>(`tracks/${t.id}/art`, 'PUT', fd)))
          }} />
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 text-xs text-gray-600">
          <label className="col-span-2">Title<input className={field} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label>Artist<input className={field} value={f.artist} onChange={(e) => setF({ ...f, artist: e.target.value })} /></label>
          <label>Album<input className={field} value={f.album} onChange={(e) => setF({ ...f, album: e.target.value })} /></label>
          <label>Track no.<input className={field} inputMode="numeric" value={f.trackNo} onChange={(e) => setF({ ...f, trackNo: e.target.value.replace(/\D/g, '') })} /></label>
          <label>Year<input className={field} inputMode="numeric" value={f.year} onChange={(e) => setF({ ...f, year: e.target.value.replace(/\D/g, '') })} /></label>
          <label className="col-span-2">Tags, with commas<input className={field} value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} placeholder="norsk, running, to listen" /></label>
        </div>
      </div>

      <div className="space-y-2 rounded-lg bg-gray-50 p-3 text-xs text-gray-600">
        <p className="flex flex-wrap items-center gap-2">
          <span className={`rounded px-1.5 py-0.5 ${KIND_STYLE[t.kind]}`}>{KIND_LABEL[t.kind]}</span>
          {t.kind === 'file' && <span>{t.fileName} · {t.fileSize ? `${(t.fileSize / 1048576).toFixed(1)} MB` : ''}</span>}
          {t.duration && <span>{dur(t.duration)}</span>}
          <span>played {t.plays} {t.plays === 1 ? 'time' : 'times'}</span>
          {t.sourceUrl && <a href={t.sourceUrl} target="_blank" rel="noreferrer" className="underline">where it came from</a>}
        </p>
        {t.kind !== 'file' && (
          <>
            <p>
              {t.kind === 'deezer' || (t.kind === 'url' && /itunes\.apple\.com/.test(t.ref)) ? 'This is a 30-second preview. ' : ''}
              Play it from a link instead (the whole song on YouTube, Spotify, SoundCloud…): its names stay.{' '}
              Look on <a href={on.youtube} target="_blank" rel="noreferrer" className="text-red-700 underline">YouTube</a> or{' '}
              <a href={on.spotify} target="_blank" rel="noreferrer" className="text-emerald-700 underline">Spotify</a>.
            </p>
            <form className="flex gap-2" onSubmit={(e) => {
              e.preventDefault()
              void go(async () => { done(await api<TrackView>(`tracks/${t.id}/relink`, 'POST', { link })); setLink('') })
            }}>
              <input className={field} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
              <button className={btn} disabled={busy || !link.trim()}>Use this link</button>
            </form>
          </>
        )}
      </div>

      {error && <p className="text-xs text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
        <button className={btn} onClick={() => player.playNow(toItem(t))}>▶ Play</button>
        {heard && <button className={btn} title={`Take it off “${TO_LISTEN}”`} onClick={() => go(async () => {
          const n = await api<TrackView>(`tracks/${t.id}`, 'PATCH', { tags: t.tags.filter((x) => x !== TO_LISTEN) })
          done(n); setF((x) => ({ ...x, tags: n.tags.join(', ') }))
        })}>✓ Heard it</button>}
        <button className="text-xs text-red-700 underline" onClick={() => {
          if (!confirm(`Remove “${t.title}”${t.kind === 'file' ? ' and its file' : ''}?`)) return
          void go(async () => { await api(`tracks/${t.id}`, 'DELETE'); onRemoved(t.id) })
        }}>Remove</button>
        <span className="ml-auto flex gap-2">
          <button className={btn} onClick={onClose}>Cancel</button>
          <button className={primary} disabled={busy || !f.title.trim()} onClick={save}>Save</button>
        </span>
      </div>
    </div>
  )
}
