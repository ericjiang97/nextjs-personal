// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PhotoGallery from '../../components/photos/PhotoGallery'
import type { PublicCatalog } from '../../lib/photos/types'

vi.mock('../../components/photos/PhotoMiniMap', () => ({
  default: () => <div data-testid="mini-map" />,
}))

const catalog: PublicCatalog = {
  version: 1,
  photos: [
    {
      id: '1'.repeat(32),
      alt: 'Bravo',
      caption: 'Bravo',
      tags: ['travel'],
      uploadedAt: '2026-01-01T00:00:00.000Z',
      capturedDate: '2024-01-01',
      width: 1200,
      height: 800,
      exif: {},
      downloadable: true,
      thumbnail: '/photos/media/1/640.jpg',
      src: '/photos/media/1/2560.jpg',
    },
    {
      id: '2'.repeat(32),
      alt: 'Alpha',
      caption: 'Alpha',
      tags: [],
      uploadedAt: '2026-01-02T00:00:00.000Z',
      capturedDate: '2025-06-01',
      width: 1200,
      height: 800,
      exif: {},
      thumbnail: '/photos/media/2/640.jpg',
      src: '/photos/media/2/2560.jpg',
    },
    {
      id: '3'.repeat(32),
      alt: '',
      caption: '',
      tags: [],
      uploadedAt: '2026-01-03T00:00:00.000Z',
      capturedDate: '',
      width: 1200,
      height: 800,
      exif: {},
      thumbnail: '/photos/media/3/640.jpg',
      src: '/photos/media/3/2560.jpg',
    },
  ],
  albums: [
    {
      id: 'a'.repeat(32),
      title: 'Japan',
      slug: 'japan',
      description: 'Autumn',
      published: true,
      access: 'public',
      photoIds: ['1'.repeat(32)],
      coverId: '1'.repeat(32),
    },
  ],
}

beforeEach(() => {
  window.scrollTo = vi.fn()
  window.history.replaceState(null, '', '/photos')
})

describe('PhotoGallery', () => {
  it('sorts by date-desc by default, keeps undated/unnamed last, and supports name sorting', () => {
    const { container } = render(<PhotoGallery catalog={catalog} />)
    const tileHrefs = () =>
      Array.from(container.querySelectorAll<HTMLAnchorElement>('a.photowall-tile')).map((a) =>
        a.getAttribute('href')
      )

    // Default: date-desc (Alpha 2025, Bravo 2024, Undated)
    expect(tileHrefs()).toEqual([
      `/photos/${'2'.repeat(32)}`,
      `/photos/${'1'.repeat(32)}`,
      `/photos/${'3'.repeat(32)}`,
    ])

    // Switch to date-asc (Bravo 2024, Alpha 2025, Undated still last)
    fireEvent.click(screen.getByRole('button', { name: /Sort photos:/i }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Date (Oldest first)' }))
    expect(tileHrefs()).toEqual([
      `/photos/${'1'.repeat(32)}`,
      `/photos/${'2'.repeat(32)}`,
      `/photos/${'3'.repeat(32)}`,
    ])

    // Switch to name-desc (Bravo, Alpha, Unnamed still last)
    fireEvent.click(screen.getByRole('button', { name: /Sort photos:/i }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Name (Z → A)' }))
    expect(tileHrefs()).toEqual([
      `/photos/${'1'.repeat(32)}`,
      `/photos/${'2'.repeat(32)}`,
      `/photos/${'3'.repeat(32)}`,
    ])
  })

  it('switches to Albums view, shows loadError fallback, and opens context menu only for downloadable tile', () => {
    render(<PhotoGallery catalog={catalog} />)

    fireEvent.contextMenu(screen.getByRole('link', { name: /Open photograph: Alpha/i }))
    expect(screen.queryByRole('menu')).toBeNull()

    fireEvent.contextMenu(screen.getByRole('link', { name: /Open photograph: Bravo/i }))
    expect(screen.getByRole('menu', { name: 'Photograph actions' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: /Albums/i }))
    expect(screen.getByRole('heading', { name: 'Albums' })).toBeInTheDocument()

    render(<PhotoGallery catalog={{ version: 1, photos: [], albums: [] }} loadError />)
    expect(screen.getByText(/could not be loaded right now/i)).toBeInTheDocument()
  })
})
