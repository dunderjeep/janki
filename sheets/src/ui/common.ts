/** What the Sheets list and a workbook pane share: the API call, and the look of buttons. */

export async function api<T = { ok: true }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const res = await fetch(`/api/sheets/${path}`, {
    method,
    headers: body && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? body : body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`)
  return data as T
}

export const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
export const btn = 'rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-emerald-600 disabled:opacity-50'
export const primary = 'rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50'
export const fold = 'shrink-0 rounded px-1.5 py-0.5 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-900'
/** The files Sheets reads in. */
export const ACCEPT = '.xlsx,.xlsm,.xls,.ods,.csv,.tsv,.txt'

export function shortDate(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Reads spreadsheet files in, one workbook each. Returns the new ids; a file that fails is reported and skipped. */
export async function importFiles(files: File[], onError: (m: string) => void): Promise<string[]> {
  const ids: string[] = []
  for (const file of files) {
    const form = new FormData()
    form.set('file', file)
    try { ids.push((await api<{ id: string }>('books/import', 'POST', form)).id) } catch (e) { onError(`${file.name}: ${msg(e)}`) }
  }
  return ids
}
