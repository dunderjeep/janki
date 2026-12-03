'use client'

import ErrorScreen from '@/components/ErrorScreen'
import './globals.css'

/** An error in the root layout itself, so it brings its own <html>. */
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body className="bg-white">
        <ErrorScreen {...props} />
      </body>
    </html>
  )
}
