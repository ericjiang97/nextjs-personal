// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import NavBar from '../../components/NavBar'

vi.mock('next/navigation', () => ({
  usePathname: () => '/photos/japan',
}))

vi.mock('../../providers/ThemeProvider', () => ({
  useTheme: () => ({ resolvedTheme: 'dark', setTheme: vi.fn() }),
}))

describe('NavBar', () => {
  it('marks the active parent route with aria-current="page" and toggles the mobile menu', () => {
    render(<NavBar />)
    const photosLink = screen.getByRole('link', { name: 'Photos' })
    expect(photosLink).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Blog' })).not.toHaveAttribute('aria-current')

    const menuBtn = screen.getByRole('button', { name: 'Open main menu' })
    fireEvent.click(menuBtn)
    expect(screen.getAllByRole('link', { name: 'Photos' }).length).toBeGreaterThan(1)
  })
})
