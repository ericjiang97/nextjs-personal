// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { downloadFile } from '../../../utils/downloadFile'

describe('downloadFile', () => {
  it('fetches the file, clicks a temporary download anchor, and removes it', async () => {
    const fakeBlob = new Blob(['image-bytes'], { type: 'image/jpeg' })
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ blob: async () => fakeBlob } as Response)

    const createObjectURL = vi.fn(() => 'blob:https://example.test/123')
    Object.defineProperty(window.URL, 'createObjectURL', {
      value: createObjectURL,
      configurable: true,
    })

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    await downloadFile('https://example.test/photo.jpg', 'wallpaper.jpg')

    expect(fetchSpy).toHaveBeenCalledWith('https://example.test/photo.jpg', {
      method: 'GET',
    })
    expect(createObjectURL).toHaveBeenCalledWith(fakeBlob)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(document.querySelector('a[download="wallpaper.jpg"]')).toBeNull()
  })
})
