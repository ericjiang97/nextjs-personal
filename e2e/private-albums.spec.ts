import { expect, test } from '@playwright/test'
import { loadFixture } from './helpers'

test.describe('Private albums (#key= share link and password)', () => {
  test('share-link album unlocks via #key=, strips fragment, omits Copy link, and locks cleanly', async ({
    page,
    request,
  }) => {
    const fixture = loadFixture()
    const { familyId, familyLinkToken, draftId } = fixture.albums
    const { privDlId, privLockedId, sydneyId } = fixture.photos

    // Draft album & invalid ID return 404
    expect((await request.get(`/photos/private/${draftId}`)).status()).toBe(404)
    expect((await request.get('/photos/private/not-a-hex-id')).status()).toBe(404)

    // Without #key= -> locked prompt
    await page.goto(`/photos/private/${familyId}`)
    await expect(page.getByText(/complete private share link is required/i)).toBeVisible()

    // Fresh navigation with #key= -> strips fragment and unlocks
    // (Leaving the page first avoids a same-document hash jump that skips mount.)
    await page.goto('about:blank')
    await page.goto(`/photos/private/${familyId}#key=${familyLinkToken}`)
    await expect(page.getByRole('heading', { name: 'Family Dinner' })).toBeVisible()
    expect(page.url()).not.toContain('#key=')

    // Two private photos rendered; images loaded
    const tiles = page.locator('button.photowall-tile')
    await expect(tiles).toHaveCount(2)

    // Downloadable private photo shows menu WITHOUT Copy link
    const dlTile = page.getByRole('button', { name: /Private Downloadable/i })
    await dlTile.click({ button: 'right' })
    const menu = page.getByRole('menu', { name: 'Photograph actions' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: /Download photo/i })).toHaveAttribute(
      'href',
      `/photos/private/${familyId}/media/${privDlId}/2560.jpg`
    )
    await expect(menu.getByRole('menuitem', { name: 'Copy link' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // Non-downloadable private photo hides menu and download button
    const lockedTile = page.getByRole('button', { name: /Private Protected/i })
    await lockedTile.click({ button: 'right' })
    await expect(page.getByRole('menu')).toHaveCount(0)
    await lockedTile.click()
    await expect(page.getByRole('link', { name: 'Download photograph' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // Photo outside this album returns 404 even when authenticated
    const outOfAlbumStatus = await page.evaluate(
      async ({ albumId, photoId }) => {
        const res = await fetch(`/photos/private/${albumId}/media/${photoId}/640.jpg`)
        return res.status
      },
      { albumId: familyId, photoId: sydneyId }
    )
    expect(outOfAlbumStatus).toBe(404)

    // In-album media returns 200
    const inAlbumStatus = await page.evaluate(
      async ({ albumId, photoId }) => {
        const res = await fetch(`/photos/private/${albumId}/media/${photoId}/640.jpg`)
        return res.status
      },
      { albumId: familyId, photoId: privLockedId }
    )
    expect(inAlbumStatus).toBe(200)

    // Lock album revokes session
    await page.getByRole('button', { name: 'Lock album' }).click()
    await expect(page.getByText(/Session ended/i)).toBeVisible()
  })

  test('password-protected album rejects wrong password and unlocks with correct password', async ({
    page,
  }) => {
    const fixture = loadFixture()
    const { clientId, clientPassword } = fixture.albums

    await page.goto(`/photos/private/${clientId}`)
    const input = page.getByLabel('Password')
    const submit = page.getByRole('button', { name: 'Unlock album' })

    await input.fill('wrong-password')
    await submit.click()
    await expect(page.getByText('Incorrect password.')).toBeVisible()

    await input.fill(clientPassword)
    await submit.click()
    await expect(page.getByRole('heading', { name: 'Client Proofs' })).toBeVisible()
    await expect(page.locator('button.photowall-tile')).toHaveCount(1)
  })
})
