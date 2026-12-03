'use client'
/**
 * The ways a track plays, behind one shape the engine drives:
 *
 *   file, url   the one <audio> element (kept and reused, so a phone that let
 *               it play once lets the next track play from the lock screen)
 *   youtube     the YouTube IFrame API
 *   spotify     Spotify's Embed iFrame API (no volume: Spotify does not allow it)
 *   soundcloud  the SoundCloud Widget API
 *   embed       any other site's player in a frame: no control from outside
 */
import type { Kind } from '../lookup'

export type SourceEvents = {
  time: (position: number, duration: number) => void
  playing: (playing: boolean) => void
  ended: () => void
  error: (message: string) => void
  /** The browser would not start sound without a tap. */
  blocked: () => void
}

export type Source = {
  play(): void
  pause(): void
  seek(seconds: number): void
  setVolume(v: number): void
  destroy(): void
}

export type LoadOpts = { autoplay: boolean; start: number; volume: number }

export const framed = (k: Kind) => k === 'youtube' || k === 'spotify' || k === 'soundcloud' || k === 'embed'

/* eslint-disable @typescript-eslint/no-explicit-any */
type W = Window & { YT?: any; onYouTubeIframeAPIReady?: () => void; onSpotifyIframeApiReady?: (api: any) => void; SC?: any }
const w = () => window as W

const scripts = new Map<string, Promise<void>>()
function script(src: string): Promise<void> {
  let p = scripts.get(src)
  if (!p) {
    p = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = src
      s.async = true
      s.onload = () => resolve()
      s.onerror = () => { scripts.delete(src); reject(new Error(`Could not load ${new URL(src).hostname}'s player`)) }
      document.head.appendChild(s)
    })
    scripts.set(src, p)
  }
  return p
}

// ── <audio> ──────────────────────────────────────────────────────────────────

let audioEl: HTMLAudioElement | null = null
const audio = () => {
  if (!audioEl) { audioEl = new Audio(); audioEl.preload = 'auto' }
  return audioEl
}

const MEDIA_ERRORS: Record<number, string> = {
  1: 'Loading was stopped',
  2: 'The network failed while loading it',
  3: 'The file is damaged, or in a form this browser cannot play',
  4: 'This browser cannot play it (the address may be wrong, or the format unsupported)',
}

function audioSource(src: string, o: LoadOpts, ev: SourceEvents): Source {
  const a = audio()
  const off = new AbortController()
  const on = (name: string, f: () => void) => a.addEventListener(name, f, { signal: off.signal })
  const tryPlay = () => a.play().catch((e: Error) => { if (e.name === 'NotAllowedError') ev.blocked(); else if (e.name !== 'AbortError') ev.error(e.message) })
  on('timeupdate', () => ev.time(a.currentTime, Number.isFinite(a.duration) ? a.duration : 0))
  on('durationchange', () => ev.time(a.currentTime, Number.isFinite(a.duration) ? a.duration : 0))
  on('playing', () => ev.playing(true))
  on('pause', () => ev.playing(false))
  on('ended', () => ev.ended())
  on('error', () => ev.error(MEDIA_ERRORS[a.error?.code ?? 0] ?? 'It would not play'))
  if (o.start > 0) on('loadedmetadata', () => { if (a.currentTime < 1) a.currentTime = o.start })
  a.volume = o.volume
  a.src = src
  if (o.autoplay) tryPlay()
  return {
    play: tryPlay,
    pause: () => a.pause(),
    seek: (s) => { a.currentTime = s },
    setVolume: (v) => { a.volume = v },
    destroy: () => { off.abort(); a.pause(); a.removeAttribute('src'); a.load() },
  }
}

// ── YouTube ──────────────────────────────────────────────────────────────────

let yt: Promise<any> | null = null
function youtubeApi(): Promise<any> {
  if (!yt) {
    yt = new Promise((resolve, reject) => {
      if (w().YT?.Player) return resolve(w().YT)
      const before = w().onYouTubeIframeAPIReady
      w().onYouTubeIframeAPIReady = () => { before?.(); resolve(w().YT) }
      script('https://www.youtube.com/iframe_api').catch((e) => { yt = null; reject(e) })
    })
  }
  return yt
}

const YT_ERRORS: Record<number, string> = {
  2: 'YouTube says that video id is wrong',
  5: 'YouTube could not play it in this browser',
  100: 'That video is gone, or private',
  101: 'Its owner does not let it play outside YouTube',
  150: 'Its owner does not let it play outside YouTube',
}

function youtubeSource(stage: HTMLElement, ref: string, o: LoadOpts, ev: SourceEvents): Source {
  const box = document.createElement('div')
  box.style.cssText = 'width:100%;height:100%'
  const target = document.createElement('div')
  box.appendChild(target)
  stage.appendChild(box)
  let player: any = null
  let gone = false
  let timer: ReturnType<typeof setInterval> | null = null
  const list = ref.startsWith('list:') ? ref.slice(5) : null
  youtubeApi().then((YT) => {
    if (gone) return
    player = new YT.Player(target, {
      width: '100%', height: '100%',
      ...(list ? {} : { videoId: ref }),
      playerVars: { autoplay: o.autoplay ? 1 : 0, playsinline: 1, rel: 0, start: Math.floor(o.start) || undefined, ...(list ? { listType: 'playlist', list } : {}) },
      events: {
        onReady: () => { player.setVolume(Math.round(o.volume * 100)); if (o.autoplay) player.playVideo() },
        onStateChange: (e: { data: number }) => {
          if (e.data === 1) ev.playing(true)
          else if (e.data === 2) ev.playing(false)
          else if (e.data === 0) ev.ended()
        },
        onError: (e: { data: number }) => ev.error(YT_ERRORS[e.data] ?? 'YouTube would not play it'),
      },
    })
    timer = setInterval(() => {
      if (player?.getCurrentTime) ev.time(player.getCurrentTime() ?? 0, player.getDuration?.() ?? 0)
    }, 500)
  }).catch((e) => ev.error(e.message))
  return {
    play: () => player?.playVideo?.(),
    pause: () => player?.pauseVideo?.(),
    seek: (s) => player?.seekTo?.(s, true),
    setVolume: (v) => player?.setVolume?.(Math.round(v * 100)),
    destroy: () => { gone = true; if (timer) clearInterval(timer); try { player?.destroy?.() } catch { /* already gone */ } box.remove() },
  }
}

