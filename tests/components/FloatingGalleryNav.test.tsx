// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import FloatingGalleryNav from '../../components/photos/FloatingGalleryNav'

describe('FloatingGalleryNav', () => {
  it('opens sort menu, selects a sort mode, and toggles density', () => {
    const onChangeSort = vi.fn()
    const onToggleDensity = vi.fn()
    render(
      <FloatingGalleryNav
        view="stream"
        photoCount={5}
        visiblePhotoCount={5}
        albumCount={2}
        density="comfortable"
        sort="date-desc"
        onSelectStream={vi.fn()}
        onSelectAlbums={vi.fn()}
        onChangeSort={onChangeSort}
        onToggleDensity={onToggleDensity}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Sort photos:/i }))
    expect(screen.getByRole('menu', { name: 'Sort photos' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Name (A → Z)' }))
    expect(onChangeSort).toHaveBeenCalledWith('name-asc')
    expect(screen.queryByRole('menu')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Switch to compact grid' }))
    expect(onToggleDensity).toHaveBeenCalledTimes(1)
  })

  it('returns null in privateMode when 1 or fewer photos are visible', () => {
    const { container } = render(
      <FloatingGalleryNav
        view="album"
        photoCount={1}
        visiblePhotoCount={1}
        albumCount={0}
        density="comfortable"
        sort="date-desc"
        privateMode
        onSelectStream={vi.fn()}
        onSelectAlbums={vi.fn()}
        onChangeSort={vi.fn()}
        onToggleDensity={vi.fn()}
      />
    )
    expect(container.firstChild).toBeNull()
  })
})
