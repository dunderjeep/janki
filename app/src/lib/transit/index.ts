/**
 * Transit times, from Entur: Norway's national journey planner (built on
 * OpenTripPlanner, open data, no key). From your home to a place, arriving by
 * a time: when to leave, how long it takes, and which lines.
 *
 * Entur asks every client to name itself (ET-Client-Name); this one gives a
 * generic name, nothing about you. What it sends is the two places and the time.
 */
import { sql } from 'drizzle-orm'
import { db } from '@/db'
import { AppError } from '@janki/app-kit/api'

const CLIENT = process.env.ENTUR_CLIENT_NAME ?? 'personal-calendar'
const GEOCODER = 'https://api.entur.io/geocoder/v1/autocomplete'
const PLANNER = 'https://api.entur.io/journey-planner/v3/graphql'
/** Be there this many minutes before it starts. */
export const MARGIN = 5

export type Place = { label: string; lat: number; lon: number }
export type Leg = { mode: string; line: string | null }
export type Trip = {
  /** When to leave home (ISO, with offset). */
  leave: string
  arrive: string
  minutes: number
  legs: Leg[]
  /** "Bus 31 → T-bane 5", or "Walk". */
  summary: string
}

async function entur(url: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(url, { ...init, headers: { 'ET-Client-Name': CLIENT, ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new AppError(`Entur did not answer (${res.status})`, 502)
  return res.json()
}

const places = new Map<string, { at: number; place: Place | null }>()

/** Where a place is, by Entur's geocoder (Norway). Null when it can't find it. Kept a day. */
export async function geocode(text: string): Promise<Place | null> {
  const q = text.trim()
  if (!q) return null
  const hit = places.get(q)
  if (hit && Date.now() - hit.at < 86_400_000) return hit.place
  const json = await entur(`${GEOCODER}?${new URLSearchParams({ text: q, size: '1', lang: 'no' })}`) as {
    features?: { geometry: { coordinates: [number, number] }; properties: { label?: string; name?: string } }[]
  }
  const f = json.features?.[0]
  const place = f ? { label: f.properties.label ?? f.properties.name ?? q, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] } : null
  places.set(q, { at: Date.now(), place })
  return place
}

const MODE: Record<string, string> = { bus: 'Bus', coach: 'Coach', tram: 'Tram', metro: 'T-bane', rail: 'Train', water: 'Ferry', air: 'Flight', foot: 'Walk' }

function summaryOf(legs: Leg[]): string {
  const rides = legs.filter((l) => l.mode !== 'foot')
  if (rides.length === 0) return 'Walk'
  return rides.map((l) => `${MODE[l.mode] ?? l.mode}${l.line ? ` ${l.line}` : ''}`).join(' → ')
}

/**
 * The trip that leaves latest and still arrives MARGIN minutes before `by`
 * (an ISO time with offset). Null when there is none.
 */
export async function tripTo(from: Place, to: Place, by: Date): Promise<Trip | null> {
  const arriveBy = new Date(by.getTime() - MARGIN * 60_000).toISOString()
  const query = `query($from: Location!, $to: Location!, $at: DateTime!) {
    trip(from: $from, to: $to, dateTime: $at, arriveBy: true, numTripPatterns: 5) {
      tripPatterns { expectedStartTime expectedEndTime duration legs { mode line { publicCode } } }
    }
  }`
  const loc = (p: Place) => ({ coordinates: { latitude: p.lat, longitude: p.lon } })
  const json = await entur(PLANNER, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { from: loc(from), to: loc(to), at: arriveBy } }),
  }) as { data?: { trip?: { tripPatterns: { expectedStartTime: string; expectedEndTime: string; duration: number; legs: { mode: string; line: { publicCode: string | null } | null }[] }[] } } }
  const patterns = json.data?.trip?.tripPatterns ?? []
  const best = patterns
    .filter((p) => Date.parse(p.expectedEndTime) <= Date.parse(arriveBy) + 60_000)
    .sort((a, b) => Date.parse(b.expectedStartTime) - Date.parse(a.expectedStartTime))[0]
  if (!best) return null
  const legs = best.legs.map((l) => ({ mode: l.mode, line: l.line?.publicCode ?? null }))
  return {
    leave: best.expectedStartTime,
    arrive: best.expectedEndTime,
    minutes: Math.round((Date.parse(best.expectedEndTime) - Date.parse(best.expectedStartTime)) / 60_000),
    legs,
    summary: summaryOf(legs),
  }
}

/** The instant a wall-clock date and time is in a time zone ("2026-12-02", "10:00", "Europe/Oslo"). */
export function zonedInstant(date: string, time: string, tz: string): Date {
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  const wall = Date.UTC(y, mo - 1, d, h, mi)
  const offset = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(at)).map((x) => [x.type, x.value]))
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at
  }
  let at = wall - offset(wall)
  at = wall - offset(at)
  return new Date(at)
}

// ── Home ─────────────────────────────────────────────────────────────────────

export type Home = { address: string; label: string; lat: number; lon: number }

export async function homeOf(did: string): Promise<Home | null> {
  const { rows } = await db.execute<Home>(sql`select address, label, lat, lon from transit.home where owner_did = ${did}`)
  return rows[0] ?? null
}

export async function setHome(did: string, address: unknown): Promise<Home | null> {
  const text = String(address ?? '').trim().slice(0, 300)
  if (!text) {
    await db.execute(sql`delete from transit.home where owner_did = ${did}`)
    return null
  }
  const place = await geocode(text)
  if (!place) throw new AppError(`Entur can't find "${text}". Try the street and number, then the town.`, 400)
  await db.execute(sql`
    insert into transit.home (owner_did, address, label, lat, lon) values (${did}, ${text}, ${place.label}, ${place.lat}, ${place.lon})
    on conflict (owner_did) do update set address = excluded.address, label = excluded.label, lat = excluded.lat, lon = excluded.lon, updated_at = now()`)
  return { address: text, ...place }
}

const trips = new Map<string, { at: number; trip: Trip | null }>()

/** From home to a place, to be there by a wall-clock time. Kept 15 minutes, so a tick or a reopened card asks Entur once. */
export async function tripFromHome(did: string, place: string, date: string, time: string, tz: string): Promise<{ home: Home | null; to: Place | null; trip: Trip | null }> {
  const home = await homeOf(did)
  if (!home) return { home: null, to: null, trip: null }
  const to = await geocode(place)
  if (!to) return { home, to: null, trip: null }
  const key = `${did}|${home.lat},${home.lon}|${to.lat},${to.lon}|${date} ${time}|${tz}`
  const hit = trips.get(key)
  if (hit && Date.now() - hit.at < 15 * 60_000) return { home, to, trip: hit.trip }
  const trip = await tripTo(home, to, zonedInstant(date, time, tz))
  trips.set(key, { at: Date.now(), trip })
  return { home, to, trip }
}
