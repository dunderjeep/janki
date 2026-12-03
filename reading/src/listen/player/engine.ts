'use client'
/**
 * The player: one per browser window, shared by everything in it (the Dude
 * Listens page, the dock in the header), so music keeps playing while you move
 * between apps.
 *
 * Windows agree through a BroadcastChannel. The window playing is the owner:
 * it says what it is playing about once a second. Every other window (another
 * tab, the pop-out) shows that, and sends its button presses to the owner
 * instead of playing itself. Starting music in a window makes it the owner,
 * and the old owner goes quiet. "Pop out" opens a small window and hands it
 * the queue and the place; closing that window hands them back.
 *
 * The queue and the place are kept in localStorage, so a reload comes back to
 * them; if it was playing, it carries on with the next tap or key (browsers
 * only let sound start from one).
 */
import { useSyncExternalStore } from 'react'
import type { Kind } from '../lookup'
import type { TrackView } from '../store'
import { createSource, framed, type Source, type SourceEvents } from './sources'

export type PlayItem = {
  id: string; title: string; artist: string; album: string; kind: Kind; ref: string
  sourceUrl: string | null; art: string | null; duration: number | null
}

export type Repeat = 'off' | 'all' | 'one'

type Snapshot = {
  queue: PlayItem[]; index: number; position: number; volume: number
  shuffle: boolean; repeat: Repeat; playing: boolean; savedAt: number
}

export type PlayerState = Snapshot & {
  duration: number
  loading: boolean
  error: string | null
  /** Sound was refused until a tap. */
  needsTap: boolean
  /** Where the music is when not here: the pop-out window, or another tab. */
  elsewhere: null | 'popout' | 'tab'
  /** A player is loaded in this window. */
  loaded: boolean
  /** The framed player (a video, Spotify's card) is out of sight. */
  hideVideo: boolean
  /** This window is the pop-out. */
  isPopout: boolean
}

export const artUrl = (t: Pick<TrackView, 'id' | 'art'>) => (t.art ? `/api/listen/tracks/${t.id}/art?v=${t.art}` : null)

export const toItem = (t: TrackView): PlayItem => ({
  id: t.id, title: t.title, artist: t.artist, album: t.album, kind: t.kind, ref: t.ref,
  sourceUrl: t.sourceUrl, art: artUrl(t), duration: t.duration,
})

/** What a source is given to play. */
function srcOf(i: PlayItem): string {
  if (i.kind === 'file') return `/api/listen/tracks/${encodeURIComponent(i.id)}/audio`
  if (i.kind === 'deezer') return `/api/listen/deezer/${encodeURIComponent(i.ref)}/preview`
  return i.ref
}

const KEY = 'dude-listens:v1'
const CHANNEL = 'dude-listens'
const POPOUT_NAME = 'dude-listens-player'

const INITIAL: PlayerState = {
  queue: [], index: 0, position: 0, volume: 0.9, shuffle: false, repeat: 'off', playing: false, savedAt: 0,
  duration: 0, loading: false, error: null, needsTap: false, elsewhere: null, loaded: false, hideVideo: false, isPopout: false,
}

// ── The store ────────────────────────────────────────────────────────────────

let state: PlayerState = INITIAL
const subs = new Set<() => void>()

function set(patch: Partial<PlayerState>) {
  state = { ...state, ...patch }
  for (const f of subs) f()
  changed()
}

export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const getState = () => state
export function useListen(): PlayerState {
  return useSyncExternalStore(subscribe, getState, () => INITIAL)
}
export const current = (s: PlayerState = state): PlayItem | null => s.queue[s.index] ?? null

// ── This window, and the others ──────────────────────────────────────────────

type Msg =
  | { t: 'hello'; from: string; popout: boolean }
  | { t: 'claim'; from: string; popout: boolean }
  | { t: 'state'; from: string; popout: boolean; state: Partial<PlayerState> }
  | { t: 'cmd'; from: string; to: string; name: string; args: unknown[] }
  | { t: 'handoff'; from: string; to: string; snapshot: Snapshot }
  | { t: 'bye'; from: string; snapshot: Snapshot }