// ── Spotify ──────────────────────────────────────────────────────────────────

let sp: Promise<any> | null = null
function spotifyApi(): Promise<any> {
  if (!sp) {
    sp = new Promise((resolve, reject) => {
      w().onSpotifyIframeApiReady = (api) => resolve(api)
      script('https://open.spotify.com/embed/iframe-api/v1').catch((e) => { sp = null; reject(e) })
    })
  }
  return sp
}

function spotifySource(stage: HTMLElement, uri: string, o: LoadOpts, ev: SourceEvents): Source {
  const box = document.createElement('div')
  box.style.cssText = 'width:100%;height:100%'
  const target = document.createElement('div')
  box.appendChild(target)
  stage.appendChild(box)
  let ctrl: any = null
  let gone = false
  let was = { playing: false, position: 0, duration: 0 }
  spotifyApi().then((api) => {
    if (gone) return
    api.createController(target, { uri, width: '100%', height: '100%' }, (c: any) => {
      if (gone) { c.destroy?.(); return }
      ctrl = c
      c.addListener('ready', () => {
        if (o.start > 0) c.seek(o.start)
        if (o.autoplay) c.play()
      })
      c.addListener('playback_update', (e: { data: { isPaused: boolean; isBuffering?: boolean; position: number; duration: number } }) => {
        const { isPaused, position, duration } = e.data
        ev.time(position / 1000, duration / 1000)
        // Spotify has no "ended": it stops at the end, or jumps back to 0.
        const atEnd = duration > 0 && (position >= duration - 800 || (position === 0 && was.position >= was.duration - 2500))
        if (was.playing && isPaused && atEnd) { was = { playing: false, position, duration }; ev.ended(); return }
        ev.playing(!isPaused)
        was = { playing: !isPaused, position, duration }
      })
    })
  }).catch((e) => ev.error(e.message))
  return {
    play: () => ctrl?.resume?.() ?? ctrl?.play?.(),
    pause: () => ctrl?.pause?.(),
    seek: (s) => ctrl?.seek?.(s),
    setVolume: () => undefined,
    destroy: () => { gone = true; try { ctrl?.destroy?.() } catch { /* already gone */ } box.remove() },
  }
}

// ── SoundCloud ───────────────────────────────────────────────────────────────

function soundcloudSource(stage: HTMLElement, url: string, o: LoadOpts, ev: SourceEvents): Source {
  const frame = document.createElement('iframe')
  frame.allow = 'autoplay; encrypted-media'
  frame.style.cssText = 'width:100%;height:100%;border:0'
  frame.src = `https://w.soundcloud.com/player/?${new URLSearchParams({ url, auto_play: String(o.autoplay), visual: 'true', show_comments: 'false', hide_related: 'true' })}`
  stage.appendChild(frame)
  let widget: any = null
  let gone = false
  let duration = 0
  script('https://w.soundcloud.com/player/api.js').then(() => {
    if (gone) return
    const SC = w().SC
    widget = SC.Widget(frame)
    const E = SC.Widget.Events
    widget.bind(E.READY, () => {
      widget.setVolume(Math.round(o.volume * 100))
      widget.getDuration((ms: number) => { duration = ms / 1000 })
      if (o.start > 0) widget.seekTo(o.start * 1000)
      if (o.autoplay) widget.play()
    })
    widget.bind(E.PLAY, () => ev.playing(true))
    widget.bind(E.PAUSE, () => ev.playing(false))
    widget.bind(E.FINISH, () => ev.ended())
    widget.bind(E.ERROR, () => ev.error('SoundCloud would not play it'))
    widget.bind(E.PLAY_PROGRESS, (e: { currentPosition: number }) => ev.time(e.currentPosition / 1000, duration))
  }).catch((e) => ev.error(e.message))
  return {
    play: () => widget?.play(),
    pause: () => widget?.pause(),
    seek: (s) => widget?.seekTo(s * 1000),
    setVolume: (v) => widget?.setVolume(Math.round(v * 100)),
    destroy: () => { gone = true; frame.remove() },
  }
}

// ── Any other player ─────────────────────────────────────────────────────────

function embedSource(stage: HTMLElement, src: string): Source {
  const frame = document.createElement('iframe')
  frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture'
  frame.style.cssText = 'width:100%;height:100%;border:0'
  frame.referrerPolicy = 'no-referrer-when-downgrade'
  frame.src = src
  stage.appendChild(frame)
  const none = () => undefined
  return { play: none, pause: none, seek: none, setVolume: none, destroy: () => frame.remove() }
}

export function createSource(kind: Kind, src: string, stage: HTMLElement | null, o: LoadOpts, ev: SourceEvents): Source {
  if (kind === 'file' || kind === 'url' || kind === 'deezer') return audioSource(src, o, ev)
  if (!stage) throw new Error('No stage for a framed player')
  if (kind === 'youtube') return youtubeSource(stage, src, o, ev)
  if (kind === 'spotify') return spotifySource(stage, src, o, ev)
  if (kind === 'soundcloud') return soundcloudSource(stage, src, o, ev)
  return embedSource(stage, src)
}
