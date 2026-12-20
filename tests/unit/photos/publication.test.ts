import { describe, expect, it } from 'vitest'
import {
  buildPublication,
  isAlbumProtected,
  orderPhotostream,
} from '../../../lib/photos/publication'
import type { PhotoRecord, WorkingCatalog } from '../../../lib/photos/types'

const P1 = '1'.repeat(32)
const P2 = '2'.repeat(32)
const P3 = '3'.repeat(32)
const P4 = '4'.repeat(32)
const P5 = '5'.repeat(32)
const A_PUB = 'a'.repeat(32)
const A_DRAFT = 'b'.repeat(32)
const A_LINK = 'c'.repeat(32)
const RELEASE_ID = 'f'.repeat(32)

function photo(id: string, overrides: Partial<PhotoRecord> = {}): PhotoRecord {
  return {
    id,
    alt: `alt-${id.slice(0, 4)}`,
    caption: `cap-${id.slice(0, 4)}`,
    tags: [],
    published: false,
    uploadedAt: '2026-01-01T00:00:00.000Z',
    capturedDate: '2025-10-01',
    width: 1000,
    height: 800,
    exif: {},
    ...overrides,
  }
}

describe('photos publication compiler', () => {
  it('orders photostream with unlisted items newest-first before explicit pinned order', () => {
    const oldest = photo(P1, { uploadedAt: '2026-01-01T00:00:00.000Z', published: true })
    const middle = photo(P2, { uploadedAt: '2026-01-05T00:00:00.000Z', published: true })
    const newest = photo(P3, { uploadedAt: '2026-01-10T00:00:00.000Z', published: true })

    expect(orderPhotostream([oldest, newest, middle]).map((p) => p.id)).toEqual([P3, P2, P1])
    expect(
      orderPhotostream([oldest, newest, middle], [P1, P1, '9'.repeat(32), P3]).map((p) => p.id)
    ).toEqual([P2, P1, P3])
  })

  it('compiles public catalog and isolated protected release without leaking private items', () => {
    const working: WorkingCatalog = {
      version: 1,
      revision: 3,
      photos: [
        photo(P1, {
          published: true,
          downloadable: true,
          coordinates: { lat: 35.681, lng: 139.767 },
          updatedAt: '2026-01-02T00:00:00.000Z',
          fileCreatedAt: '2025-10-01T08:00:00+09:00',
          fileUpdatedAt: '2025-10-02T09:15:00+09:00',
        }),
        // Draft photo promoted by membership in published public album
        photo(P2, { published: false }),
        // Archived photo must be excluded everywhere
        photo(P3, { published: true, archived: true }),
        // Private-only photo must never appear in index.json
        photo(P4, { published: false, downloadable: true }),
        // Standalone draft excluded everywhere
        photo(P5, { published: false }),
      ],
      albums: [
        {
          id: A_PUB,
          title: 'Public',
          slug: 'public',
          description: '',
          published: true,
          access: 'public',
          photoIds: [P1, P2, P3],
          coverId: P3, // archived -> cleared
        },
        {
          id: A_DRAFT,
          title: 'Draft',
          slug: 'draft',
          description: '',
          published: false,
          access: 'public',
          photoIds: [P5],
          coverId: P5,
        },
        {
          id: A_LINK,
          title: 'Secret',
          slug: 'secret',
          description: '',
          published: true,
          access: 'link',
          photoIds: [P1, P4],
          coverId: P4,
          accessVersion: 'd'.repeat(32),
          linkHash: 'e'.repeat(64),
        },
      ],
    }

    expect(isAlbumProtected(working.albums[0])).toBe(false)
    expect(isAlbumProtected(working.albums[2])).toBe(true)

    const plan = buildPublication(working, {
      nowIso: '2026-02-01T00:00:00.000Z',
      releaseId: RELEASE_ID,
      publicMediaUrl: (id, variant) => `https://cdn.example/photos/${id}/${variant}`,
    })

    expect(plan.publicPhotoIds.sort()).toEqual([P1, P2])
    expect(plan.protectedPhotoIds.sort()).toEqual([P1, P4])
    expect(plan.publicCatalog.albums).toHaveLength(1)
    expect(plan.publicCatalog.albums[0].photoIds).toEqual([P1, P2])
    expect(plan.publicCatalog.albums[0].coverId).toBe('')
    expect(plan.publicCatalog.protectedRelease).toBe(RELEASE_ID)

    const pubP1 = plan.publicCatalog.photos.find((p) => p.id === P1)
    expect(pubP1?.downloadable).toBe(true)
    expect(pubP1?.coordinates).toEqual({ lat: 35.68, lng: 139.77 })
    expect(pubP1?.updatedAt).toBe('2026-01-02T00:00:00.000Z')
    expect(pubP1?.fileCreatedAt).toBe('2025-10-01T08:00:00+09:00')
    expect(pubP1?.fileUpdatedAt).toBe('2025-10-02T09:15:00+09:00')
    expect(plan.publicCatalog.photos.find((p) => p.id === P2)?.downloadable).toBeUndefined()

    expect(plan.protectedRelease?.albums).toHaveLength(1)
    expect(plan.protectedRelease?.photos.find((p) => p.id === P4)?.downloadable).toBe(true)
    expect(plan.protectedRelease?.photos.find((p) => p.id === P1)?.fileCreatedAt).toBe(
      '2025-10-01T08:00:00+09:00'
    )
  })

  it('throws when a published protected album lacks required auth metadata', () => {
    const base: WorkingCatalog = {
      version: 1,
      revision: 1,
      photos: [],
      albums: [
        {
          id: A_LINK,
          title: 'Broken',
          slug: 'broken',
          description: '',
          published: true,
          access: 'password',
          photoIds: [],
          coverId: '',
          accessVersion: 'd'.repeat(32),
        },
      ],
    }

    expect(() =>
      buildPublication(base, {
        nowIso: '2026-02-01T00:00:00.000Z',
        releaseId: RELEASE_ID,
        publicMediaUrl: (id, v) => `/photos/media/${id}/${v}`,
      })
    ).toThrow(/passwordHash/)
  })
})