const me = Math.random().toString(36).slice(2)
let chan: BroadcastChannel | null = null
let booted = false
let owner = false
let remote: { id: string; kind: 'popout' | 'tab'; seen: number } | null = null
let awaitingPopout = false
let handedTo: string | null = null
let popWin: Window | null = null
let source: Source | null = null
let loads = 0
let stage: HTMLElement | null = null
let pending: { autoplay: boolean; start: number } | null = null
let resumeOnTap = false
let counted = ''
/** When sound was last going: a window that is closing has its audio paused just before it says goodbye. */
let soundAt = 0
let learnt = ''

type Payload = Msg extends infer M ? M extends unknown ? Omit<M, 'from'> : never : never
const post = (m: Payload) => chan?.postMessage({ ...m, from: me })

const snapshot = (): Snapshot => ({
  queue: state.queue, index: state.index, position: state.position, volume: state.volume,
  shuffle: state.shuffle, repeat: state.repeat, playing: state.playing, savedAt: Date.now(),
})

/** What other windows show of this one. */
const shared = (): Partial<PlayerState> => ({
  queue: state.queue, index: state.index, position: state.position, duration: state.duration, volume: state.volume,
  shuffle: state.shuffle, repeat: state.repeat, playing: state.playing, loading: state.loading, error: state.error, needsTap: state.needsTap,
})

let saveTimer: ReturnType<typeof setTimeout> | null = null
let stateTimer: ReturnType<typeof setTimeout> | null = null
function changed() {
  if (!booted || remote) return
  if (!saveTimer) saveTimer = setTimeout(() => {
    saveTimer = null
    try { localStorage.setItem(KEY, JSON.stringify(snapshot())) } catch { /* full or private */ }
  }, 800)
  if (owner && !stateTimer) stateTimer = setTimeout(() => { stateTimer = null; if (owner) post({ t: 'state', popout: state.isPopout, state: shared() }) }, 150)
}

function readSaved(): Snapshot | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Snapshot | null
    return s && Array.isArray(s.queue) ? s : null
  } catch { return null }
}

function claim() {
  if (owner) return
  owner = true
  remote = null
  post({ t: 'claim', popout: state.isPopout })
  set({ elsewhere: null })
}

function onMessage(e: MessageEvent<Msg>) {
  const m = e.data
  if (!m || typeof m !== 'object' || m.from === me) return
  switch (m.t) {
    case 'claim':
      // Another window is playing now: this one goes quiet and follows it.
      source?.pause()
      owner = false
      remote = { id: m.from, kind: m.popout ? 'popout' : 'tab', seen: Date.now() }
      set({ elsewhere: remote.kind, needsTap: false })
      resumeOnTap = false
      break
    case 'state':
      if (!remote && !owner && (m.state.playing || m.popout)) remote = { id: m.from, kind: m.popout ? 'popout' : 'tab', seen: Date.now() }
      if (remote?.id === m.from) {
        remote.seen = Date.now()
        set({ ...m.state, elsewhere: remote.kind })
      }
      break
    case 'cmd':
      if (m.to === me) run(m.name, m.args)
      break
    case 'hello':
      if (m.popout && (owner || (awaitingPopout && !remote))) handoff(m.from, 'popout')
      else if (owner) post({ t: 'state', popout: state.isPopout, state: shared() })
      break
    case 'handoff':
      if (m.to === me) adopt(m.snapshot)
      break
    case 'bye':
      if (remote?.id === m.from) {
        const resume = handedTo === m.from && m.snapshot.playing
        remote = null
        handedTo = null
        restore(m.snapshot, resume)
      }
      break
  }
}

/** Gives the music to window `to`: it plays on from here, this one follows it. */
function handoff(to: string, kind: 'popout' | 'tab') {
  const snap = snapshot()
  unload()
  owner = false
  awaitingPopout = false
  handedTo = to
  remote = { id: to, kind, seen: Date.now() }
  post({ t: 'handoff', to, snapshot: snap })
  set({ elsewhere: kind, needsTap: false })
}

