import { expect, test } from '@playwright/test'
import { loadFixture } from './helpers'

test.describe('Public photowall, sorting, lightbox, likes, and downloadable context menu', () => {
  test('renders full-bleed masonry with no AmbientBackground or horizontal overflow and sharp corners', async ({
    page,
  }) => {
    const fixture = loadFixture()
    await page.goto('/photos')

    const tiles = page.locator('a.photowall-tile')
    await expect(tiles).toHaveCount(4)

    // No AmbientBackground canvas
    await expect(page.locator('canvas')).toHaveCount(0)

    // Sharp 0px tile corners and no horizontal overflow
    const metrics = await page.evaluate(() => {
      const tile = document.querySelector('a.photowall-tile')
      return {
        radius: tile ? getComputedStyle(tile).borderRadius : '',
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
    expect(metrics.radius).toBe('0px')
    expect(metrics.overflow).toBeLessThanOrEqual(0)

    // Mobile overflow check
    await page.setViewportSize({ width: 390, height: 844 })
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
    expect(mobileOverflow).toBeLessThanOrEqual(0)
    await page.setViewportSize({ width: 1280, height: 800 })

    // Default sort is date-desc: sydney (2025-08-12), kyoto (2024-11-05), tokyo (2023-04-01), undated
    const hrefs = () => tiles.evaluateAll((els) => els.map((e) => e.getAttribute('href')))
    expect(await hrefs()).toEqual([
      `/photos/${fixture.photos.sydneyId}`,
      `/photos/${fixture.photos.kyotoId}`,
      `/photos/${fixture.photos.tokyoId}`,
      `/photos/${fixture.photos.undatedId}`,
    ])
  })

  test('supports all 4 sort modes, density toggle, and Albums navigation (hiding drafts & private)', async ({
    page,
  }) => {
    const fixture = loadFixture()
    await page.goto('/photos')
    const tiles = page.locator('a.photowall-tile')
    const hrefs = () => tiles.evaluateAll((els) => els.map((e) => e.getAttribute('href')))

    await page.getByRole('button', { name: /Sort photos:/i }).click()
    await page.getByRole('menuitemradio', { name: 'Date (Oldest first)' }).click()
    expect(await hrefs()).toEqual([
      `/photos/${fixture.photos.tokyoId}`,
      `/photos/${fixture.photos.kyotoId}`,
      `/photos/${fixture.photos.sydneyId}`,
      `/photos/${fixture.photos.undatedId}`,
    ])

    await page.getByRole('button', { name: /Sort photos:/i }).click()
    await page.getByRole('menuitemradio', { name: 'Name (A → Z)' }).click()
    expect(await hrefs()).toEqual([
      `/photos/${fixture.photos.sydneyId}`, // Alpine Harbour
      `/photos/${fixture.photos.kyotoId}`, // Kiyomizu Pagoda
      `/photos/${fixture.photos.tokyoId}`, // Zephyr Alley
      `/photos/${fixture.photos.undatedId}`, // unnamed last
    ])

    await page.getByRole('button', { name: /Sort photos:/i }).click()
    await page.getByRole('menuitemradio', { name: 'Name (Z → A)' }).click()
    expect(await hrefs()).toEqual([
      `/photos/${fixture.photos.tokyoId}`,
      `/photos/${fixture.photos.kyotoId}`,
      `/photos/${fixture.photos.sydneyId}`,
      `/photos/${fixture.photos.undatedId}`,
    ])

    // Density toggle
    const stream = page.locator('.photowall-stream')
    await expect(stream).toHaveAttribute('data-density', 'comfortable')
    await page.getByRole('button', { name: 'Switch to compact grid' }).click()
    await expect(stream).toHaveAttribute('data-density', 'compact')

    // Albums view shows only published public albums
    await page.locator('nav[aria-label="Gallery navigation"]').getByRole('link', { name: /Albums/i }).click()
    await expect(page.getByRole('heading', { name: 'Albums' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Japan Trip' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Harbour Views' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Secret Draft' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Family Dinner' })).toHaveCount(0)

    // Non-downloadable album cover suppresses menu; downloadable cover shows menu with Open album
    const harbourCover = page
      .locator('a', { hasText: 'Harbour Views' })
      .locator('img')
    await harbourCover.click({ button: 'right' })
    await expect(page.getByRole('menu')).toHaveCount(0)

    const japanCover = page.locator('a', { hasText: 'Japan Trip' }).locator('img')
    await japanCover.click({ button: 'right' })
    const albumMenu = page.getByRole('menu', { name: 'Photograph actions' })
    await expect(albumMenu).toBeVisible()
    await expect(albumMenu.getByRole('menuitem', { name: /Download photo/i })).toBeVisible()
    await albumMenu.getByRole('menuitem', { name: 'Open album' }).click()

    await expect(page).toHaveURL(/\/photos\/japan-trip$/)
    await expect(page.getByRole('heading', { name: 'Japan Trip' })).toBeVisible()
    await expect(tiles).toHaveCount(2)
  })

  test('enforces downloadable right-click behavior, custom context menu, lightbox EXIF/coords, and likes', async ({
    page,
  }) => {
    const fixture = loadFixture()
    await page.goto('/photos')

    const sydneyTile = page.locator(`a.photowall-tile[href="/photos/${fixture.photos.sydneyId}"]`)
    const kyotoTile = page.locator(`a.photowall-tile[href="/photos/${fixture.photos.kyotoId}"]`)

    // Non-downloadable tile suppresses right-click menu and marks image protected
    await expect(sydneyTile.locator('img')).toHaveAttribute('draggable', 'false')
    await expect(sydneyTile.locator('img')).toHaveClass(/photowall-protected-media/)
    await sydneyTile.click({ button: 'right' })
    await expect(page.getByRole('menu')).toHaveCount(0)

    // Downloadable tile opens custom context menu
    await kyotoTile.click({ button: 'right' })
    const menu = page.getByRole('menu', { name: 'Photograph actions' })
    await expect(menu).toBeVisible()
    await expect(menu.getByText('Kiyomizu Pagoda')).toBeVisible()
    const dlLink = menu.getByRole('menuitem', { name: /Download photo/i })
    await expect(dlLink).toHaveAttribute(
      'href',
      `/photos/media/${fixture.photos.kyotoId}/2560.jpg`
    )
    await expect(dlLink).toHaveAttribute('download', '2024-11-05-kiyomizu-pagoda.jpg')
    await expect(menu.getByRole('menuitem', { name: 'Copy link' })).toBeVisible()

    // Clicking outside over another tile dismisses menu without opening lightbox
    await page.mouse.click(20, 20)
    await expect(menu).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // Keyboard open via ArrowDown -> Enter on "View full size"
    await kyotoTile.click({ button: 'right' })
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')

    const dialog = page.getByRole('dialog', { name: 'Photograph viewer' })
    await expect(dialog).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/photos/${fixture.photos.kyotoId}$`))
    await expect(dialog.getByRole('link', { name: 'Download photograph' })).toBeVisible()

    // Lightbox right-click opens dark context menu; Escape closes ONLY menu
    const lightboxImg = dialog.getByAltText('Kiyomizu Pagoda in Kyoto')
    await lightboxImg.click({ button: 'right' })
    const lbMenu = dialog.getByRole('menu', { name: 'Photograph actions' })
    await expect(lbMenu).toBeVisible()
    await expect(lbMenu.getByRole('menuitem', { name: 'Zoom in' })).toBeVisible()
    await expect(lbMenu.getByRole('menuitem', { name: 'Photo info' })).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(lbMenu).toHaveCount(0)
    await expect(dialog).toBeVisible()

    // Edge clamping near bottom-right viewport corner (dispatch near 1276,796 so both axes must flip/clamp)
    await lightboxImg.dispatchEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 1276,
      clientY: 796,
    })
    await expect(lbMenu).toBeVisible()
    const clampedBox = await lbMenu.boundingBox()
    expect(clampedBox).not.toBeNull()
    expect(clampedBox!.x).toBeGreaterThanOrEqual(8)
    expect(clampedBox!.y).toBeGreaterThanOrEqual(8)
    expect(clampedBox!.x + clampedBox!.width).toBeLessThanOrEqual(1272)
    expect(clampedBox!.y + clampedBox!.height).toBeLessThanOrEqual(792)

    // Open Photo info sidebar via context menu
    await lbMenu.getByRole('menuitem', { name: 'Photo info' }).click()
    const infoSidebar = dialog.getByRole('complementary', {
      name: 'Camera and photograph details',
    })
    await expect(infoSidebar).toBeVisible()
    await expect(infoSidebar.getByText('FUJIFILM X-E5')).toBeVisible()
    const coordsLink = infoSidebar.getByRole('link', {
      name: /^~\d+\.\d{2}° N, \d+\.\d{2}° E$/,
    })
    await expect(coordsLink).toBeVisible()
    await expect(coordsLink).toHaveAttribute('href', /openstreetmap\.org/)
    await expect(infoSidebar.getByText('Taken')).toBeVisible()
    await expect(infoSidebar.getByText('Created')).toBeVisible()
    await expect(infoSidebar.getByText('Nov 5, 2024, 4:20 PM')).toBeVisible()
    await expect(infoSidebar.getByText('Updated')).toBeVisible()
    await expect(infoSidebar.getByText('Nov 10, 2024, 8:15 PM')).toBeVisible()
    await expect(infoSidebar.getByText('Uploaded')).toBeVisible()

    // Anonymous like increments and persists after reload
    const likeBtn = dialog.getByRole('button', { name: /Like photograph/i })
    await likeBtn.click()
    await expect(dialog.getByRole('button', { name: 'Liked (1)' })).toBeDisabled()
    await page.reload()
    await expect(page.getByRole('button', { name: 'Liked (1)' })).toBeDisabled()

    // Tag filter works via the Photo info sidebar
    await page.getByRole('button', { name: 'Photo info' }).click()
    await page.getByRole('button', { name: '#japan' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('a.photowall-tile')).toHaveCount(2)
    await page.getByRole('button', { name: /#japan/i }).click()
    await expect(page.locator('a.photowall-tile')).toHaveCount(4)

    // Non-downloadable photo in lightbox hides download button & suppresses menu
    await sydneyTile.click()
    const sydneyDialog = page.getByRole('dialog', { name: 'Photograph viewer' })
    await expect(sydneyDialog).toBeVisible()
    await expect(sydneyDialog.getByRole('link', { name: 'Download photograph' })).toHaveCount(0)
    await sydneyDialog.getByAltText('Alpine Harbour at dusk').click({ button: 'right' })
    await expect(page.getByRole('menu')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})
