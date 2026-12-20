import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DELETE as deleteAlbum,
  PATCH as patchAlbum,
} from '../../../app/api/photos/admin/albums/[id]/route'
import { POST as createAlbum } from '../../../app/api/photos/admin/albums/route'
import { GET as getCatalog } from '../../../app/api/photos/admin/catalog/route'
import { PUT as putOrder } from '../../../app/api/photos/admin/order/route'
import {
  DELETE as deletePhoto,
  PATCH as patchPhoto,
} from '../../../app/api/photos/admin/photos/[id]/route'
import {
  DELETE as bulkDeletePhotos,
  PATCH as bulkPatchPhotos,
} from '../../../app/api/photos/admin/photos/bulk/route'
import { POST as publishRoute } from '../../../app/api/photos/admin/publish/route'
import { GET as getSession } from '../../../app/api/photos/admin/session/route'
import { POST as uploadPhoto } from '../../../app/api/photos/admin/upload/route'
import { POST as likePhoto } from '../../../app/photos/likes/[id]/route'
import { GET as getLikes } from '../../../app/photos/likes/route'
import { GET as getPublicMedia } from '../../../app/photos/media/[id]/[file]/route'
import { GET as getPrivateCatalog } from '../../../app/photos/private/[id]/catalog/route'
import { POST as privateLogin } from '../../../app/photos/private/[id]/login/route'
import { GET as getPrivateMedia } from '../../../app/photos/private/[id]/media/[photoId]/[file]/route'

const ORIGIN = 'http://localhost:3123'
const SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'

let dir = ''

