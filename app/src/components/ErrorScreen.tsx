'use client'

import { useEffect } from 'react'

const RELOADED_KEY = 'janki.reloadedForNewBuild'

/**
 * A page left open across a rebuild asks for code files the server no longer
 * has. Reloading once picks up the new build; the flag stops a reload loop.
 */
function isStaleBuild(error: Error): boolean {
  return /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Failed to fetch RSC payload/i.test(`${error.name} ${error.message}`)
}

/** What the person sees instead of Next's bare "Application error": the message itself, and a way out. */
export default function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const stale = isStaleBuild(error)

  useEffect(() => {
    console.error(error)
    if (!stale) return
    try {
      if (sessionStorage.getItem(RELOADED_KEY)) return
      sessionStorage.setItem(RELOADED_KEY, '1')
    } catch {}
    window.location.reload()
  }, [error, stale])

  useEffect(() => {
    // A page that got this far on a fresh load may reload for the next new build.
    const t = setTimeout(() => { try { sessionStorage.removeItem(RELOADED_KEY) } catch {} }, 10_000)
    return () => clearTimeout(t)
  }, [])

  return (
    <div className="mx-auto max-w-xl px-6 py-16">
      <h1 className="text-lg font-semibold text-gray-900">{stale ? 'janki was updated' : 'Something broke on this page'}</h1>
      <p className="mt-2 text-sm text-gray-600">
        {stale ? 'This tab was opened before the update. Reload to get the new version.' : 'The page hit an error in the browser.'}
      </p>
      {!stale && (
        <pre className="mt-4 whitespace-pre-wrap break-words rounded-lg bg-gray-100 p-3 text-xs text-gray-800">
          {error.name}: {error.message}{error.digest ? `\n(digest ${error.digest})` : ''}
        </pre>
      )}
      <div className="mt-4 flex gap-3 text-sm">
        <button onClick={() => window.location.reload()} className="rounded-lg bg-gray-900 px-3 py-1.5 font-medium text-white hover:bg-gray-700">Reload</button>
        {!stale && <button onClick={reset} className="text-gray-600 hover:underline">Try again without reloading</button>}
      </div>
    </div>
  )
}
