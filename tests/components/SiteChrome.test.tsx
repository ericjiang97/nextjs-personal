// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import SiteChrome from '../../components/layout/SiteChrome'

let mockPathname = '/'

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}))

vi.mock('../../components/NavBar', () => ({
  default: () => <nav data-testid="navbar" />,
}))

vi.mock('../../components/layout/Footer', () => ({
  default: () => <footer data-testid="footer" />,
}))

vi.mock('../../components/ui/ambient-background', () => ({
  AmbientBackground: () => <div data-testid="ambient-bg" />,
}))

describe('SiteChrome', () => {
  it('renders bare studio shell without NavBar or Footer on /studio', () => {
    mockPathname = '/studio/photos'
    render(
      <SiteChrome>
        <div data-testid="content" />
      </SiteChrome>
    )
    expect(screen.getByTestId('content')).toBeInTheDocument()
    expect(screen.queryByTestId('navbar')).toBeNull()
    expect(screen.queryByTestId('footer')).toBeNull()
  })

  it('renders NavBar and Footer without AmbientBackground on /photos and shows draft banner when enabled', () => {
    mockPathname = '/photos'
    render(
      <SiteChrome isDraftMode>
        <div data-testid="content" />
      </SiteChrome>
    )
    expect(screen.getByTestId('navbar')).toBeInTheDocument()
    expect(screen.getByTestId('footer')).toBeInTheDocument()
    expect(screen.queryByTestId('ambient-bg')).toBeNull()
    expect(screen.getByText('Visual Edit Mode')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Exit' })).toHaveAttribute(
      'href',
      '/api/draft-mode/disable?redirect=%2Fphotos'
    )
  })
})
