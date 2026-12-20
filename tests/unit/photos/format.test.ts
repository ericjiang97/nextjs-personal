import { describe, expect, it } from 'vitest'
import {
  buildDownloadFilename,
  buildImageSrcSet,
  formatAlbumDateRange,
  formatCameraName,
  formatCaptureDate,
  formatCoordinates,
  formatDuration,
  formatPhotoTimestamp,
  getDownloadUrl,
  getMapUrl,
  getMediumUrl,
} from '../../../lib/photos/format'
import type { PublishedPhoto } from '../../../lib/photos/types'

function makePhoto(overrides: Partial<PublishedPhoto> = {}): PublishedPhoto {
  return {
    id: 'abcdef0123456789abcdef0123456789',
    alt: 'Alt text',
    caption: 'Autumn in Nijō Castle',
    tags: [],
    uploadedAt: '2026-01-15T12:00:00.000Z',
    capturedDate: '2024-11-06',
    width: 1600,
    height: 1200,
    exif: {},
    thumbnail: '/photos/media/abcdef0123456789abcdef0123456789/640.jpg',
    src: '/photos/media/abcdef0123456789abcdef0123456789/2560.jpg',
    ...overrides,
  }
}

describe('photos format helpers', () => {
  it('formats durations and dates cleanly', () => {
    expect(formatDuration(0)).toBe('0:00')
    expect(formatDuration(65.9)).toBe('1:05')
    expect(formatDuration(-5)).toBe('0:00')
    expect(formatDuration(undefined)).toBe('0:00')

    expect(formatCaptureDate('2024-11-06')).toBe('Nov 6, 2024')
    expect(formatCaptureDate('')).toBe('')
    expect(formatCaptureDate('not-a-date')).toBe('not-a-date')

    expect(formatPhotoTimestamp('')).toBe('')
    expect(formatPhotoTimestamp('invalid')).toBe('')
    expect(formatPhotoTimestamp('2026-01-15T12:00:00.000Z')).toMatch(/2026/)
    expect(formatPhotoTimestamp('2024-11-05T16:20:00')).toBe('Nov 5, 2024, 4:20 PM')
  })

  it('formats album date ranges', () => {
    expect(formatAlbumDateRange([])).toBe('')
    expect(formatAlbumDateRange([makePhoto({ capturedDate: '' })])).toBe('')
    expect(formatAlbumDateRange([makePhoto({ capturedDate: '2024-11-06' })])).toBe('Nov 2024')
    expect(
      formatAlbumDateRange([
        makePhoto({ capturedDate: '2024-11-06' }),
        makePhoto({ capturedDate: '2024-11-28' }),
      ])
    ).toBe('Nov 2024')
    expect(
      formatAlbumDateRange([
        makePhoto({ capturedDate: '2024-11-06' }),
        makePhoto({ capturedDate: '2025-02-01' }),
      ])
    ).toBe('Nov 2024 – Feb 2025')
  })

  it('formats coordinates, OSM map URLs, and camera names', () => {
    expect(formatCoordinates(undefined)).toBe('')
    expect(formatCoordinates({ lat: 34.985, lng: 135.785 })).toBe('34.99° N, 135.79° E')
    expect(formatCoordinates({ lat: -37.81, lng: -122.42 })).toBe('37.81° S, 122.42° W')
    expect(getMapUrl({ lat: 34.985, lng: 135.785 })).toBe(
      'https://www.openstreetmap.org/?mlat=34.99&mlon=135.79#map=12/34.99/135.79'
    )

    expect(formatCameraName({})).toBe('')
    expect(formatCameraName({ make: 'SONY', camera: 'ILCE-7M4' })).toBe('SONY ILCE-7M4')
    expect(formatCameraName({ make: 'FUJIFILM', camera: 'Fujifilm X-E5' })).toBe('Fujifilm X-E5')
  })

  it('builds srcSet, medium URLs, download filenames, and download URLs', () => {
    const photo = makePhoto()
    expect(getMediumUrl(photo)).toBe(
      '/photos/media/abcdef0123456789abcdef0123456789/1280.jpg'
    )
    expect(buildImageSrcSet(photo)).toContain('640w')
    expect(buildImageSrcSet(photo)).toContain('1280w')
    expect(buildImageSrcSet(photo)).toContain('2560w')

    const video = makePhoto({ kind: 'video', src: '/photos/media/id/video.mp4' })
    expect(buildImageSrcSet(video)).toBeUndefined()
    expect(getMediumUrl(video)).toBe(video.thumbnail)

    expect(buildDownloadFilename(photo)).toBe('2024-11-06-autumn-in-nijo-castle.jpg')
    expect(buildDownloadFilename(makePhoto({ caption: '', alt: '' }))).toBe(
      '2024-11-06-photo-abcdef01.jpg'
    )
    expect(
      buildDownloadFilename(makePhoto({ caption: '', alt: '', capturedDate: '', kind: 'video' }))
    ).toBe('photo-abcdef01.mp4')

    expect(
      getDownloadUrl(
        makePhoto({
          src: 'https://abc123.public.blob.vercel-storage.com/photos/id/2560.jpg',
        })
      )
    ).toBe('https://abc123.public.blob.vercel-storage.com/photos/id/2560.jpg?download=1')
    expect(getDownloadUrl(photo)).toBe(photo.src)
    expect(getDownloadUrl(makePhoto({ src: 'https://other.example/a.jpg' }))).toBe(
      'https://other.example/a.jpg'
    )
  })
})
