import { afterEach, describe, expect, it } from 'vitest'
import { signSessionToken } from '../../../lib/photos/crypto'
import {
  buildPrivateCatalog,
  extractSingleCookie,
  getEffectiveOrigin,
  isAuthorizedCookieHeader,
  parseSingleByteRange,
  readLoginCredential,
  requireSameOrigin,
  requireSecureTransport,
} from '../../../lib/photos/private-access'

const SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const ALBUM_ID = 'a'.repeat(32)
const VERSION = 'b'.repeat(32)
const PHOTO_ID = 'c'.repeat(32)

const origSecret = process.env.ALBUM_SESSION_SECRET

afterEach(() => {
  if (origSecret === undefined) delete process.env.ALBUM_SESSION_SECRET
  else process.env.ALBUM_SESSION_SECRET = origSecret
})

describe('private-access helpers', () => {
  it('computes effective origin and enforces HTTPS / loopback and same-origin', () => {
    const req = new Request('http://127.0.0.1:3000/photos/private/x/login', {
      headers: {
        host: 'ericjiang.dev',
        'x-forwarded-proto': 'https',
        origin: 'https://ericjiang.dev',
      },
    })
    const eff = getEffectiveOrigin(req)
    expect(eff.origin).toBe('https://ericjiang.dev')
    expect(eff.isHttps).toBe(true)
    expect(requireSecureTransport(req).isHttps).toBe(true)
    expect(requireSameOrigin(req, { requireOriginHeader: true }).origin).toBe(
      'https://ericjiang.dev'
    )

    // Cross-origin rejected
    const badOrigin = new Request('https://ericjiang.dev/x', {
      headers: { origin: 'https://evil.example' },
    })
    expect(() => requireSameOrigin(badOrigin)).toThrow()

    // Missing origin rejected when required
    const noOrigin = new Request('https://ericjiang.dev/x')
    expect(() => requireSameOrigin(noOrigin, { requireOriginHeader: true })).toThrow()

    // sec-fetch-site cross-site rejected
    const crossSite = new Request('https://ericjiang.dev/x', {
      headers: { 'sec-fetch-site': 'cross-site' },
    })
    expect(() => requireSameOrigin(crossSite)).toThrow()
  })

  it('extracts a single cookie and rejects duplicates', () => {
    expect(extractSingleCookie('a=1; b=2', 'b')).toBe('2')
    expect(extractSingleCookie('a=1; a=2', 'a')).toBeNull()
    expect(extractSingleCookie(null, 'a')).toBeNull()
  })

  it('verifies authorization cookie headers using ALBUM_SESSION_SECRET', () => {
    process.env.ALBUM_SESSION_SECRET = SECRET
    const now = 1_700_000_000
    const token = signSessionToken(SECRET, ALBUM_ID, VERSION, now)
    const album = {
      id: ALBUM_ID,
      title: 'Priv',
      slug: 'priv',
      description: '',
      published: true as const,
      access: 'link' as const,
      photoIds: [],
      coverId: '',
      accessVersion: VERSION,
    }
    expect(
      isAuthorizedCookieHeader(`__Secure-photo_album_${ALBUM_ID}=${token}`, album, {
        secure: true,
        nowSeconds: now,
      })
    ).toBe(true)
    expect(
      isAuthorizedCookieHeader(
        `__Secure-photo_album_${ALBUM_ID}=${token}; __Secure-photo_album_${ALBUM_ID}=${token}`,
        album,
        { secure: true, nowSeconds: now }
      )
    ).toBe(false)
    expect(
      isAuthorizedCookieHeader(`photo_album_${ALBUM_ID}=${token}`, album, {
        secure: true,
        nowSeconds: now,
      })
    ).toBe(false)
  })

  it('reads login credentials strictly without trimming passwords', async () => {
    const pwReq = new Request('https://ericjiang.dev/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: '  exact  ' }),
    })
    expect(await readLoginCredential(pwReq, 'password')).toBe('  exact  ')

    const badType = new Request('https://ericjiang.dev/login', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'hi',
    })
    await expect(readLoginCredential(badType, 'password')).rejects.toMatchObject({ status: 415 })

    const badLink = new Request('https://ericjiang.dev/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'not-64-hex' }),
    })
    await expect(readLoginCredential(badLink, 'link')).rejects.toMatchObject({ status: 400 })
  })

  it('whitelists private catalog fields and rewrites media URLs', () => {
    const cat = buildPrivateCatalog(
      {
        id: ALBUM_ID,
        title: 'Secret',
        slug: 'secret',
        description: 'Desc',
        published: true,
        access: 'link',
        photoIds: [PHOTO_ID],
        coverId: PHOTO_ID,
        accessVersion: VERSION,
        linkHash: 'd'.repeat(64),
      },
      {
        version: 1,
        albums: [],
        photos: [
          {
            id: PHOTO_ID,
            alt: 'Alt',
            caption: 'Cap',
            tags: ['t'],
            uploadedAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-02T00:00:00.000Z',
            fileCreatedAt: '2025-12-01T08:00:00Z',
            fileUpdatedAt: '2025-12-02T09:00:00Z',
            capturedDate: '2025-12-01',
            width: 800,
            height: 600,
            exif: { camera: 'X-E5' },
            downloadable: true,
            coordinates: { lat: 35.68, lng: 139.65 },
          },
        ],
      }
    )

    expect(cat.photos[0].thumbnail).toBe(`/photos/private/${ALBUM_ID}/media/${PHOTO_ID}/640.jpg`)
    expect(cat.photos[0].medium).toBe(`/photos/private/${ALBUM_ID}/media/${PHOTO_ID}/1280.jpg`)
    expect(cat.photos[0].src).toBe(`/photos/private/${ALBUM_ID}/media/${PHOTO_ID}/2560.jpg`)
    expect(cat.photos[0].downloadable).toBe(true)
    expect(cat.photos[0].coordinates).toEqual({ lat: 35.68, lng: 139.65 })
    expect(cat.photos[0].fileCreatedAt).toBe('2025-12-01T08:00:00Z')
    expect(cat.photos[0].fileUpdatedAt).toBe('2025-12-02T09:00:00Z')
    expect('linkHash' in cat.albums[0]).toBe(false)
    expect('accessVersion' in cat.albums[0]).toBe(false)
  })

  it('parses single HTTP byte ranges and rejects multi-range or invalid ranges', () => {
    expect(parseSingleByteRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 })
    expect(parseSingleByteRange('bytes=50-', 100)).toEqual({ start: 50, end: 99 })
    expect(parseSingleByteRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 })
    expect(parseSingleByteRange('bytes=-500', 100)).toEqual({ start: 0, end: 99 })
    expect(parseSingleByteRange('bytes=0-5, 10-15', 100)).toBeNull()
    expect(parseSingleByteRange('bytes=100-120', 100)).toBeNull()
    expect(parseSingleByteRange('bytes=20-10', 100)).toBeNull()
    expect(parseSingleByteRange('bytes=-0', 100)).toBeNull()
  })
})
