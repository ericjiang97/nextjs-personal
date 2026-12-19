import { expect, test } from '@playwright/test'

const PRIMARY_ROUTES = [
  '/',
  '/about',
  '/projects',
  '/blog',
  '/photos',
  '/places',
  '/media',
  '/media/wallpapers',
] as const

test.describe('Site navigation, pages, redirects, and feeds', () => {
  test('renders all primary routes with HTTP 200 and no uncaught page errors', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    for (const route of PRIMARY_ROUTES) {
      const response = await page.goto(route, { waitUntil: 'domcontentloaded' })
      expect(response?.status(), `Expected 200 for ${route}`).toBe(200)
      await expect(page.locator('nav[aria-label="Global"]')).toBeVisible()
    }

    expect(pageErrors).toEqual([])
  })

  test('permanently redirects /albums to /photos and renders 404 for unknown routes', async ({
    request,
    page,
  }) => {
    const redirectRes = await request.get('/albums', { maxRedirects: 0 })
    expect(redirectRes.status()).toBe(308)
    expect(redirectRes.headers().location).toMatch(/\/photos$/)

    const notFoundRes = await page.goto('/this-route-does-not-exist-e2e')
    expect(notFoundRes?.status()).toBe(404)
    await expect(page.getByText('Page Not Found')).toBeVisible()
  })

  test('navigates between pages, toggles theme, and opens mobile menu', async ({ page }) => {
    await page.goto('/photos')
    const nav = page.locator('nav[aria-label="Global"]')
    await expect(nav.getByRole('link', { name: 'Photos' })).toHaveAttribute(
      'aria-current',
      'page'
    )

    // Theme toggle flips `dark` class on <html>
    const html = page.locator('html')
    const wasDark = await html.evaluate((el) => el.classList.contains('dark'))
    await nav.getByRole('button', { name: 'Toggle dark mode' }).click()
    await expect
      .poll(() => html.evaluate((el) => el.classList.contains('dark')))
      .toBe(!wasDark)
    // Restore
    await nav.getByRole('button', { name: 'Toggle dark mode' }).click()

    // Mobile viewport menu toggle
    await page.setViewportSize({ width: 390, height: 844 })
    await nav.getByRole('button', { name: 'Open main menu' }).click()
    await expect(page.locator('header').getByRole('link', { name: 'About' }).last()).toBeVisible()
  })

  test('serves /api/places/search and blog feeds', async ({ request }) => {
    const emptyPlaces = await request.get('/api/places/search?q=')
    expect(emptyPlaces.status()).toBe(200)
    expect(await emptyPlaces.json()).toEqual({ results: [] })

    const rss = await request.get('/blog/feed.xml')
    expect(rss.status()).toBe(200)
    expect(rss.headers()['content-type']).toContain('application/rss+xml')
    expect(await rss.text()).toContain('Eric Jiang')

    const atom = await request.get('/blog/feed.atom')
    expect(atom.status()).toBe(200)
    expect(atom.headers()['content-type']).toContain('application/atom+xml')

    const jsonFeed = await request.get('/blog/feed.json')
    expect(jsonFeed.status()).toBe(200)
    expect(jsonFeed.headers()['content-type']).toContain('application/json')
    const parsed = (await jsonFeed.json()) as { title: string; items: unknown[] }
    expect(parsed.title).toBe('Eric Jiang')
    expect(Array.isArray(parsed.items)).toBe(true)
  })
})
