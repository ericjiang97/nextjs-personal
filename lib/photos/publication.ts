import type {
  AlbumRecord,
  PhotoRecord,
  ProtectedAlbumRecord,
  ProtectedPhotoRecord,
  ProtectedRelease,
  PublicCatalog,
  PublishedAlbum,
  PublishedPhoto,
  WorkingCatalog,
} from './types'
import {
  sanitizeCoordinates,
  sanitizeExif,
  sanitizeLocation,
  sanitizeTags,
} from './validation'

export interface PublicationPlan {
  publicCatalog: PublicCatalog
  protectedRelease: ProtectedRelease | null
  releaseId: string | null
  publicPhotoIds: string[]
  protectedPhotoIds: string[]
}

function sortByUploadDesc(a: PhotoRecord, b: PhotoRecord): number {
  const ta = Date.parse(a.uploadedAt) || 0
  const tb = Date.parse(b.uploadedAt) || 0
  if (tb !== ta) return tb - ta
  return b.id.localeCompare(a.id)
}

/**
 * Computes deterministic photostream order:
 * - Photos not in `photostreamOrder` appear first, newest upload first.
 * - Listed photos follow in their explicit order.
 * - Archived/unpublished/missing IDs are ignored.
 */
export function orderPhotostream(
  publicPhotos: PhotoRecord[],
  photostreamOrder?: string[]
): PhotoRecord[] {
  if (!photostreamOrder || photostreamOrder.length === 0) {
    return [...publicPhotos].sort(sortByUploadDesc)
  }
  const byId = new Map(publicPhotos.map((p) => [p.id, p]))
  const orderedSet = new Set(photostreamOrder)
  const unlisted = publicPhotos
    .filter((p) => !orderedSet.has(p.id))
    .sort(sortByUploadDesc)
  const listed: PhotoRecord[] = []
  const seen = new Set<string>()
  for (const id of photostreamOrder) {
    if (seen.has(id)) continue
    seen.add(id)
    const photo = byId.get(id)
    if (photo) listed.push(photo)
  }
  return [...unlisted, ...listed]
}

export function isAlbumProtected(
  album: AlbumRecord
): album is AlbumRecord & { access: 'link' | 'password' } {
  return album.access === 'link' || album.access === 'password'
}

function toBasePhoto(photo: PhotoRecord): ProtectedPhotoRecord {
  const record: ProtectedPhotoRecord = {
    id: photo.id,
    alt: photo.alt || '',
    caption: photo.caption || '',
    tags: sanitizeTags(photo.tags),
    uploadedAt: photo.uploadedAt,
    capturedDate: photo.capturedDate || '',
    width: photo.width,
    height: photo.height,
    exif: sanitizeExif(photo.exif),
  }
  if (photo.updatedAt) record.updatedAt = photo.updatedAt
  if (photo.fileCreatedAt) record.fileCreatedAt = photo.fileCreatedAt
  if (photo.fileUpdatedAt) record.fileUpdatedAt = photo.fileUpdatedAt
  const location = sanitizeLocation(photo.location)
  if (location) record.location = location
  const coordinates = sanitizeCoordinates(photo.coordinates)
  if (coordinates) record.coordinates = coordinates
  if (photo.blurhash) record.blurhash = photo.blurhash
  if (photo.downloadable) record.downloadable = true
  if (photo.kind === 'video') {
    record.kind = 'video'
    if (photo.duration && Number.isFinite(photo.duration)) {
      record.duration = photo.duration
    }
  } else if (photo.kind === 'image') {
    record.kind = 'image'
  }
  return record
}

/**
 * Pure publication compiler matching hugomd/blog's visibility model:
 * - Independent `published: true` OR membership in any published public album makes a photo public.
 * - A photo in both a public album (or published independently) and a private album stays public
 *   and is also included in the protected release so private albums stay self-contained.
 * - Private-only photos and protected album metadata are never included in `index.json`.
 */
