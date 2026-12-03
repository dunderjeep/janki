/**
 * A contact's links (LINKS in contacts.org: URLs split by spaces). What each
 * one is (LinkedIn, Instagram, …) is read from its address, so nothing but the
 * URL is stored. Shared by the server and the page.
 */

export type LinkKind =
  | 'linkedin' | 'facebook' | 'instagram' | 'tiktok' | 'bluesky' | 'x' | 'threads' | 'mastodon' | 'youtube'
  | 'github' | 'snapchat' | 'pinterest' | 'reddit' | 'twitch' | 'whatsapp' | 'telegram' | 'signal' | 'discord'
  | 'spotify' | 'soundcloud' | 'strava' | 'goodreads' | 'website'

export type ContactLink = { url: string; kind: LinkKind; name: string; handle: string | null }

const KINDS: [LinkKind, string, RegExp][] = [
  ['linkedin', 'LinkedIn', /(^|\.)linkedin\.com$/],
  ['facebook', 'Facebook', /(^|\.)(facebook\.com|fb\.com|fb\.me)$/],
  ['instagram', 'Instagram', /(^|\.)(instagram\.com|instagr\.am)$/],
  ['tiktok', 'TikTok', /(^|\.)tiktok\.com$/],
  ['bluesky', 'Bluesky', /(^|\.)(bsky\.app|bsky\.social)$/],
  ['x', 'X', /(^|\.)(x\.com|twitter\.com)$/],
  ['threads', 'Threads', /(^|\.)threads\.(net|com)$/],
  ['youtube', 'YouTube', /(^|\.)(youtube\.com|youtu\.be)$/],
  ['github', 'GitHub', /(^|\.)github\.com$/],
  ['snapchat', 'Snapchat', /(^|\.)snapchat\.com$/],
  ['pinterest', 'Pinterest', /(^|\.)pinterest\.[a-z.]+$/],
  ['reddit', 'Reddit', /(^|\.)reddit\.com$/],
  ['twitch', 'Twitch', /(^|\.)twitch\.tv$/],
  ['whatsapp', 'WhatsApp', /(^|\.)(wa\.me|whatsapp\.com)$/],
  ['telegram', 'Telegram', /(^|\.)(t\.me|telegram\.me)$/],
  ['signal', 'Signal', /(^|\.)signal\.(me|org)$/],
  ['discord', 'Discord', /(^|\.)(discord\.com|discord\.gg)$/],
  ['spotify', 'Spotify', /(^|\.)spotify\.com$/],
  ['soundcloud', 'SoundCloud', /(^|\.)soundcloud\.com$/],
  ['strava', 'Strava', /(^|\.)strava\.com$/],
  ['goodreads', 'Goodreads', /(^|\.)goodreads\.com$/],
]

/** The kinds offered when adding one, with an example address for each. */
export const LINK_EXAMPLES: [string, string][] = [
  ['LinkedIn', 'linkedin.com/in/name'], ['Facebook', 'facebook.com/name'], ['Instagram', 'instagram.com/name'],
  ['TikTok', 'tiktok.com/@name'], ['Bluesky', 'bsky.app/profile/name.bsky.social'], ['X', 'x.com/name'],
  ['Mastodon', 'mastodon.social/@name'], ['YouTube', 'youtube.com/@name'], ['GitHub', 'github.com/name'],
  ['WhatsApp', 'wa.me/4790000000'], ['Website', 'example.com'],
]

/** A link as typed, made a full https address; null if it is not one. */
export function normalizeLink(raw: string): string | null {
  const t = raw.trim()
  if (!t || /\s/.test(t)) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (!u.hostname.includes('.')) return null
    return u.toString().replace(/\/$/, '')
  } catch {
    return null
  }
}

/** What a link is, and the handle in it where there is one ("@name"). */
export function describeLink(url: string): ContactLink {
  let host = ''
  let path: string[] = []
  try {
    const u = new URL(url)
    host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '')
    path = u.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch { /* shown as a website */ }
  const hit = KINDS.find(([, , re]) => re.test(host))
  // Mastodon lives on many servers: any address shaped server/@name.
  const kind: LinkKind = hit?.[0] ?? (path.length === 1 && /^@\w+$/.test(path[0]) ? 'mastodon' : 'website')
  const name = hit?.[1] ?? (kind === 'mastodon' ? 'Mastodon' : host || 'Website')
  const skip = new Set(['in', 'company', 'profile', 'user', 'u', 'c', 'channel', 'add', 'people', 'pub'])
  const first = path.find((p) => !skip.has(p.toLowerCase())) ?? null
  const handle = kind === 'website' || kind === 'whatsapp' || !first ? null
    : kind === 'mastodon' ? `${first}@${host}`
      : first.startsWith('@') ? first : `@${first}`
  return { url, kind, name, handle }
}

export const linksOf = (v: string | null): ContactLink[] =>
  (v ?? '').split(/\s+/).filter(Boolean).map(describeLink)
