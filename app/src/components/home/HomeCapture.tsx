'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CaptureBox, type CaptureWhere } from '@/components/chains/gtd'

/** Next's capture box on the home screen: type it, it goes to the inbox. */
export default function HomeCapture() {
  const [last, setLast] = useState('')
  const [where, setWhere] = useState<CaptureWhere>('inbox')
  return (
    <section>
      <CaptureBox onCaptured={(t, w) => { setLast(t); setWhere(w) }} />
      {last && (
        <p className="mt-1 text-xs text-green-800" role="status">
          {where === 'thinki'
            ? <>In THINKi’s hopper: {last} · <Link href="/thinki" className="text-sky-800 hover:underline">Think it through →</Link></>
            : <>In the inbox: {last} · <Link href="/next" className="text-sky-800 hover:underline">Process it in Next →</Link></>}
        </p>
      )}
    </section>
  )
}
