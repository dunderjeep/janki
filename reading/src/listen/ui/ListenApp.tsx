'use client'
/**
 * Dude Listens: music of your own, files and links, in one library.
 *
 *   Everything · To listen · Recently played · Most played · each playlist
 *   narrowed by where it plays from (Files, YouTube, Spotify, …) and by a tag
 *
 * Click a row to play from there down; the queue is the list as shown. Drop
 * music files anywhere on the page to add them. The player is in the header
 * of every janki page, so music keeps going in other apps; "Pop out" in it
 * gives it a window of its own.
 *
 * Keys: / search, a add, f find a song, Esc close.
 */
import { useEffect, useMemo, useState } from 'react'
import { artUrl, current, player, toItem, useListen } from '../player/engine'
import { Art } from '../player/Panel'
import AddMusic, { UploadList, useUploads } from './AddMusic'
import FindSongs from './FindSongs'
import TrackEditor from './TrackEditor'
import { api, btn, dur, field, KIND_LABEL, KIND_STYLE, Modal, msg, primary, TO_LISTEN, type Kind, type PlaylistView, type TrackView } from './bits'

export type ListenAppProps = { tracks: TrackView[]; playlists: PlaylistView[]; canUpload: boolean }

type View = { kind: 'all' } | { kind: 'tolisten' } | { kind: 'recent' } | { kind: 'most' } | { kind: 'playlist'; id: string }
type Source = 'all' | 'file' | 'stream' | Kind

const SOURCES: [Source, string][] = [['all', 'Everywhere'], ['file', 'Files'], ['youtube', 'YouTube'], ['spotify', 'Spotify'], ['soundcloud', 'SoundCloud'], ['deezer', 'Previews'], ['stream', 'Other']]
const sourceOk = (t: TrackView, s: Source) => s === 'all' || (s === 'stream' ? t.kind === 'url' || t.kind === 'embed' : t.kind === s)
const typing = (el: EventTarget | null) => { const x = el as HTMLElement | null; return !!x && (/^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName) || x.isContentEditable) }
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

function RowMenu({ t, playlists, onEdit, onAddTo, inPlaylist, onTakeOff }: {
  t: TrackView; playlists: PlaylistView[]; onEdit: () => void; onAddTo: (pid: string | null) => void; inPlaylist: boolean; onTakeOff: () => void
}) {
  const [open, setOpen] = useState(false)
  const item = 'block w-full px-3 py-1.5 text-left text-xs text-gray-700 hover:bg-gray-50'
  return (
    <span className="relative" onClick={(e) => e.stopPropagation()}>
      <button className="rounded px-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-800" aria-label="More" onClick={() => setOpen((o) => !o)}>⋯</button>
      {open && (
        <>
          <span className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <span className="absolute right-0 top-6 z-40 block w-52 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
            <button className={item} onClick={() => { player.playNext([toItem(t)]); setOpen(false) }}>Play next</button>
            <button className={item} onClick={() => { player.enqueue([toItem(t)]); setOpen(false) }}>Add to the queue</button>
            <span className="block border-t border-gray-100 px-3 pb-0.5 pt-1.5 text-[10px] uppercase tracking-wide text-gray-400">Add to a playlist</span>
            {playlists.map((p) => <button key={p.id} className={item} onClick={() => { onAddTo(p.id); setOpen(false) }}>{p.name}</button>)}
            <button className={item} onClick={() => { onAddTo(null); setOpen(false) }}>New playlist…</button>
            <span className="block border-t border-gray-100" />
            {inPlaylist && <button className={item} onClick={() => { onTakeOff(); setOpen(false) }}>Take off this playlist</button>}
            <button className={item} onClick={() => { onEdit(); setOpen(false) }}>Edit…</button>
          </span>
        </>
      )}
    </span>
  )
}

