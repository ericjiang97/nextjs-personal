// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import PhotoContextMenu from '../../components/photos/PhotoContextMenu'
import type { PublishedPhoto } from '../../lib/photos/types'

function makePhoto(overrides: Partial<PublishedPhoto> = {}): PublishedPhoto {
  return {
    id: 'a'.repeat(32),
    alt: 'Pagoda',
    caption: 'Kiyomizu-dera',
    tags: [],
    uploadedAt: '2026-01-01T00:00:00.000Z',
    capturedDate: '2024-11-05',
    width: 1200,
    height: 1600,
    exif: {},
    downloadable: true,
    thumbnail: '/photos/media/a/640.jpg',
    src: '/photos/media/a/2560.jpg',
    ...overrides,
  }
}

describe('PhotoContextMenu', () => {
  it('renders nothing when photo is not downloadable', () => {
    const { container } = render(
      <PhotoContextMenu
        photo={makePhoto({ downloadable: false })}
        x={100}
        y={100}
        surface="gallery"
        onClose={vi.fn()}
      />
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders gallery actions, supports keyboard navigation, and stops Escape propagation', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const onOpen = vi.fn()
    const bubbleEscape = vi.fn()
    window.addEventListener('keydown', bubbleEscape)

    render(
      <PhotoContextMenu
        photo={makePhoto()}
        x={200}
        y={150}
        surface="gallery"
        sharePath={`/photos/${'a'.repeat(32)}`}
        onOpen={onOpen}
        onClose={onClose}
      />
    )

    expect(screen.getByText('Kiyomizu-dera')).toBeInTheDocument()
    const download = screen.getByRole('menuitem', { name: /Download photo/i })
    expect(download).toHaveAttribute('href', '/photos/media/a/2560.jpg')
    expect(download).toHaveAttribute('download', '2024-11-05-kiyomizu-dera.jpg')
    expect(download).toHaveFocus()

    await user.keyboard('{ArrowDown}')
    const viewItem = screen.getByRole('menuitem', { name: /View full size/i })
    expect(viewItem).toHaveFocus()

    await user.keyboard('{End}')
    const copyItem = screen.getByRole('menuitem', { name: /Copy link/i })
    expect(copyItem).toHaveFocus()

    await user.keyboard('{Home}')
    expect(download).toHaveFocus()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(bubbleEscape).not.toHaveBeenCalled()
    window.removeEventListener('keydown', bubbleEscape)
  })

  it('copies link when sharePath is provided and omits Copy link when omitted', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const { rerender } = render(
      <PhotoContextMenu
        photo={makePhoto()}
        x={50}
        y={50}
        surface="lightbox"
        sharePath="/photos/abc"
        onToggleZoom={vi.fn()}
        onToggleInfo={vi.fn()}
        onClose={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('menuitem', { name: /Copy link/i }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/photos/abc`))
    expect(screen.getByText('Copied link')).toBeInTheDocument()

    rerender(
      <PhotoContextMenu
        photo={makePhoto({ kind: 'video', src: '/photos/media/a/video.mp4' })}
        x={50}
        y={50}
        surface="lightbox"
        onClose={vi.fn()}
      />
    )
    expect(screen.getByRole('menuitem', { name: /Download video/i })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Copy link/i })).toBeNull()
  })

  it('supports custom openLabel for album covers and closes on backdrop click', () => {
    const onClose = vi.fn()
    const onOpen = vi.fn()
    const { container } = render(
      <PhotoContextMenu
        photo={makePhoto()}
        x={10}
        y={10}
        surface="gallery"
        openLabel="Open album"
        onOpen={onOpen}
        onClose={onClose}
      />
    )
    expect(screen.getByRole('menuitem', { name: 'Open album' })).toBeInTheDocument()
    const backdrop = container.querySelector('[aria-hidden="true"]') as HTMLElement
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
