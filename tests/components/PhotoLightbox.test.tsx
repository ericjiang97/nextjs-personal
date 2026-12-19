// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PhotoLightbox from '../../components/photos/PhotoLightbox'
import type { PublishedPhoto } from '../../lib/photos/types'

vi.mock('../../components/photos/PhotoMiniMap', () => ({
  default: ({ lat, lng }: { lat: number; lng: number }) => (
    <div data-testid="mini-map">{`${lat},${lng}`}</div>
  ),
}))

const photos: PublishedPhoto[] = [
  {
    id: '1'.repeat(32),
    alt: 'Downloadable shot',
    caption: 'Kyoto Temple',
    location: 'Kyoto, Japan',
    coordinates: { lat: 34.99, lng: 135.79 },
    tags: ['japan'],
    uploadedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    capturedDate: '2024-11-05',
    width: 1200,
    height: 1600,
    exif: { make: 'SONY', camera: 'ILCE-7M4', iso: '100', aperture: 'f/4' },
    downloadable: true,
    thumbnail: '/photos/media/1/640.jpg',
    src: '/photos/media/1/2560.jpg',
  },
  {
    id: '2'.repeat(32),
    alt: 'Protected shot',
    caption: 'Protected',
    tags: [],
    uploadedAt: '2026-01-01T00:00:00.000Z',
    capturedDate: '',
    width: 1200,
    height: 800,
    exif: {},
    thumbnail: '/photos/media/2/640.jpg',
    src: '/photos/media/2/2560.jpg',
  },
  {
    id: '3'.repeat(32),
    alt: 'Clip',
    caption: 'Protected video',
    tags: [],
    uploadedAt: '2026-01-01T00:00:00.000Z',
    capturedDate: '2025-05-01',
    width: 1920,
    height: 1080,
    kind: 'video',
    duration: 12,
    exif: {},
    thumbnail: '/photos/media/3/640.jpg',
    src: '/photos/media/3/video.mp4',
  },
]

describe('PhotoLightbox', () => {
  it('shows download button and context menu for downloadable photos, and isolates Escape', () => {
    const onClose = vi.fn()
    render(
      <PhotoLightbox
        photos={photos}
        index={0}
        onChangeIndex={vi.fn()}
        onClose={onClose}
        photoSharePath={(p) => `/photos/${p.id}`}
      />
    )

    expect(screen.getByRole('link', { name: 'Download photograph' })).toBeInTheDocument()
    const img = screen.getByAltText('Downloadable shot')
    fireEvent.contextMenu(img, { clientX: 300, clientY: 200 })
    expect(screen.getByRole('menu', { name: 'Photograph actions' })).toBeInTheDocument()

    // First Escape closes only the context menu
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()

    // Second Escape closes the lightbox
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('hides download button, blocks context menu on protected photo, and sets nodownload on video', () => {
    const { rerender, container } = render(
      <PhotoLightbox photos={photos} index={1} onChangeIndex={vi.fn()} onClose={vi.fn()} />
    )

    expect(screen.queryByRole('link', { name: 'Download photograph' })).toBeNull()
    const img = screen.getByAltText('Protected shot')
    expect(img.className).toContain('photowall-protected-media')
    const evt = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    img.dispatchEvent(evt)
    expect(evt.defaultPrevented).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()

    rerender(
      <PhotoLightbox photos={photos} index={2} onChangeIndex={vi.fn()} onClose={vi.fn()} />
    )
    const video = container.querySelector('video')
    expect(video).toHaveAttribute('controlsList', 'nodownload')
  })

  it('expands metadata info panel with EXIF, coordinates link, dates, and triggers onLike', () => {
    const onLike = vi.fn()
    render(
      <PhotoLightbox
        photos={photos}
        index={0}
        onChangeIndex={vi.fn()}
        onClose={vi.fn()}
        likesEnabled
        likeCount={4}
        onLike={onLike}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Like photograph/i }))
    expect(onLike).toHaveBeenCalledWith(photos[0].id)

    fireEvent.click(screen.getByRole('button', { name: /Nov 5, 2024/i }))
    expect(screen.getByText('SONY ILCE-7M4')).toBeInTheDocument()
    expect(screen.getByText('~34.99° N, 135.79° E')).toBeInTheDocument()
    expect(screen.getByText('Taken')).toBeInTheDocument()
    expect(screen.getByText('Created')).toBeInTheDocument()
    expect(screen.getByText('Updated')).toBeInTheDocument()
  })
})
