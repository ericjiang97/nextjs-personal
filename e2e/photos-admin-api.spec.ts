import { expect, test } from '@playwright/test'
import sharp from 'sharp'
import { loadFixture } from './helpers'

test.describe('Photos admin API (auth, CSRF, CRUD, publish, logout)', () => {
  test('enforces password auth, CSRF, revision checks, upload, CRUD, and publish', async ({
    request,
    baseURL,
  }) => {
    const fixture = loadFixture()
    const origin = baseURL!

    // Unauthenticated requests fail 401
    expect((await request.get('/api/photos/admin/catalog')).status()).toBe(401)

    // Cross-origin login rejected 403
    const crossOrigin = await request.post('/api/photos/admin/login', {
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      data: { password: fixture.adminPassword },
    })
    expect(crossOrigin.status()).toBe(403)

    // Wrong password rejected 401
    const badLogin = await request.post('/api/photos/admin/login', {
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      data: { password: 'nope' },
    })
    expect(badLogin.status()).toBe(401)

    // Valid login sets HttpOnly cookie
    const login = await request.post('/api/photos/admin/login', {
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      data: { password: fixture.adminPassword },
    })
    expect(login.status()).toBe(200)
    const setCookie = login.headers()['set-cookie']
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Strict')
    const cookiePair = setCookie.split(';')[0]

    // Duplicate cookie header rejected 401
    const dupRes = await request.get('/api/photos/admin/catalog', {
      headers: { Cookie: `${cookiePair}; ${cookiePair}` },
    })
    expect(dupRes.status()).toBe(401)

    // Authenticated upload (defaults to draft & non-downloadable)
    const jpeg = await sharp({
      create: { width: 320, height: 240, channels: 3, background: { r: 60, g: 130, b: 90 } },
    })
      .jpeg()
      .toBuffer()

    const upRes = await request.post('/api/photos/admin/upload', {
      headers: { Origin: origin, Cookie: cookiePair },
      multipart: {
        file: { name: 'e2e-upload.jpg', mimeType: 'image/jpeg', buffer: jpeg },
        caption: 'Uploaded E2E',
      },
    })
    expect(upRes.status()).toBe(201)
    const upData = await upRes.json()
    const uploadedId: string = upData.photo.id
    expect(upData.photo.published).toBe(false)
    expect(upData.photo.downloadable).toBeUndefined()
    let rev: number = upData.catalog.revision

    // Validation & stale revision checks
    expect(
      (
        await request.patch(`/api/photos/admin/photos/${uploadedId}`, {
          headers: { Origin: origin, Cookie: cookiePair },
          data: { expectedRevision: rev, coordinates: { lat: 0, lng: 0 } },
        })
      ).status()
    ).toBe(400)

    expect(
      (
        await request.patch(`/api/photos/admin/photos/${uploadedId}`, {
          headers: { Origin: origin, Cookie: cookiePair },
          data: { expectedRevision: rev, downloadable: 'true' },
        })
      ).status()
    ).toBe(400)

    expect(
      (
        await request.patch(`/api/photos/admin/photos/${uploadedId}`, {
          headers: { Origin: origin, Cookie: cookiePair },
          data: { expectedRevision: rev - 1, caption: 'Stale' },
        })
      ).status()
    ).toBe(409)

    // Update caption, rounded coords, downloadable, published
    const patchRes = await request.patch(`/api/photos/admin/photos/${uploadedId}`, {
      headers: { Origin: origin, Cookie: cookiePair },
      data: {
        expectedRevision: rev,
        coordinates: { lat: 35.6762, lng: 139.6503 },
        downloadable: true,
        published: true,
      },
    })
    expect(patchRes.status()).toBe(200)
    const patchData = await patchRes.json()
    expect(patchData.photo.coordinates).toEqual({ lat: 35.68, lng: 139.65 })
    expect(patchData.photo.downloadable).toBe(true)
    rev = patchData.catalog.revision

    // Create, update, and delete a temporary album
    const createAlbum = await request.post('/api/photos/admin/albums', {
      headers: { Origin: origin, Cookie: cookiePair },
      data: { expectedRevision: rev, title: 'Temp Album', access: 'public', published: false },
    })
    expect(createAlbum.status()).toBe(201)
    const albumData = await createAlbum.json()
    const tempAlbumId: string = albumData.album.id
    rev = albumData.catalog.revision

    const pubAlbum = await request.patch(`/api/photos/admin/albums/${tempAlbumId}`, {
      headers: { Origin: origin, Cookie: cookiePair },
      data: { expectedRevision: rev, published: true, photoIds: [uploadedId] },
    })
    expect(pubAlbum.status()).toBe(200)
    rev = (await pubAlbum.json()).catalog.revision

    // Publish & verify summary
    const pubRes = await request.post('/api/photos/admin/publish', {
      headers: { Origin: origin, Cookie: cookiePair },
      data: { expectedRevision: rev },
    })
    expect(pubRes.status()).toBe(200)
    const pubData = await pubRes.json()
    expect(pubData.catalog.hasUnpublishedChanges).toBe(false)
    expect(pubData.summary.publicPhotos).toBe(5)
    expect(pubData.summary.publicAlbums).toBe(3)

    // Clean up uploaded photo & temporary album and re-publish so other tests stay deterministic
    expect(
      (
        await request.delete(`/api/photos/admin/albums/${tempAlbumId}`, {
          headers: { Origin: origin, Cookie: cookiePair },
        })
      ).status()
    ).toBe(200)
    const delPhoto = await request.delete(`/api/photos/admin/photos/${uploadedId}`, {
      headers: { Origin: origin, Cookie: cookiePair },
    })
    expect(delPhoto.status()).toBe(200)
    rev = (await delPhoto.json()).catalog.revision

    expect(
      (
        await request.post('/api/photos/admin/publish', {
          headers: { Origin: origin, Cookie: cookiePair },
          data: { expectedRevision: rev },
        })
      ).status()
    ).toBe(200)

    // Logout clears session cookie
    const logout = await request.post('/api/photos/admin/logout', {
      headers: { Origin: origin, Cookie: cookiePair },
    })
    expect(logout.status()).toBe(200)
    expect(logout.headers()['set-cookie']).toContain('Max-Age=0')
  })
})
