// How a post's dates read, from cliffordcoulter.com's src/writing/data.ts.
import type { Lang } from './i18n'

/** "26 November 2026" / "26. november 2026", in Oslo time. */
export function formatDate(iso: string, lang: Lang): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat(lang === 'no' ? 'nb-NO' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Oslo' }).format(d)
}

/** The date in a <time datetime>: YYYY-MM-DD in Oslo. */
export function isoDay(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(d)
}
