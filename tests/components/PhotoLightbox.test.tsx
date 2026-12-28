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
    fileCreatedAt: '2024-11-05T16:20:00',
    fileUpdatedAt: '2024-11-10T20:15:00',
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

  it('opens the EXIF info sidebar with EXIF, coordinates link, file timestamps, uploaded time, and triggers onLike', () => {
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

    expect(
      screen.queryByRole('complementary', { name: 'Camera and photograph details' })
    ).toBeNull()

    const infoToggle = screen.getByRole('button', { name: 'Photo info' })
    expect(infoToggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(infoToggle)

    expect(screen.getByRole('button', { name: 'Hide photo info' })).toHaveAttribute(
      'aria-expanded',
      'true'
    )
    const sidebar = screen.getByRole('complementary', {
      name: 'Camera and photograph details',
    })
    expect(sidebar).toBeInTheDocument()
    expect(screen.getByText('1200 × 1600 px')).toBeInTheDocument()
    expect(screen.getByText('SONY ILCE-7M4')).toBeInTheDocument()
    expect(screen.getByText('~34.99° N, 135.79° E')).toBeInTheDocument()
    expect(screen.getByText('Taken')).toBeInTheDocument()
    expect(screen.getByText('Created')).toBeInTheDocument()
    expect(screen.getByText('Nov 5, 2024, 4:20 PM')).toBeInTheDocument()
    expect(screen.getByText('Updated')).toBeInTheDocument()
    expect(screen.getByText('Nov 10, 2024, 8:15 PM')).toBeInTheDocument()
    expect(screen.getByText('Uploaded')).toBeInTheDocument()
    expect(
      screen.getByText('Uploaded').closest('div')?.querySelector('time')
    ).toHaveAttribute('dateTime', '2026-01-01T00:00:00.000Z')

    fireEvent.click(screen.getByRole('button', { name: 'Close info' }))
    expect(
      screen.queryByRole('complementary', { name: 'Camera and photograph details' })
    ).toBeNull()

    // Keyboard shortcut 'i' toggles the panel back open and closed
    fireEvent.keyDown(window, { key: 'i' })
    expect(
      screen.getByRole('complementary', { name: 'Camera and photograph details' })
    ).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'I' })
    expect(
      screen.queryByRole('complementary', { name: 'Camera and photograph details' })
    ).toBeNull()
  })

  it('supports continuous zooming via the zoom slider, +/- buttons, reset readout, and hides zoom controls on videos', () => {
    const onChangeIndex = vi.fn()
    const { rerender } = render(
      <PhotoLightbox
        photos={photos}
        index={0}
        onChangeIndex={onChangeIndex}
        onClose={vi.fn()}
      />
    )

    const img = screen.getByAltText('Downloadable shot')
    const slider = screen.getByRole('slider', { name: 'Zoom level' })
    const zoomInBtn = screen.getByRole('button', { name: 'Zoom in' })
    const zoomOutBtn = screen.getByRole('button', { name: 'Zoom out' })

    expect(slider).toHaveValue('1')
    expect(zoomOutBtn).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Zoom 100%' })).toBeDisabled()

    // Scrub slider to 250%
    fireEvent.change(slider, { target: { value: '2.5' } })
    expect(slider).toHaveValue('2.5')
    expect(img.style.transform).toContain('scale(2.5)')
    expect(screen.getByRole('button', { name: 'Reset zoom (250%)' })).toBeEnabled()

    // Arrow keys while focused on the slider do not navigate between photos
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    expect(onChangeIndex).not.toHaveBeenCalled()

    // Step buttons adjust zoom by 0.25
    fireEvent.click(zoomInBtn)
    expect(slider).toHaveValue('2.75')
    fireEvent.click(zoomOutBtn)
    expect(slider).toHaveValue('2.5')

    // Clicking the zoom percentage resets back to 100%
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom (250%)' }))
    expect(slider).toHaveValue('1')
    expect(img.style.transform).toContain('scale(1)')

    // Videos do not show image zoom controls
    rerender(
      <PhotoLightbox
        photos={photos}
        index={2}
        onChangeIndex={onChangeIndex}
        onClose={vi.fn()}
      />
    )
    expect(screen.queryByRole('slider', { name: 'Zoom level' })).toBeNull()
  })

  it('omits Created and Updated rows when original file timestamps are absent while still showing Uploaded', () => {
    render(
      <PhotoLightbox
        photos={photos}
        index={1}
        onChangeIndex={vi.fn()}
        onClose={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Photo info' }))
    expect(screen.getByText('Taken')).toBeInTheDocument()
    expect(screen.getByText('Unknown')).toBeInTheDocument()
    expect(screen.queryByText('Created')).toBeNull()
    expect(screen.queryByText('Updated')).toBeNull()
    expect(screen.getByText('Uploaded')).toBeInTheDocument()
  })

  it('uses video info labels and renders duration in the sidebar for videos', () => {
    render(
      <PhotoLightbox
        photos={photos}
        index={2}
        onChangeIndex={vi.fn()}
        onClose={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Video info' }))
    expect(screen.getByRole('button', { name: 'Hide video info' })).toBeInTheDocument()
    expect(screen.getByText('Duration')).toBeInTheDocument()
    expect(screen.getByText('0:12')).toBeInTheDocument()
  })
})