export default function ListenApp({ tracks: initial, playlists: initialPls, canUpload }: ListenAppProps) {
  const [tracks, setTracks] = useState(initial)
  const [playlists, setPlaylists] = useState(initialPls)
  const [view, setView] = useState<View>({ kind: 'all' })
  const [source, setSource] = useState<Source>('all')
  const [tag, setTag] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [finding, setFinding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [over, setOver] = useState(false)
  const s = useListen()
  const playingId = current(s)?.id

  const added = (t: TrackView) => setTracks((ts) => (ts.some((x) => x.id === t.id) ? ts.map((x) => (x.id === t.id ? t : x)) : [t, ...ts]))
  const playlist = view.kind === 'playlist' ? playlists.find((p) => p.id === view.id) ?? null : null
  const reloadPlaylists = async () => setPlaylists((await api<{ playlists: PlaylistView[] }>('playlists')).playlists)
  const drops = useUploads(added, playlist?.id)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || adding || finding || editing) return
      if (e.key === '/') { e.preventDefault(); document.getElementById('listen-search')?.focus() }
      if (e.key === 'a') { e.preventDefault(); setAdding(true) }
      if (e.key === 'f') { e.preventDefault(); setFinding(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [adding, finding, editing])

  // Files dropped anywhere on the page.
  useEffect(() => {
    if (!canUpload) return
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files')
    const onOver = (e: DragEvent) => { if (hasFiles(e) && !adding) { e.preventDefault(); setOver(true) } }
    const onLeave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false) }
    const onDrop = (e: DragEvent) => { if (!hasFiles(e) || adding) return; e.preventDefault(); setOver(false); drops.add([...(e.dataTransfer?.files ?? [])]) }
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return () => { window.removeEventListener('dragover', onOver); window.removeEventListener('dragleave', onLeave); window.removeEventListener('drop', onDrop) }
  }, [canUpload, adding, drops])

  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks])
  const toListen = useMemo(() => tracks.filter((t) => t.tags.includes(TO_LISTEN)).length, [tracks])

  const tags = useMemo(() => {
    const n = new Map<string, number>()
    for (const t of tracks) for (const x of t.tags) if (x !== TO_LISTEN) n.set(x, (n.get(x) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [tracks])

  /** The rows shown, each with its playlist item when the view is a playlist. */
  const rows = useMemo(() => {
    let base: { t: TrackView; itemId?: string }[]
    if (playlist) base = playlist.items.map((i) => ({ t: byId.get(i.trackId)!, itemId: i.id })).filter((r) => r.t)
    else if (view.kind === 'tolisten') base = tracks.filter((t) => t.tags.includes(TO_LISTEN)).map((t) => ({ t }))
    else if (view.kind === 'recent') base = tracks.filter((t) => t.lastPlayedAt).sort((a, b) => b.lastPlayedAt!.localeCompare(a.lastPlayedAt!)).slice(0, 100).map((t) => ({ t }))
    else if (view.kind === 'most') base = tracks.filter((t) => t.plays > 0).sort((a, b) => b.plays - a.plays).slice(0, 100).map((t) => ({ t }))
    else base = tracks.map((t) => ({ t }))
    const needle = fold(q.trim())
    return base.filter(({ t }) => sourceOk(t, source) && (!tag || t.tags.includes(tag))
      && (!needle || fold(`${t.title} ${t.artist} ${t.album} ${t.tags.join(' ')}`).includes(needle)))
  }, [tracks, playlist, view, byId, q, source, tag])

  const playFrom = (i: number) => player.playList(rows.map((r) => toItem(r.t)), i)

  const addTo = async (pid: string | null, ids: string[]) => {
    try {
      if (pid) await api(`playlists/${pid}/tracks`, 'POST', { trackIds: ids })
      else {
        const name = prompt('Name the new playlist')
        if (!name?.trim()) return
        await api('playlists', 'POST', { name, trackIds: ids })
      }
      await reloadPlaylists()
      setNote(`Added to ${pid ? playlists.find((p) => p.id === pid)?.name : 'the new playlist'}.`)
    } catch (e) { setNote(msg(e)) }
  }

  const title = playlist ? playlist.name : view.kind === 'tolisten' ? 'To listen' : view.kind === 'recent' ? 'Recently played' : view.kind === 'most' ? 'Most played' : 'Everything'
  const side = (active: boolean) => `flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-sm ${active ? 'bg-gray-800 text-white' : 'text-gray-700 hover:bg-gray-100'}`
  const editingTrack = editing ? byId.get(editing) : null
  const totalTime = rows.reduce((n, r) => n + (r.t.duration ?? 0), 0)

  return (
    <div className="mx-auto max-w-7xl px-4 py-5">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Dude Listens</h1>
        <a href="/reading/books" className="text-xs text-gray-500 underline hover:text-gray-800">Dude Reads</a>
        <a href="/watching" className="text-xs text-gray-500 underline hover:text-gray-800">Dude Watches</a>
        <span className="text-xs text-gray-500">{tracks.length} tracks</span>
        <span className="ml-auto flex flex-wrap gap-2">
          <button className={btn} onClick={() => player.popOut()} title="The player in a window of its own">Pop out the player ↗</button>
          <button className={btn} onClick={() => setFinding(true)}>Find a song…</button>
          <button className={primary} onClick={() => setAdding(true)}>+ Add music</button>
        </span>
      </header>

      <div className="grid gap-6 md:grid-cols-[13rem_1fr]">
        <aside className="space-y-4">
          <nav className="space-y-0.5" aria-label="Library">
            <button className={side(view.kind === 'all')} onClick={() => setView({ kind: 'all' })}>Everything <span className="text-xs opacity-60">{tracks.length}</span></button>
            <button className={side(view.kind === 'tolisten')} onClick={() => setView({ kind: 'tolisten' })}>To listen {toListen > 0 && <span className="text-xs opacity-60">{toListen}</span>}</button>
            <button className={side(view.kind === 'recent')} onClick={() => setView({ kind: 'recent' })}>Recently played</button>
            <button className={side(view.kind === 'most')} onClick={() => setView({ kind: 'most' })}>Most played</button>
          </nav>
          <div>
            <div className="mb-1 flex items-center justify-between px-2 text-[11px] font-medium uppercase tracking-wide text-gray-500">
              Playlists
              <button className="text-base leading-none text-gray-400 hover:text-gray-800" title="New playlist" onClick={async () => {
                const name = prompt('Name the new playlist')
                if (!name?.trim()) return
                try { const p = await api<PlaylistView>('playlists', 'POST', { name }); await reloadPlaylists(); setView({ kind: 'playlist', id: p.id }) } catch (e) { setNote(msg(e)) }
              }}>+</button>
            </div>
            <nav className="space-y-0.5" aria-label="Playlists">
              {playlists.length === 0 && <p className="px-2 text-xs text-gray-400">None yet.</p>}
              {playlists.map((p) => (
                <button key={p.id} className={side(view.kind === 'playlist' && view.id === p.id)} onClick={() => setView({ kind: 'playlist', id: p.id })}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { const id = e.dataTransfer.getData('text/x-listen-track'); if (id) void addTo(p.id, [id]) }}>
                  <span className="truncate">{p.name}</span> <span className="text-xs opacity-60">{p.items.length}</span>
                </button>
              ))}
            </nav>
            {playlists.length > 0 && <p className="mt-1 px-2 text-[10px] text-gray-400">Drag a track onto a playlist to add it.</p>}
          </div>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1 px-1">
              {tags.map(([x, n]) => (
                <button key={x} onClick={() => setTag(tag === x ? null : x)} aria-pressed={tag === x}
                  className={`rounded-full px-2 py-0.5 text-[11px] ${tag === x ? 'bg-amber-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-amber-100'}`}>{x} {n}</button>
              ))}
            </div>
          )}
        </aside>

        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-lg font-semibold text-gray-900">{title}</h2>
            <button className={btn} disabled={!rows.length} onClick={() => playFrom(0)}>▶ Play</button>
            <button className={btn} disabled={!rows.length} onClick={() => { player.shuffle(true); playFrom(Math.floor(Math.random() * rows.length)) }}>Shuffle</button>
            {playlist && (
              <>
                <button className="text-xs text-gray-500 underline" onClick={async () => {
                  const name = prompt('Rename the playlist', playlist.name)
                  if (!name?.trim()) return
                  await api(`playlists/${playlist.id}`, 'PATCH', { name }).catch((e) => setNote(msg(e))); await reloadPlaylists()
                }}>rename</button>
                <button className="text-xs text-red-700 underline" onClick={async () => {
                  if (!confirm(`Delete the playlist “${playlist.name}”? Its tracks stay in the library.`)) return
                  await api(`playlists/${playlist.id}`, 'DELETE').catch((e) => setNote(msg(e))); setView({ kind: 'all' }); await reloadPlaylists()
                }}>delete</button>
              </>
            )}
            <span className="text-xs text-gray-500">{rows.length} · {dur(totalTime) || '0:00'}</span>
            <input id="listen-search" className={`${field} ml-auto max-w-xs`} placeholder="Search title, artist, album  /" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur() } }} />
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span role="group" aria-label="Plays from" className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-0.5">
              {SOURCES.map(([k, label]) => (
                <button key={k} onClick={() => setSource(k)} aria-pressed={source === k}
                  className={`rounded-md px-2.5 py-1 text-xs ${source === k ? 'bg-amber-700 text-white' : 'text-gray-600 hover:text-gray-900'}`}>{label}</button>
              ))}
            </span>
            {note && <span className="text-xs text-emerald-700">{note}</span>}
          </div>
          <UploadList uploads={drops.uploads} />

          {rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-300 p-10 text-center text-sm text-gray-500">
              {q ? `Nothing matches “${q}”.` : view.kind === 'tolisten'
                ? <>Nothing waiting. <button className="underline" onClick={() => setFinding(true)}>Find a song</button> you have been meaning to hear.</>
                : tracks.length === 0
                  ? <>No music yet. {canUpload ? 'Drop files here, ' : ''}<button className="underline" onClick={() => setAdding(true)}>add a link</button>, or <button className="underline" onClick={() => setFinding(true)}>find a song by name</button>.</>
                  : playlist ? 'This playlist is empty: use ⋯ on a track, or drag one onto it.' : 'Nothing here with these filters.'}
            </div>
          ) : (
            <ol className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
              {rows.map(({ t, itemId }, i) => {
                const now = t.id === playingId
                return (
                  <li key={itemId ?? t.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/x-listen-track', t.id)}
                    onClick={() => (now ? player.toggle() : playFrom(i))}
                    className={`group flex cursor-pointer items-center gap-3 px-3 py-1.5 ${now ? 'bg-amber-50' : 'hover:bg-gray-50'}`}>
                    <span className="w-6 shrink-0 text-right text-xs tabular-nums text-gray-400">
                      {now ? (s.playing ? '♪' : '❚❚') : <><span className="group-hover:hidden">{i + 1}</span><span className="hidden text-gray-700 group-hover:inline">▶</span></>}
                    </span>
                    <Art src={artUrl(t)} title={t.title} className="w-9 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm ${now ? 'font-medium text-amber-900' : 'text-gray-900'}`}>{t.title}</span>
                      <span className="block truncate text-xs text-gray-500">{t.artist || '—'}</span>
                    </span>
                    <span className="hidden w-48 truncate text-xs text-gray-500 lg:block">{t.album}</span>
                    <span className={`hidden shrink-0 rounded px-1.5 py-0.5 text-[10px] sm:inline ${KIND_STYLE[t.kind]}`}>{KIND_LABEL[t.kind]}</span>
                    {t.tags.includes(TO_LISTEN) && view.kind !== 'tolisten' && <span className="hidden shrink-0 text-[10px] text-amber-700 md:inline" title="Not heard yet">to listen</span>}
                    <span className="w-12 shrink-0 text-right text-xs tabular-nums text-gray-500">{dur(t.duration)}</span>
                    <RowMenu t={t} playlists={playlists} onEdit={() => setEditing(t.id)} onAddTo={(pid) => addTo(pid, [t.id])}
                      inPlaylist={!!itemId} onTakeOff={async () => { await api(`playlists/${playlist!.id}/items/${itemId}`, 'DELETE').catch((e) => setNote(msg(e))); await reloadPlaylists() }} />
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      </div>

      {over && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-amber-50/80">
          <p className="rounded-xl border-2 border-dashed border-amber-600 bg-white px-8 py-6 text-lg text-amber-900">Drop to add {playlist ? `to “${playlist.name}”` : 'to your music'}</p>
        </div>
      )}

      {adding && (
        <Modal title="Add music" onClose={() => { setAdding(false); void reloadPlaylists() }} wide>
          <AddMusic canUpload={canUpload} playlistId={playlist?.id} onAdded={added} onClose={() => { setAdding(false); void reloadPlaylists() }} />
        </Modal>
      )}
      {finding && (
        <Modal title="Find a song" onClose={() => setFinding(false)} wide>
          <FindSongs onAdded={added} onClose={() => { setFinding(false); setView({ kind: 'tolisten' }) }} />
        </Modal>
      )}
      {editingTrack && (
        <Modal title="Track" onClose={() => setEditing(null)} wide>
          <TrackEditor track={editingTrack} onChanged={added} onClose={() => setEditing(null)}
            onRemoved={(id) => { setEditing(null); setTracks((ts) => ts.filter((x) => x.id !== id)); void reloadPlaylists() }} />
        </Modal>
      )}
    </div>
  )
}
