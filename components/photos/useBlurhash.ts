'use client'

import { useEffect, useState } from 'react'
import { decodeBlurhashToDataUrl } from '../../lib/photos/blurhash'

/**
 * Decodes a blurhash string asynchronously after mount so SSR and initial
 * client hydration always match, with no synchronous setState inside effects.
 */
export function useBlurhash(
  hash: string | undefined,
  enabled = true
): string | null {
  const [dataUrl, setDataUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!hash || !enabled) return
    let cancelled = false
    const frame = requestAnimationFrame(() => {
      if (cancelled) return
      setDataUrl(decodeBlurhashToDataUrl(hash))
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [hash, enabled])

  return hash && enabled ? dataUrl : null
}
