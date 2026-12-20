import { describe, expect, it } from 'vitest'
import {
  isAlbumAccess,
  isHexId,
  isLinkKey,
  isPasswordHash,
  isPhotoVariant,
  isSafeMediaUrl,
  parseProtectedRelease,
  parsePublicCatalog,
  sanitizeCoordinates,
  sanitizeExif,
  sanitizeLocation,
  sanitizeTags,
  slugify,
} from '../../../lib/photos/validation'

const ID_A = 'a'.repeat(32)
const ID_B = 'b'.repeat(32)
const LINK_HASH = 'c'.repeat(64)
const PW_HASH = `scrypt$16384$8$5$${'1'.repeat(32)}$${'2'.repeat(64)}`

function validRawPhoto(overrides: Record<string, unknown> = {}) {
  return {
    id: ID_A,
    alt: 'Alt',
    caption: 'Caption',
    tags: ['japan'],
    uploadedAt: '2026-01-01T00:00:00.000Z',
    capturedDate: '2025-11-05',
    width: 1200,
    height: 800,
    exif: { camera: 'X-E5' },
    thumbnail: `/photos/media/${ID_A}/640.jpg`,
    src: `/photos/media/${ID_A}/2560.jpg`,
    ...overrides,
  }
}

describe('photos validation helpers', () => {
  it('validates IDs, link keys, password hashes, variants, and album access', () => {
    expect(isHexId(ID_A)).toBe(true)
    expect(isHexId('A'.repeat(32))).toBe(false)
    expect(isHexId('a'.repeat(31))).toBe(false)

    expect(isLinkKey(LINK_HASH)).toBe(true)
    expect(isLinkKey('c'.repeat(63))).toBe(false)

    expect(isPasswordHash(PW_HASH)).toBe(true)
    expect(isPasswordHash('scrypt$16384$8$1$short$short')).toBe(false)

    expect(isPhotoVariant('640.jpg')).toBe(true)
    expect(isPhotoVariant('video.mp4')).toBe(true)
    expect(isPhotoVariant('../640.jpg')).toBe(false)

    expect(isAlbumAccess('public')).toBe(true)
    expect(isAlbumAccess('link')).toBe(true)
    expect(isAlbumAccess('password')).toBe(true)
    expect(isAlbumAccess('private')).toBe(false)
  })

  it('sanitizes EXIF, location, coordinates, tags, slugs, and media URLs', () => {
    expect(
      sanitizeExif({
        camera: '  SONY ILCE-7M4  ',
        iso: '100',
        unknown: 'drop',
        lens: 'x'.repeat(301),
      })
    ).toEqual({ camera: 'SONY ILCE-7M4', iso: '100' })

    expect(sanitizeLocation('  Kyoto, Japan ')).toBe('Kyoto, Japan')
    expect(sanitizeLocation('   ')).toBeUndefined()
    expect(sanitizeLocation('a'.repeat(301))).toBeUndefined()

    expect(sanitizeCoordinates({ lat: 35.6762, lng: 139.6503 })).toEqual({
      lat: 35.68,
      lng: 139.65,
    })
    expect(sanitizeCoordinates({ lat: -37.8136, lng: 144.9631 })).toEqual({
      lat: -37.81,
      lng: 144.96,
    })
    expect(sanitizeCoordinates({ lat: 0, lng: 0 })).toBeUndefined()
    expect(sanitizeCoordinates({ lat: 91, lng: 0 })).toBeUndefined()
    expect(sanitizeCoordinates({ lat: 10, lng: Number.NaN })).toBeUndefined()

    expect(sanitizeTags(['Japan', ' japan ', '', 'Kyoto', 'KYOTO'])).toEqual([
      'Japan',
      'Kyoto',
    ])

    expect(slugify('  Nijō Castle 2025! ')).toBe('nijo-castle-2025')
    expect(slugify('a'.repeat(120)).length).toBe(80)

    expect(isSafeMediaUrl('/photos/media/abc/640.jpg')).toBe(true)
    expect(isSafeMediaUrl('/photos/../secret')).toBe(false)
    expect(isSafeMediaUrl('https://cdn.example.com/a.jpg')).toBe(true)
    expect(isSafeMediaUrl('http://cdn.example.com/a.jpg')).toBe(false)
    expect(isSafeMediaUrl('https://user:pass@cdn.example.com/a.jpg')).toBe(false)
  })

  it('parses valid public catalogs and drops invalid/unpublished/archived entries', () => {
    expect(parsePublicCatalog({ version: 2, photos: [], albums: [] })).toBeNull()
    expect(
      parsePublicCatalog({ version: 1, protectedRelease: 'bad', photos: [], albums: [] })
    ).toBeNull()

    const parsed = parsePublicCatalog({
      version: 1,
      publishedAt: '2026-01-02T00:00:00.000Z',
      protectedRelease: ID_B,
      photos: [
        validRawPhoto({
          downloadable: true,
          coordinates: { lat: 35.0, lng: 135.75 },
          fileCreatedAt: '2024-11-05T16:20:00+09:00',
          fileUpdatedAt: '2024-11-10T20:15:00',
        }),
        validRawPhoto({ id: ID_B, archived: true }),
        validRawPhoto({ id: 'd'.repeat(32), published: false }),
        validRawPhoto({ id: 'e'.repeat(32), kind: 'video', duration: 0 }),
      ],
      albums: [
        {
          id: ID_A,
          title: 'Japan',
          slug: 'japan',
          description: '',
          published: true,
          access: 'public',
          photoIds: [ID_A],
          coverId: ID_A,
        },
        {
          id: ID_B,
          title: 'Private',
          slug: 'private',
          description: '',
          published: true,
          access: 'link',
          photoIds: [],
          coverId: '',
        },
      ],
    })

    expect(parsed).not.toBeNull()
    expect(parsed?.photos).toHaveLength(1)
    expect(parsed?.photos[0].downloadable).toBe(true)
    expect(parsed?.photos[0].coordinates).toEqual({ lat: 35, lng: 135.75 })
    expect(parsed?.photos[0].fileCreatedAt).toBe('2024-11-05T16:20:00+09:00')
    expect(parsed?.photos[0].fileUpdatedAt).toBe('2024-11-10T20:15:00')
    expect(parsed?.albums).toHaveLength(1)
    expect(parsed?.albums[0].slug).toBe('japan')
    expect(parsed?.protectedRelease).toBe(ID_B)
  })

  it('strictly validates protected releases', () => {
    const baseRelease = {
      version: 1,
      albums: [
        {
          id: ID_A,
          title: 'Family',
          slug: 'family',
          description: '',
          published: true,
          access: 'link',
          photoIds: [ID_B],
          coverId: ID_B,
          accessVersion: ID_A,
          linkHash: LINK_HASH,
        },
      ],
      photos: [
        {
          id: ID_B,
          alt: 'Alt',
          caption: 'Cap',
          tags: [],
          uploadedAt: '2026-01-01T00:00:00.000Z',
          fileCreatedAt: '2025-12-01T08:00:00Z',
          fileUpdatedAt: '2025-12-02T09:30:00Z',
          capturedDate: '2025-12-01',
          width: 800,
          height: 600,
          exif: {},
          downloadable: true,
        },
      ],
    }

    const ok = parseProtectedRelease(baseRelease)
    expect(ok).not.toBeNull()
    expect(ok?.photos[0].downloadable).toBe(true)
    expect(ok?.photos[0].fileCreatedAt).toBe('2025-12-01T08:00:00Z')
    expect(ok?.photos[0].fileUpdatedAt).toBe('2025-12-02T09:30:00Z')

    // Non-boolean downloadable rejected
    expect(
      parseProtectedRelease({
        ...baseRelease,
        photos: [{ ...baseRelease.photos[0], downloadable: 'yes' }],
      })
    ).toBeNull()

    // Non-string fileCreatedAt rejected
    expect(
      parseProtectedRelease({
        ...baseRelease,
        photos: [{ ...baseRelease.photos[0], fileCreatedAt: 12345 }],
      })
    ).toBeNull()

    // Duplicate album IDs rejected
    expect(
      parseProtectedRelease({
        ...baseRelease,
        albums: [baseRelease.albums[0], baseRelease.albums[0]],
      })
    ).toBeNull()

    // Mismatched coverId rejected
    expect(
      parseProtectedRelease({
        ...baseRelease,
        albums: [{ ...baseRelease.albums[0], coverId: 'f'.repeat(32) }],
      })
    ).toBeNull()

    // Bad coordinates rejected
    expect(
      parseProtectedRelease({
        ...baseRelease,
        photos: [{ ...baseRelease.photos[0], coordinates: { lat: 0, lng: 0 } }],
      })
    ).toBeNull()
  })
})