export function buildPublication(
  working: WorkingCatalog,
  options: {
    nowIso: string
    releaseId: string
    publicMediaUrl: (photoId: string, variant: string) => string
  }
): PublicationPlan {
  const activePhotos = new Map<string, PhotoRecord>()
  for (const photo of working.photos) {
    if (!photo.archived) activePhotos.set(photo.id, photo)
  }

  const publicAlbumPhotoIds = new Set<string>()
  const publishedPublicAlbums: PublishedAlbum[] = []

  const protectedPhotoIds = new Set<string>()
  const publishedProtectedAlbums: ProtectedAlbumRecord[] = []

  for (const album of working.albums) {
    if (!album.published) continue
    const validPhotoIds = album.photoIds.filter((id) => activePhotos.has(id))
    const coverId = validPhotoIds.includes(album.coverId) ? album.coverId : ''

    if (!isAlbumProtected(album)) {
      for (const id of validPhotoIds) publicAlbumPhotoIds.add(id)
      publishedPublicAlbums.push({
        id: album.id,
        title: album.title,
        slug: album.slug,
        description: album.description,
        published: true,
        access: 'public',
        photoIds: validPhotoIds,
        coverId,
      })
    } else {
      if (!album.accessVersion) {
        throw new Error(`Protected album "${album.title}" (${album.id}) is missing accessVersion`)
      }
      if (album.access === 'password' && !album.passwordHash) {
        throw new Error(`Password-protected album "${album.title}" (${album.id}) is missing passwordHash`)
      }
      if (album.access === 'link' && !album.linkHash) {
        throw new Error(`Share-link album "${album.title}" (${album.id}) is missing linkHash`)
      }
      for (const id of validPhotoIds) protectedPhotoIds.add(id)
      const record: ProtectedAlbumRecord = {
        id: album.id,
        title: album.title,
        slug: album.slug,
        description: album.description,
        published: true,
        access: album.access,
        photoIds: validPhotoIds,
        coverId,
        accessVersion: album.accessVersion,
      }
      if (album.access === 'password') {
        record.passwordHash = album.passwordHash
      } else {
        record.linkHash = album.linkHash
      }
      publishedProtectedAlbums.push(record)
    }
  }

  const publicRecords: PhotoRecord[] = []
  for (const photo of activePhotos.values()) {
    if (photo.published || publicAlbumPhotoIds.has(photo.id)) {
      publicRecords.push(photo)
    }
  }

  const orderedPublic = orderPhotostream(publicRecords, working.photostreamOrder)
  const publishedPhotos: PublishedPhoto[] = orderedPublic.map((photo) => {
    const base = toBasePhoto(photo)
    const isVideo = base.kind === 'video'
    const published: PublishedPhoto = {
      ...base,
      thumbnail: options.publicMediaUrl(photo.id, '640.jpg'),
      src: options.publicMediaUrl(photo.id, isVideo ? 'video.mp4' : '2560.jpg'),
    }
    if (!isVideo) {
      published.medium = options.publicMediaUrl(photo.id, '1280.jpg')
    }
    return published
  })

  const hasProtected = publishedProtectedAlbums.length > 0
  const protectedRelease: ProtectedRelease | null = hasProtected
    ? {
        version: 1,
        albums: publishedProtectedAlbums,
        photos: Array.from(protectedPhotoIds)
          .map((id) => activePhotos.get(id)!)
          .map(toBasePhoto),
      }
    : null

  const publicCatalog: PublicCatalog = {
    version: 1,
    publishedAt: options.nowIso,
    photos: publishedPhotos,
    albums: publishedPublicAlbums,
  }
  if (hasProtected) {
    publicCatalog.protectedRelease = options.releaseId
  }

  return {
    publicCatalog,
    protectedRelease,
    releaseId: hasProtected ? options.releaseId : null,
    publicPhotoIds: orderedPublic.map((p) => p.id),
    protectedPhotoIds: Array.from(protectedPhotoIds),
  }
}
