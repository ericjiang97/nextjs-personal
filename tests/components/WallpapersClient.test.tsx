// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import WallpapersClient from '../../app/media/wallpapers/WallpapersClient'
import type { SanityWallpaper } from '../../sanity/lib/queries'

vi.mock('../../containers/MainLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock('../../components/ui/focus-cards', () => ({
  FocusCards: ({ cards }: { cards: Array<{ title: string }> }) => (
    <div>
      {cards.map((c) => (
        <div key={c.title} data-testid="wp-card">
          {c.title}
        </div>
      ))}
    </div>
  ),
}))

const wallpapers: SanityWallpaper[] = [
  { _id: '1', title: 'Fuji Dawn', slug: 'fuji', type: 'desktop', tags: ['japan'] },
  { _id: '2', title: 'Shibuya Rain', slug: 'shibuya', type: 'mobile', tags: ['japan', 'night'] },
]

describe('WallpapersClient', () => {
  it('filters wallpapers by type and tag', () => {
    render(
      <WallpapersClient
        settings={{ wallpaperFilters: ['all', 'desktop', 'mobile', 'night'] }}
        wallpapers={wallpapers}
      />
    )
    const names = () => screen.getAllByTestId('wp-card').map((el) => el.textContent)
    expect(names()).toEqual(['Fuji Dawn', 'Shibuya Rain'])

    fireEvent.click(screen.getByRole('button', { name: 'desktop' }))
    expect(names()).toEqual(['Fuji Dawn'])

    fireEvent.click(screen.getByRole('button', { name: 'night' }))
    expect(names()).toEqual(['Shibuya Rain'])

    fireEvent.click(screen.getByRole('button', { name: 'all' }))
    expect(names()).toHaveLength(2)
  })
})