/** Takes the music over from a handoff. */
function adopt(snap: Snapshot) {
  remote = null
  owner = false
  set({ ...snap, elsewhere: null, error: null })
  if (snap.queue.length) {
    claim()
    load(snap.playing, snap.position)
  }
}

/** Plays on (or not) from a snapshot after the owner went away. */
function restore(snap: Snapshot | null, resume: boolean) {
  owner = false
  set({ ...(snap ?? {}), playing: false, elsewhere: null, loading: false })
  if (resume && state.queue.length) load(true, state.position)
}

// ── Playing ──────────────────────────────────────────────────────────────────

function unload() {
  loads++
  source?.destroy()
  source = null
  pending = null
  set({ loaded: false, playing: false, loading: false })
}

function report(path: string, body?: unknown) {
  // A search hit heard before it is kept has nowhere to be counted.
  if (path.startsWith('tracks/tmp%3A')) return
  fetch(`/api/listen/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).catch(() => undefined)
}

function load(autoplay: boolean, start = 0) {
  unload()
  const item = current()
  if (!item) { set({ position: 0, duration: 0 }); return }
  set({ loading: autoplay, error: null, needsTap: false, position: start, duration: item.duration ?? 0 })
  if (framed(item.kind) && !stage) { pending = { autoplay, start }; return }
  if (autoplay) claim()
  const token = loads
  const live = () => token === loads
  const ev: SourceEvents = {
    time: (position, duration) => {
      if (!live()) return
      set({ position, duration: duration || state.duration })
      if (duration > 0 && Number.isFinite(duration) && item.duration == null && learnt !== item.id && item.kind !== 'deezer' && duration < 172800) {
        learnt = item.id
        report(`tracks/${encodeURIComponent(item.id)}/duration`, { duration })
      }
    },
    playing: (playing) => {
      if (!live()) return
      if (playing || state.playing) soundAt = Date.now()
      set({ playing, loading: false, needsTap: false })
      if (playing) {
        claim()
        if (counted !== `${token}`) { counted = `${token}`; report(`tracks/${encodeURIComponent(item.id)}/played`) }
      }
    },
    ended: () => { if (live()) onEnded() },
    error: (message) => {
      if (!live()) return
      set({ error: message, loading: false, playing: false })
      // In the middle of a run of songs, a broken one is skipped.
      if (autoplay && state.index < state.queue.length - 1) setTimeout(() => { if (live()) run('next', []) }, 3000)
    },
    blocked: () => { if (live()) set({ needsTap: true, loading: false, playing: false }) },
  }
  try {
    source = createSource(item.kind, srcOf(item), stage, { autoplay, start, volume: state.volume }, ev)
    set({ loaded: true, playing: item.kind === 'embed' ? false : state.playing })
  } catch (e) {
    set({ error: e instanceof Error ? e.message : 'It would not play', loading: false })
  }
  mediaSession(item)
}

function onEnded() {
  if (state.repeat === 'one') { source?.seek(0); source?.play(); return }
  if (state.index < state.queue.length - 1) { set({ index: state.index + 1 }); load(true); return }
  if (state.repeat === 'all' && state.queue.length) { set({ index: 0 }); load(true); return }
  set({ playing: false, position: 0 })
}

function shuffled<T>(xs: T[]): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

/** The commands, run where the music is. */
function run(name: string, args: unknown[]) {
  const s = state
  switch (name) {
    case 'playList': {
      const [items, at] = args as [PlayItem[], number]
      let queue = items
      let index = Math.max(0, Math.min(at ?? 0, items.length - 1))
      if (s.shuffle) { queue = [items[index], ...shuffled(items.filter((_, i) => i !== index))]; index = 0 }
      set({ queue, index })
      load(true)
      break
    }
    case 'playNow': {
      const [item] = args as [PlayItem]
      if (!s.queue.length) { set({ queue: [item], index: 0 }); load(true); break }
      const queue = [...s.queue]
      queue.splice(s.index + 1, 0, item)
      set({ queue, index: s.index + 1 })
      load(true)
      break
    }
    case 'playNext': case 'enqueue': {
      const [items] = args as [PlayItem[]]
      if (!s.queue.length) { set({ queue: items, index: 0 }); load(name === 'playNext'); break }
      const queue = [...s.queue]
      if (name === 'playNext') queue.splice(s.index + 1, 0, ...items)
      else queue.push(...items)
      set({ queue })
      break
    }
    case 'toggle': run(s.playing ? 'pause' : 'play', []); break
    case 'play':
      if (source && state.loaded) { claim(); source.play() }
      else load(true, s.position)
      break
    case 'pause': source?.pause(); break
    case 'next':
      if (s.index < s.queue.length - 1) { set({ index: s.index + 1 }); load(true) }
      else if (s.repeat === 'all' && s.queue.length) { set({ index: 0 }); load(true) }
      break
    case 'prev':
      if (s.position > 3 || s.index === 0) { source?.seek(0); set({ position: 0 }) }
      else { set({ index: s.index - 1 }); load(true) }
      break
    case 'seek': { const [t] = args as [number]; source?.seek(t); set({ position: t }); break }
    case 'jump': { const [i] = args as [number]; if (s.queue[i]) { set({ index: i }); load(true) } break }
    case 'remove': {
      const [i] = args as [number]
      if (!s.queue[i]) break
      const queue = s.queue.filter((_, k) => k !== i)
      if (i < s.index) set({ queue, index: s.index - 1 })
      else if (i > s.index) set({ queue })
      else { const was = s.playing; set({ queue, index: Math.min(s.index, Math.max(0, queue.length - 1)) }); if (queue.length) load(was); else unload() }
      break
    }
    case 'move': {
      const [from, to] = args as [number, number]
      if (!s.queue[from] || to < 0 || to >= s.queue.length || from === to) break
      const queue = [...s.queue]
      const [x] = queue.splice(from, 1)
      queue.splice(to, 0, x)
      const index = s.index === from ? to : from < s.index && to >= s.index ? s.index - 1 : from > s.index && to <= s.index ? s.index + 1 : s.index
      set({ queue, index })
      break
    }
    case 'clear': unload(); set({ queue: [], index: 0, position: 0, duration: 0, error: null }); break
    case 'volume': { const [v] = args as [number]; source?.setVolume(v); set({ volume: v }); break }
    case 'shuffle': {
      const [on] = args as [boolean]
      if (on && s.queue.length > s.index + 2) set({ shuffle: true, queue: [...s.queue.slice(0, s.index + 1), ...shuffled(s.queue.slice(s.index + 1))] })
      else set({ shuffle: on })
      break
    }
    case 'repeat': set({ repeat: args[0] as Repeat }); break
    case 'handoffTo': handoff(String(args[0]), 'tab'); break
  }
}

function dispatch(name: string, ...args: unknown[]) {
  if (remote) post({ t: 'cmd', to: remote.id, name, args })
  else run(name, args)
}

function mediaSession(item: PlayItem) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  const ms = navigator.mediaSession
  ms.metadata = new MediaMetadata({ title: item.title, artist: item.artist, album: item.album, artwork: item.art ? [{ src: item.art, sizes: '600x600' }] : [] })
  const h: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => run('play', [])], ['pause', () => run('pause', [])],
    ['nexttrack', () => run('next', [])], ['previoustrack', () => run('prev', [])],
    ['seekto', (d) => { if (d.seekTime != null) run('seek', [d.seekTime]) }],
  ]
  for (const [a, f] of h) { try { ms.setActionHandler(a, f) } catch { /* not supported here */ } }
}

// ── What the screens call ────────────────────────────────────────────────────

export const player = {
  /** Plays `items` from `at`, replacing the queue. */
  playList: (items: PlayItem[], at = 0) => items.length && dispatch('playList', items, at),
  /** Plays one now, the rest of the queue after it. */
  playNow: (item: PlayItem) => dispatch('playNow', item),
  playNext: (items: PlayItem[]) => items.length && dispatch('playNext', items),
  enqueue: (items: PlayItem[]) => items.length && dispatch('enqueue', items),
  toggle: () => dispatch('toggle'),
  play: () => dispatch('play'),
  pause: () => dispatch('pause'),
  next: () => dispatch('next'),
  prev: () => dispatch('prev'),
  seek: (t: number) => dispatch('seek', t),
  jump: (i: number) => dispatch('jump', i),
  remove: (i: number) => dispatch('remove', i),
  move: (from: number, to: number) => dispatch('move', from, to),
  clear: () => dispatch('clear'),
  volume: (v: number) => dispatch('volume', Math.max(0, Math.min(1, v))),
  shuffle: (on: boolean) => dispatch('shuffle', on),
  repeat: (r: Repeat) => dispatch('repeat', r),
  /** After the browser refused sound: the tap that lets it. */
  tap: () => { if (remote) dispatch('play'); else if (source) { claim(); source.play() } else load(true, state.position) },
  hideVideo: (hide: boolean) => set({ hideVideo: hide }),
  /** Brings the music from wherever it is into this window. */
  playHere: () => { if (remote) post({ t: 'cmd', to: remote.id, name: 'handoffTo', args: [me] }) },
  popOut() {
    if (state.isPopout) return
    if (popWin && !popWin.closed) { popWin.focus(); return }
    // A pop-out opened from another tab: find it without reloading it.
    if (remote?.kind === 'popout') { const w = window.open('', POPOUT_NAME); if (w && w.location.href !== 'about:blank') { w.focus(); return } w?.close() }
    awaitingPopout = !remote || remote.kind !== 'popout'
    popWin = window.open('/listening/player', POPOUT_NAME, 'popup,width=440,height=720')
    if (!popWin) { awaitingPopout = false; set({ error: 'The browser stopped the pop-out window: allow pop-ups for janki' }) }
  },
}

/** Where framed players (YouTube, Spotify, SoundCloud, a site's own) are put. One per window. */
export function attachStage(el: HTMLElement | null) {
  stage = el
  if (el && pending) { const p = pending; pending = null; load(p.autoplay, p.start) }
}

/** Starts this window's player; once, from the dock or the pop-out. */
export function boot(opts: { popout?: boolean } = {}) {
  if (booted || typeof window === 'undefined') return
  booted = true
  const saved = readSaved()
  state = { ...state, ...(saved ?? {}), playing: false, isPopout: !!opts.popout }
  for (const f of subs) f()
  if ('BroadcastChannel' in window) {
    chan = new BroadcastChannel(CHANNEL)
    chan.onmessage = onMessage
    post({ t: 'hello', popout: !!opts.popout })
  }
  // The owner says so once a second; one that stops (a crashed tab) is let go.
  setInterval(() => {
    if (owner) post({ t: 'state', popout: state.isPopout, state: shared() })
    else if (remote && Date.now() - remote.seen > 6000) { remote = null; restore(readSaved(), false) }
  }, 1000)
  window.addEventListener('pagehide', () => {
    if (owner || state.isPopout) post({ t: 'bye', snapshot: { ...snapshot(), playing: state.playing || Date.now() - soundAt < 1500 } })
    if (!remote) try { localStorage.setItem(KEY, JSON.stringify(snapshot())) } catch { /* full or private */ }
  })
  // Playing when the page went away (a reload, a link that left the app): on with the next tap.
  if (!opts.popout && saved?.playing && Date.now() - saved.savedAt < 30 * 60_000 && saved.queue.length) {
    resumeOnTap = true
    set({ needsTap: true })
    const go = () => {
      window.removeEventListener('pointerdown', go, true)
      window.removeEventListener('keydown', go, true)
      if (resumeOnTap && !remote && !source) { resumeOnTap = false; load(true, state.position) }
    }
    window.addEventListener('pointerdown', go, true)
    window.addEventListener('keydown', go, true)
  }
  // The pop-out with no one to hand it anything: what was saved, paused.
  if (opts.popout) setTimeout(() => { if (!owner && !remote && !state.loaded) set({ ...(readSaved() ?? {}), playing: false }) }, 900)
}