function jsonReq(urlPath: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}${urlPath}`, {
    method,
    headers: {
      host: 'localhost:3123',
      origin: ORIGIN,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'photos-routes-test-'))
  vi.stubEnv('NODE_ENV', 'test')
  vi.stubEnv('PHOTOS_STORAGE', 'local')
  vi.stubEnv('PHOTOS_LOCAL_DIR', dir)
  vi.stubEnv('ALBUM_SESSION_SECRET', SECRET)
  vi.stubEnv('PHOTOS_ADMIN_PASSWORD_HASH', '')
  vi.stubEnv('PHOTOS_ADMIN_PASSWORD', '')
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '')
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '')
  vi.stubEnv('KV_REST_API_URL', '')
  vi.stubEnv('KV_REST_API_TOKEN', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('photo admin, public, likes, and private API routes', () => {
  it('runs full upload -> patch -> album -> publish -> like -> private unlock -> delete lifecycle', async () => {
    // Session open in local dev
    const sess = await (
      await getSession(new Request(`${ORIGIN}/api/photos/admin/session`, { headers: { host: 'localhost:3123' } }))
    ).json()
    expect(sess.authenticated).toBe(true)

    // Upload JPEG
    const jpeg = await sharp({
      create: { width: 320, height: 240, channels: 3, background: { r: 10, g: 120, b: 180 } },
    })
      .jpeg()
      .toBuffer()
    const form = new FormData()
    form.set('file', new File([new Uint8Array(jpeg)], 'shot.jpg', { type: 'image/jpeg' }))
    form.set('caption', 'Harbour')
    form.set('fileUpdatedAt', '2024-06-15T10:30:00.000Z')
    const upRes = await uploadPhoto(
      new Request(`${ORIGIN}/api/photos/admin/upload`, {
        method: 'POST',
        headers: { host: 'localhost:3123', origin: ORIGIN },
        body: form,
      })
    )
    expect(upRes.status).toBe(201)
    const upData = await upRes.json()
    const photoId: string = upData.photo.id
    expect(upData.photo.published).toBe(false)
    expect(upData.photo.downloadable).toBeUndefined()
    expect(upData.photo.fileUpdatedAt).toBe('2024-06-15T10:30:00.000Z')
    let rev: number = upData.catalog.revision

    // Validation failures on PATCH
    const badCoords = await patchPhoto(
      jsonReq(`/api/photos/admin/photos/${photoId}`, 'PATCH', {
        expectedRevision: rev,
        coordinates: { lat: 0, lng: 0 },
      }),
      { params: Promise.resolve({ id: photoId }) }
    )
    expect(badCoords.status).toBe(400)

    const badDl = await patchPhoto(
      jsonReq(`/api/photos/admin/photos/${photoId}`, 'PATCH', {
        expectedRevision: rev,
        downloadable: 'yes',
      }),
      { params: Promise.resolve({ id: photoId }) }
    )
    expect(badDl.status).toBe(400)

    // Stale revision -> 409
    const stale = await patchPhoto(
      jsonReq(`/api/photos/admin/photos/${photoId}`, 'PATCH', {
        expectedRevision: rev - 1,
        caption: 'Stale',
      }),
      { params: Promise.resolve({ id: photoId }) }
    )
    expect(stale.status).toBe(409)

    // Valid PATCH
    const patched = await (
      await patchPhoto(
        jsonReq(`/api/photos/admin/photos/${photoId}`, 'PATCH', {
          expectedRevision: rev,
          caption: 'Sydney Harbour',
          coordinates: { lat: -33.8568, lng: 151.2153 },
          downloadable: true,
          published: true,
        }),
        { params: Promise.resolve({ id: photoId }) }
      )
    ).json()
    expect(patched.photo.coordinates).toEqual({ lat: -33.86, lng: 151.22 })
    expect(patched.photo.downloadable).toBe(true)
    expect(patched.photo.updatedAt).toBeTruthy()
    expect(patched.photo.fileUpdatedAt).toBe('2024-06-15T10:30:00.000Z')
    rev = patched.catalog.revision

    // Create password-protected album & rotate password while keeping access: 'password'
    const albumRes = await createAlbum(
      jsonReq('/api/photos/admin/albums', 'POST', {
        expectedRevision: rev,
        title: 'VIP',
        access: 'password',
        password: 'pw-1',
        published: true,
        photoIds: [photoId],
      })
    )
    expect(albumRes.status).toBe(201)
    const albumData = await albumRes.json()
    const albumId: string = albumData.album.id
    rev = albumData.catalog.revision

    const rotRes = await patchAlbum(
      jsonReq(`/api/photos/admin/albums/${albumId}`, 'PATCH', {
        expectedRevision: rev,
        access: 'password',
        password: 'pw-2',
      }),
      { params: Promise.resolve({ id: albumId }) }
    )
    expect(rotRes.status).toBe(200)
    rev = (await rotRes.json()).catalog.revision

    // Order endpoint
    const ordRes = await putOrder(
      jsonReq('/api/photos/admin/order', 'PUT', {
        expectedRevision: rev,
        photoIds: [photoId],
      })
    )
    expect(ordRes.status).toBe(200)
    rev = (await ordRes.json()).catalog.revision

    // Publish
    const pubRes = await publishRoute(
      jsonReq('/api/photos/admin/publish', 'POST', { expectedRevision: rev })
    )
    expect(pubRes.status).toBe(200)
    const pubData = await pubRes.json()
    expect(pubData.summary).toMatchObject({
      publicPhotos: 1,
      publicAlbums: 0,
      protectedAlbums: 1,
    })
    expect(pubData.catalog.hasUnpublishedChanges).toBe(false)

    // Public media route serves 200
    const mediaRes = await getPublicMedia(
      new Request(`${ORIGIN}/photos/media/${photoId}/640.jpg`),
      { params: Promise.resolve({ id: photoId, file: '640.jpg' }) }
    )
    expect(mediaRes.status).toBe(200)

    // Likes: cross-origin 403, unknown 404, valid 200
    const badLike = await likePhoto(
      jsonReq(`/photos/likes/${photoId}`, 'POST', undefined, { origin: 'https://evil.example' }),
      { params: Promise.resolve({ id: photoId }) }
    )
    expect(badLike.status).toBe(403)

    const missLike = await likePhoto(jsonReq(`/photos/likes/${'0'.repeat(32)}`, 'POST'), {
      params: Promise.resolve({ id: '0'.repeat(32) }),
    })
    expect(missLike.status).toBe(404)

    const okLike = await likePhoto(jsonReq(`/photos/likes/${photoId}`, 'POST'), {
      params: Promise.resolve({ id: photoId }),
    })
    expect(okLike.status).toBe(200)
    expect(await okLike.json()).toEqual({ count: 1 })
    expect((await (await getLikes()).json()).counts[photoId]).toBe(1)

    // Private album: old password fails (401), rotated password succeeds (200)
    const oldPw = await privateLogin(
      jsonReq(`/photos/private/${albumId}/login`, 'POST', { password: 'pw-1' }, { 'x-real-ip': '198.51.100.9' }),
      { params: Promise.resolve({ id: albumId }) }
    )
    expect(oldPw.status).toBe(401)

    const newPw = await privateLogin(
      jsonReq(`/photos/private/${albumId}/login`, 'POST', { password: 'pw-2' }, { 'x-real-ip': '198.51.100.9' }),
      { params: Promise.resolve({ id: albumId }) }
    )
    expect(newPw.status).toBe(200)
    const cookie = newPw.headers.get('set-cookie')!.split(';')[0]

    const pcatRes = await getPrivateCatalog(
      new Request(`${ORIGIN}/photos/private/${albumId}/catalog`, {
        headers: { host: 'localhost:3123', cookie },
      }),
      { params: Promise.resolve({ id: albumId }) }
    )
    expect(pcatRes.status).toBe(200)
    const pcat = await pcatRes.json()
    expect(pcat.photos[0].downloadable).toBe(true)

    // Private media: 401 without cookie, 200 with cookie
    const noCookieMedia = await getPrivateMedia(
      new Request(`${ORIGIN}/photos/private/${albumId}/media/${photoId}/640.jpg`, {
        headers: { host: 'localhost:3123' },
      }),
      { params: Promise.resolve({ id: albumId, photoId, file: '640.jpg' }) }
    )
    expect(noCookieMedia.status).toBe(401)

    const okPrivMedia = await getPrivateMedia(
      new Request(`${ORIGIN}/photos/private/${albumId}/media/${photoId}/640.jpg`, {
        headers: { host: 'localhost:3123', cookie },
      }),
      { params: Promise.resolve({ id: albumId, photoId, file: '640.jpg' }) }
    )
    expect(okPrivMedia.status).toBe(200)

    // Delete photo removes it from album and photostream order
    const delPhotoRes = await deletePhoto(
      jsonReq(`/api/photos/admin/photos/${photoId}`, 'DELETE'),
      { params: Promise.resolve({ id: photoId }) }
    )
    expect(delPhotoRes.status).toBe(200)
    const catAfter = await (
      await getCatalog(new Request(`${ORIGIN}/api/photos/admin/catalog`, { headers: { host: 'localhost:3123' } }))
    ).json()
    expect(catAfter.photos).toHaveLength(0)
    expect(catAfter.albums[0].photoIds).toEqual([])
    expect(catAfter.photostreamOrder).toEqual([])

    const delAlbumRes = await deleteAlbum(
      jsonReq(`/api/photos/admin/albums/${albumId}`, 'DELETE'),
      { params: Promise.resolve({ id: albumId }) }
    )
    expect(delAlbumRes.status).toBe(200)
  })

  it('supports atomic bulk photo metadata edits, album membership updates, validation, and bulk delete', async () => {
    const jpeg = await sharp({
      create: { width: 200, height: 150, channels: 3, background: { r: 80, g: 100, b: 140 } },
    })
      .jpeg()
      .toBuffer()

    const uploadOne = async (name: string, tags: string) => {
      const form = new FormData()
      form.set('file', new File([new Uint8Array(jpeg)], name, { type: 'image/jpeg' }))
      form.set('tags', tags)
      const res = await uploadPhoto(
        new Request(`${ORIGIN}/api/photos/admin/upload`, {
          method: 'POST',
          headers: { host: 'localhost:3123', origin: ORIGIN },
          body: form,
        })
      )
      expect(res.status).toBe(201)
      return res.json()
    }

    const u1 = await uploadOne('one.jpg', 'street, japan')
    const u2 = await uploadOne('two.jpg', 'portrait')
    const id1: string = u1.photo.id
    const id2: string = u2.photo.id
    let rev: number = u2.catalog.revision

    // Give photo 1 an existing EXIF ISO so we can verify partial EXIF merge preserves it
    const seedExif = await patchPhoto(
      jsonReq(`/api/photos/admin/photos/${id1}`, 'PATCH', {
        expectedRevision: rev,
        exif: { iso: '400', make: 'SONY' },
      }),
      { params: Promise.resolve({ id: id1 }) }
    )
    expect(seedExif.status).toBe(200)
    rev = (await seedExif.json()).catalog.revision

    const albRes = await createAlbum(
      jsonReq('/api/photos/admin/albums', 'POST', {
        expectedRevision: rev,
        title: 'Kyoto',
        access: 'public',
        published: true,
        photoIds: [id1],
        coverId: id1,
      })
    )
    expect(albRes.status).toBe(201)
    const albData = await albRes.json()
    const albumId: string = albData.album.id
    rev = albData.catalog.revision

    // Validation failures (400 / 404 / 409) leave catalog untouched
    expect(
      (await bulkPatchPhotos(jsonReq('/api/photos/admin/photos/bulk', 'PATCH', { photoIds: [] })))
        .status
    ).toBe(400)
    expect(
      (
        await bulkPatchPhotos(
          jsonReq('/api/photos/admin/photos/bulk', 'PATCH', {
            expectedRevision: rev,
            photoIds: [id1, id2],
          })
        )
      ).status
    ).toBe(400)
    expect(
      (
        await bulkPatchPhotos(
          jsonReq('/api/photos/admin/photos/bulk', 'PATCH', {
            expectedRevision: rev,
            photoIds: [id1],
            addAlbumIds: [albumId],
            removeAlbumIds: [albumId],
          })
        )
      ).status
    ).toBe(400)
    expect(
      (
        await bulkPatchPhotos(
          jsonReq('/api/photos/admin/photos/bulk', 'PATCH', {
            expectedRevision: rev,
            photoIds: [id1],
            tags: ['a'],
            addTags: ['b'],
          })
        )
      ).status
    ).toBe(400)
    expect(
      (
        await bulkPatchPhotos(
          jsonReq('/api/photos/admin/photos/bulk', 'PATCH', {
            expectedRevision: rev,
            photoIds: [id1],
            exif: { bogus: 'nope' },
          })
        )
      ).status
    ).toBe(400)
    expect(
      (
        await bulkPatchPhotos(
          jsonReq('/api/photos/admin/photos/bulk', 'PATCH', {
            expectedRevision: rev,
            photoIds: ['0'.repeat(32)],
            downloadable: true,
          })
        )
      ).status
    ).toBe(404)
    expect(
      (
        await bulkPatchPhotos(
          jsonReq('/api/photos/admin/photos/bulk', 'PATCH', {
            expectedRevision: rev - 1,
            photoIds: [id1, id2],
            downloadable: true,
          })
        )
      ).status
    ).toBe(409)

    // Bulk update: downloads, publish, add album, add tags, set location/coords/date, partial EXIF merge
    const bulk1Res = await bulkPatchPhotos(
      jsonReq('/api/photos/admin/photos/bulk', 'PATCH', {
        expectedRevision: rev,
        photoIds: [id1, id2],
        published: true,
        downloadable: true,
        addAlbumIds: [albumId],
        addTags: ['Japan', 'autumn'],
        location: 'Kyoto, Japan',
        coordinates: { lat: 34.9949, lng: 135.785 },
        capturedDate: '2024-11-05',
        exif: { lens: 'FE 20-70mm F4 G' },
      })
    )
    expect(bulk1Res.status).toBe(200)
    const bulk1 = await bulk1Res.json()
    expect(bulk1.updatedCount).toBe(2)
    rev = bulk1.catalog.revision

    const p1 = bulk1.catalog.photos.find((p: { id: string }) => p.id === id1)
    const p2 = bulk1.catalog.photos.find((p: { id: string }) => p.id === id2)
    expect(p1.published).toBe(true)
    expect(p2.published).toBe(true)
    expect(p1.downloadable).toBe(true)
    expect(p2.downloadable).toBe(true)
    expect(p1.tags).toEqual(['street', 'japan', 'autumn'])
    expect(p2.tags).toEqual(['portrait', 'Japan', 'autumn'])
    expect(p1.location).toBe('Kyoto, Japan')
    expect(p2.coordinates).toEqual({ lat: 34.99, lng: 135.79 })
    expect(p1.capturedDate).toBe('2024-11-05')
    // Partial EXIF merge kept photo 1's existing ISO and make while setting lens on both
    expect(p1.exif).toEqual({ iso: '400', make: 'SONY', lens: 'FE 20-70mm F4 G' })
    expect(p2.exif).toEqual({ lens: 'FE 20-70mm F4 G' })
    expect(bulk1.catalog.albums[0].photoIds).toEqual([id1, id2])

    // Second bulk update: remove album (clears coverId), remove tag case-insensitively, clear EXIF lens & location
    const bulk2Res = await bulkPatchPhotos(
      jsonReq('/api/photos/admin/photos/bulk', 'PATCH', {
        expectedRevision: rev,
        photoIds: [id1, id2],
        downloadable: false,
        removeAlbumIds: [albumId],
        removeTags: ['AUTUMN'],
        location: null,
        coordinates: null,
        exif: { lens: null },
      })
    )
    expect(bulk2Res.status).toBe(200)
    const bulk2 = await bulk2Res.json()
    rev = bulk2.catalog.revision
    const p1After = bulk2.catalog.photos.find((p: { id: string }) => p.id === id1)
    expect(p1After.downloadable).toBeUndefined()
    expect(p1After.location).toBeUndefined()
    expect(p1After.coordinates).toBeUndefined()
    expect(p1After.tags).toEqual(['street', 'japan'])
    expect(p1After.exif).toEqual({ iso: '400', make: 'SONY' })
    expect(bulk2.catalog.albums[0].photoIds).toEqual([])
    expect(bulk2.catalog.albums[0].coverId).toBe('')

    // Bulk delete removes both photos atomically
    const badDel = await bulkDeletePhotos(
      jsonReq('/api/photos/admin/photos/bulk', 'DELETE', {
        expectedRevision: rev - 1,
        photoIds: [id1, id2],
      })
    )
    expect(badDel.status).toBe(409)

    const delRes = await bulkDeletePhotos(
      jsonReq('/api/photos/admin/photos/bulk', 'DELETE', {
        expectedRevision: rev,
        photoIds: [id1, id2],
      })
    )
    expect(delRes.status).toBe(200)
    const delData = await delRes.json()
    expect(delData.deletedCount).toBe(2)
    expect(delData.catalog.photos).toHaveLength(0)
  })
})
