import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPublicCatalog, toClientPublicCatalog } from '../../../lib/photos/catalog'
import { getAllLikes, incrementLike, isLikesEnabled } from '../../../lib/photos/likes'
import { serveImageResponse, serveVideoResponse } from '../../../lib/photos/media-response'
import { getPhotoStorage } from '../../../lib/photos/storage'

let dir = ''

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'photos-storage-test-'))
  vi.stubEnv('PHOTOS_STORAGE', 'local')
  vi.stubEnv('PHOTOS_LOCAL_DIR', dir)
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '')
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '')
  vi.stubEnv('KV_REST_API_URL', '')
  vi.stubEnv('KV_REST_API_TOKEN', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('local photo storage, catalog, likes, and media responses', () => {
  it('reads, writes, streams byte ranges, heads, deletes, and rejects traversal', async () => {
    const storage = getPhotoStorage()
    expect(storage.mode).toBe('local')

    await expect(storage.readText('public', '../escape.txt')).rejects.toThrow(/Invalid/)
    expect(await storage.readText('public', 'missing.json')).toBeNull()

    await storage.writeJson('public', 'hello.json', { ok: true })
    expect(JSON.parse((await storage.readText('public', 'hello.json'))!)).toEqual({ ok: true })

    const buf = Buffer.from('0123456789abcdef')
    await storage.writeBuffer('private', 'photos/test/video.mp4', buf, {
      contentType: 'video/mp4',
    })
    const meta = await storage.head('private', 'photos/test/video.mp4')
    expect(meta?.size).toBe(16)

    const partial = await storage.openStream('private', 'photos/test/video.mp4', {
      start: 4,
      end: 7,
    })
    expect(partial?.contentRange).toBe('bytes 4-7/16')
    expect(await new Response(partial?.stream).text()).toBe('4567')

    await storage.deleteObject('public', 'hello.json')
    expect(await storage.head('public', 'hello.json')).toBeNull()
  })

  it('falls back to unconfigured mode in production when no env vars are set', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('PHOTOS_STORAGE', '')
    vi.stubEnv('PHOTOS_PUBLIC_BLOB_TOKEN', '')
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', '')
    vi.stubEnv('PHOTOS_PUBLIC_BLOB_URL', '')
    vi.stubEnv('PHOTOS_PRIVATE_BLOB_TOKEN', '')
    expect(getPhotoStorage().mode).toBe('unconfigured')
    expect(isLikesEnabled()).toBe(false)
  })

  it('loads public catalog, handles malformed JSON, and strips protectedRelease', async () => {
    const storage = getPhotoStorage()
    const empty = await loadPublicCatalog()
    expect(empty.error).toBe(false)
    expect(empty.catalog.photos).toEqual([])

    const id = 'a'.repeat(32)
    await storage.writeJson('public', 'index.json', {
      version: 1,
      publishedAt: '2026-01-01T00:00:00.000Z',
      protectedRelease: id,
      photos: [],
      albums: [],
    })
    const loaded = await loadPublicCatalog()
    expect(loaded.error).toBe(false)
    expect(loaded.catalog.protectedRelease).toBe(id)
    expect(toClientPublicCatalog(loaded.catalog).protectedRelease).toBeUndefined()

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await storage.writeBuffer('public', 'index.json', Buffer.from('{bad'), {
      contentType: 'application/json',
    })
    const bad = await loadPublicCatalog()
    expect(bad.error).toBe(true)
    expect(errSpy).toHaveBeenCalled()
  })

  it('persists and serializes local likes, and parses Upstash Redis REST responses', async () => {
    const id = 'b'.repeat(32)
    expect(isLikesEnabled()).toBe(true)
    expect(await getAllLikes()).toEqual({ enabled: true, counts: {} })

    const results = await Promise.all([incrementLike(id), incrementLike(id), incrementLike(id)])
    expect(results).toEqual([1, 2, 3])
    expect((await getAllLikes()).counts[id]).toBe(3)

    // Redis REST array response
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example/')
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'tok')
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ result: [id, '7', 'zero', '0'] }),
    } as Response)
    expect(await getAllLikes()).toEqual({ enabled: true, counts: { [id]: 7 } })
  })

  it('serves image and video responses with HEAD, 200, 206, 416, and 404', async () => {
    const storage = getPhotoStorage()
    await storage.writeBuffer('public', 'img.jpg', Buffer.from([1, 2, 3, 4]), {
      contentType: 'image/jpeg',
    })
    await storage.writeBuffer('public', 'clip.mp4', Buffer.from('abcdefghij'), {
      contentType: 'video/mp4',
    })

    const imgGet = await serveImageResponse(
      new Request('http://localhost/img.jpg'),
      storage,
      'public',
      'img.jpg',
      { 'X-Test': '1' },
      404
    )
    expect(imgGet.status).toBe(200)
    expect(imgGet.headers.get('content-type')).toBe('image/jpeg')

    const imgHead = await serveImageResponse(
      new Request('http://localhost/img.jpg', { method: 'HEAD' }),
      storage,
      'public',
      'img.jpg',
      {},
      404
    )
    expect(imgHead.status).toBe(200)

    const imgMiss = await serveImageResponse(
      new Request('http://localhost/nope.jpg'),
      storage,
      'public',
      'nope.jpg',
      {},
      404
    )
    expect(imgMiss.status).toBe(404)

    const vidPartial = await serveVideoResponse(
      new Request('http://localhost/clip.mp4', { headers: { range: 'bytes=2-5' } }),
      storage,
      'public',
      'clip.mp4',
      {},
      404
    )
    expect(vidPartial.status).toBe(206)
    expect(vidPartial.headers.get('content-range')).toBe('bytes 2-5/10')
    expect(await vidPartial.text()).toBe('cdef')

    const vidBadRange = await serveVideoResponse(
      new Request('http://localhost/clip.mp4', { headers: { range: 'bytes=99-120' } }),
      storage,
      'public',
      'clip.mp4',
      {},
      404
    )
    expect(vidBadRange.status).toBe(416)
  })
})
