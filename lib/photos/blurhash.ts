import { decode } from 'blurhash'

const MAX_CACHE_ENTRIES = 160
const DECODE_WIDTH = 24
const DECODE_HEIGHT = 18

const cache = new Map<string, string>()

/**
 * Decodes a standard blurhash string to a tiny PNG data URL, reusing entries
 * inside a bounded LRU cache so large libraries stay memory-light.
 */
export function decodeBlurhashToDataUrl(hash: string | undefined): string | null {
  if (!hash || typeof document === 'undefined') return null
  const existing = cache.get(hash)
  if (existing !== undefined) {
    cache.delete(hash)
    cache.set(hash, existing)
    return existing
  }
  try {
    const pixels = decode(hash, DECODE_WIDTH, DECODE_HEIGHT)
    const canvas = document.createElement('canvas')
    canvas.width = DECODE_WIDTH
    canvas.height = DECODE_HEIGHT
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const imageData = ctx.createImageData(DECODE_WIDTH, DECODE_HEIGHT)
    imageData.data.set(pixels)
    ctx.putImageData(imageData, 0, 0)
    const dataUrl = canvas.toDataURL('image/png')
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(hash, dataUrl)
    return dataUrl
  } catch {
    return null
  }
}
