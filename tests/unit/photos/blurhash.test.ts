// @vitest-environment jsdom
import { encode } from 'blurhash'
import { describe, expect, it, vi } from 'vitest'
import { decodeBlurhashToDataUrl } from '../../../lib/photos/blurhash'

describe('decodeBlurhashToDataUrl', () => {
  it('returns null for empty or invalid blurhashes', () => {
    expect(decodeBlurhashToDataUrl(undefined)).toBeNull()
    expect(decodeBlurhashToDataUrl('')).toBeNull()
    expect(decodeBlurhashToDataUrl('bad')).toBeNull()
  })

  it('decodes a valid blurhash via canvas and caches subsequent lookups', () => {
    const pixels = new Uint8ClampedArray(4 * 4 * 4).fill(180)
    const hash = encode(pixels, 4, 4, 3, 2)

    const toDataURL = vi.fn(() => 'data:image/png;base64,abc')
    const putImageData = vi.fn()
    const createImageData = vi.fn((w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData,
      putImageData,
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(toDataURL)

    const first = decodeBlurhashToDataUrl(hash)
    const second = decodeBlurhashToDataUrl(hash)
    expect(first).toBe('data:image/png;base64,abc')
    expect(second).toBe(first)
    expect(toDataURL).toHaveBeenCalledTimes(1)
  })
})
