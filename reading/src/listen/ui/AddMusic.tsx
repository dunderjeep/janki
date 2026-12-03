'use client'
/**
 * Adding music: files from this computer or phone, or links (one per line):
 * YouTube, Spotify, SoundCloud, Bandcamp, an audio file or stream, any page
 * with a player. Each link is looked up first, so its name can be put right
 * before it is kept.
 */
import { useRef, useState } from 'react'
import { player } from '../player/engine'
import { Art } from '../player/Panel'
import { api, AUDIO_ACCEPT, btn, field, isAudio, KIND_LABEL, KIND_STYLE, msg, previewItem, primary, uploadFile, type Candidate, type TrackView } from './bits'

type Upload = { name: string; progress: number; error?: string; done?: boolean }

export function useUploads(onAdded: (t: TrackView) => void, playlistId?: string) {
  const [uploads, setUploads] = useState<Upload[]>([])
  const busy = useRef(false)
  const queue = useRef<File[]>([])

  const pump = async () => {
    if (busy.current) return
    busy.current = true
    while (queue.current.length) {
      const file = queue.current.shift()!
      const mark = (u: Partial<Upload>) => setUploads((us) => us.map((x) => (x.name === file.name && !x.done && !x.error ? { ...x, ...u } : x)))
      try {
        const t = await uploadFile(file, (p) => mark({ progress: p }), playlistId)
        mark({ progress: 1, done: true })
        onAdded(t)
      } catch (e) {
        mark({ error: msg(e) })
      }
    }
    busy.current = false
  }

  const add = (files: File[]) => {
    const audio = files.filter(isAudio)
    const skipped = files.filter((f) => !isAudio(f))
    setUploads((us) => [...us, ...audio.map((f) => ({ name: f.name, progress: 0 })), ...skipped.map((f) => ({ name: f.name, progress: 0, error: 'Not a music file' }))])
    queue.current.push(...audio)
    void pump()
  }
  return { uploads, add, clearDone: () => setUploads((us) => us.filter((u) => !u.done)) }
}

export function UploadList({ uploads }: { uploads: Upload[] }) {
  if (!uploads.length) return null
  return (
    <ul className="max-h-56 space-y-1 overflow-y-auto text-xs">
      {uploads.map((u, i) => (
        <li key={`${u.name}-${i}`} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-gray-800">{u.name}</span>
          {u.error ? <span className="text-red-700">{u.error}</span>
            : u.done ? <span className="text-emerald-700">added</span>
              : <span className="h-1.5 w-24 overflow-hidden rounded bg-gray-100"><span className="block h-full bg-amber-600 transition-[width]" style={{ width: `${Math.round(u.progress * 100)}%` }} /></span>}
        </li>
      ))}
    </ul>
  )
}

type Found = { link: string; c?: Candidate; error?: string; saved?: boolean }

