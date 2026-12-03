'use client'

import { useCallback, useEffect, useState } from 'react'

/**
 * Whether a panel's card is open or folded to its header, remembered in this
 * browser under `janki:fold:<key>`.
 */
export function useFolded(key: string, startOpen = true): [boolean, () => void] {
  const storeKey = `janki:fold:${key}`
  const [open, setOpen] = useState(startOpen)
  useEffect(() => {
    try {
      const v = localStorage.getItem(storeKey)
      if (v === 'open' || v === 'folded') setOpen(v === 'open')
    } catch { /* as it starts */ }
  }, [storeKey])
  const toggle = useCallback(() => setOpen((o) => {
    try { localStorage.setItem(storeKey, o ? 'folded' : 'open') } catch { /* not kept */ }
    return !o
  }), [storeKey])
  return [open, toggle]
}

/** The ▾/▸ in front of a foldable card's title. */
export const foldMark = (open: boolean) => (open ? '▾' : '▸')
