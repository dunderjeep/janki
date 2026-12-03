'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { applyTheme } from '@/themes/list'

/**
 * The head script themes the first page; this keeps <html data-theme> right
 * as you move between apps without a reload (each app can have its own).
 */
export default function ThemeSync() {
  const path = usePathname()
  useEffect(() => { applyTheme(path) }, [path])
  return null
}