export default function AddMusic({ canUpload, playlistId, onAdded, onClose }: { canUpload: boolean; playlistId?: string; onAdded: (t: TrackView) => void; onClose: () => void }) {
  const [tab, setTab] = useState<'files' | 'links'>(canUpload ? 'files' : 'links')
  const { uploads, add } = useUploads(onAdded, playlistId)
  const [over, setOver] = useState(false)
  const [text, setText] = useState('')
  const [found, setFound] = useState<Found[]>([])
  const [looking, setLooking] = useState(false)
  const pick = useRef<HTMLInputElement>(null)

  const look = async () => {
    // An <iframe> embed code is one link: its src.
    const frames = [...text.matchAll(/<iframe[^>]+src=["']([^"']+)["'][^>]*>(\s*<\/iframe>)?/gi)]
    const rest = frames.reduce((t, m) => t.replace(m[0], ' '), text)
    const links = [...new Set([...frames.map((m) => m[1].replace(/&amp;/g, '&')), ...rest.split(/\s+/).map((s) => s.trim()).filter((s) => /^(https?:\/\/|spotify:|[\w-]+\.[\w.-]+\/)/i.test(s))])].slice(0, 50)
    if (!links.length) return
    setLooking(true)
    setFound(links.map((link) => ({ link })))
    for (const link of links) {
      try {
        const c = await api<Candidate>(`lookup?${new URLSearchParams({ q: link })}`)
        setFound((f) => f.map((x) => (x.link === link ? { ...x, c } : x)))
      } catch (e) {
        setFound((f) => f.map((x) => (x.link === link ? { ...x, error: msg(e) } : x)))
      }
    }
    setLooking(false)
  }

  const edit = (link: string, patch: Partial<Candidate>) => setFound((f) => f.map((x) => (x.link === link && x.c ? { ...x, c: { ...x.c, ...patch } } : x)))

  const save = async (f: Found, stream = false) => {
    try {
      const t = await api<TrackView>('tracks/link', 'POST', stream ? { stream: f.link, playlistId } : { candidate: f.c, playlistId })
      setFound((all) => all.map((x) => (x.link === f.link ? { ...x, saved: true, error: undefined } : x)))
      onAdded(t)
      return t
    } catch (e) {
      setFound((all) => all.map((x) => (x.link === f.link ? { ...x, error: msg(e) } : x)))
    }
  }

  const ready = found.filter((f) => f.c && !f.saved)

  return (
    <div className="space-y-4">
      <div role="tablist" className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
        {canUpload && <button role="tab" aria-selected={tab === 'files'} onClick={() => setTab('files')} className={`rounded-md px-3 py-1 text-xs ${tab === 'files' ? 'bg-gray-800 text-white' : 'text-gray-600'}`}>Files</button>}
        <button role="tab" aria-selected={tab === 'links'} onClick={() => setTab('links')} className={`rounded-md px-3 py-1 text-xs ${tab === 'links' ? 'bg-gray-800 text-white' : 'text-gray-600'}`}>Links</button>
      </div>

      {tab === 'files' && (
        <div className="space-y-3">
          <div onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]) }}
            className={`rounded-xl border-2 border-dashed p-8 text-center text-sm ${over ? 'border-amber-600 bg-amber-50' : 'border-gray-300 text-gray-600'}`}>
            Drop music files here: MP3, M4A, FLAC, OGG, Opus, WAV.<br />
            <button className="mt-2 underline" onClick={() => pick.current?.click()}>or choose them</button>
            <input ref={pick} type="file" multiple accept={AUDIO_ACCEPT} className="hidden" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = '' }} />
            <p className="mt-2 text-[11px] text-gray-400">Names, album and cover come from the file&apos;s own tags. Up to 1 GB each.</p>
          </div>
          <UploadList uploads={uploads} />
        </div>
      )}

      {tab === 'links' && (
        <div className="space-y-3">
          <textarea className={`${field} h-24 font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={'Paste links, one per line:\nhttps://www.youtube.com/watch?v=…\nhttps://open.spotify.com/track/…\nhttps://soundcloud.com/…   https://…/song.mp3\nBandcamp: its Share → Embed code'} />
          <div className="flex justify-end"><button className={primary} disabled={looking || !text.trim()} onClick={look}>{looking ? 'Looking…' : 'Look them up'}</button></div>
          {found.length > 0 && (
            <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
              {found.map((f) => (
                <li key={f.link} className="flex gap-3 rounded-lg border border-gray-200 p-2">
                  <Art src={f.c?.artUrl ?? null} title={f.c?.title ?? f.link} className="w-14 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1">
                    {!f.c && !f.error && <p className="truncate text-xs text-gray-500">Looking up {f.link}…</p>}
                    {f.c && (
                      <>
                        <div className="flex gap-1">
                          <input className={`${field} text-xs`} value={f.c.title} aria-label="Title" disabled={f.saved} onChange={(e) => edit(f.link, { title: e.target.value })} />
                          <input className={`${field} text-xs`} value={f.c.artist} placeholder="Artist" aria-label="Artist" disabled={f.saved} onChange={(e) => edit(f.link, { artist: e.target.value })} />
                        </div>
                        <p className="flex items-center gap-2 text-[11px] text-gray-500">
                          <span className={`rounded px-1.5 py-0.5 ${KIND_STYLE[f.c.kind]}`}>{KIND_LABEL[f.c.kind]}</span>
                          {f.c.note && <span>{f.c.note}</span>}
                        </p>
                      </>
                    )}
                    {f.error && (
                      <p className="text-xs text-red-700">{f.error}{' '}
                        {!f.saved && <button className="text-gray-700 underline" onClick={() => save(f, true)}>Keep it as a stream or audio file anyway</button>}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {f.c && <button className={btn} onClick={() => player.playNow(previewItem(f.c!))}>▶ Try</button>}
                    {f.c && !f.saved && <button className={btn} onClick={() => save(f)}>Add</button>}
                    {f.saved && <span className="text-xs text-emerald-700">added</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {ready.length > 1 && (
            <div className="flex justify-end">
              <button className={primary} onClick={async () => { for (const f of ready) await save(f) }}>Add all {ready.length}</button>
            </div>
          )}
        </div>
      )}

      <div className="flex justify-end border-t border-gray-100 pt-3"><button className={btn} onClick={onClose}>Done</button></div>
    </div>
  )
}

