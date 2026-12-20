import type {
  AlbumAccess,
  PhotoCoordinates,
  PhotoExif,
  PhotoVariant,
  ProtectedAlbumRecord,
  ProtectedPhotoRecord,
  ProtectedRelease,
  PublicCatalog,
  PublishedAlbum,
  PublishedPhoto,
} from './types'

export const HEX_ID_RE = /^[0-9a-f]{32}$/
export const LINK_KEY_RE = /^[0-9a-f]{64}$/
export const SCRYPT_HASH_RE =
  /^scrypt\$16384\$8\$5\$([0-9a-f]{32})\$([0-9a-f]{64})$/
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const VARIANT_RE = /^(?:(640|1280|2560)\.jpg|video\.mp4)$/

export const EXIF_KEYS: ReadonlyArray<keyof PhotoExif> = [
  'make',
  'camera',
  'lens',
  'iso',
  'shutter',
  'aperture',
  'focalLength',
]

export const MAX_META_BYTES = 300
const MAX_BLURHASH_LEN = 166
const MIN_BLURHASH_LEN = 6

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function isHexId(value: unknown): value is string {
  return typeof value === 'string' && HEX_ID_RE.test(value)
}

export function isLinkKey(value: unknown): value is string {
  return typeof value === 'string' && LINK_KEY_RE.test(value)
}

export function isPasswordHash(value: unknown): value is string {
  return typeof value === 'string' && SCRYPT_HASH_RE.test(value)
}

export function isPhotoVariant(value: unknown): value is PhotoVariant {
  return typeof value === 'string' && VARIANT_RE.test(value)
}

export function isAlbumAccess(value: unknown): value is AlbumAccess {
  return value === 'public' || value === 'link' || value === 'password'
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

export function utf8Length(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

export function sanitizeExif(input: unknown): PhotoExif {
  if (!isRecord(input)) return {}
  const clean: PhotoExif = {}
  for (const key of EXIF_KEYS) {
    const raw = input[key]
    if (typeof raw !== 'string') continue
    const trimmed = raw.trim()
    if (!trimmed || utf8Length(trimmed) > MAX_META_BYTES) continue
    clean[key] = trimmed
  }
  return clean
}

export function sanitizeLocation(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined
  const trimmed = input.trim()
  if (!trimmed || utf8Length(trimmed) > MAX_META_BYTES) return undefined
  return trimmed
}

const ISO_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?$/

/**
 * Validates and normalizes an ISO-8601 timestamp (zoned or wall-clock).
 * Rejects invalid calendar values, epoch zero/negative dates, and oversized strings.
 */
export function sanitizeTimestamp(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined
  const trimmed = input.trim()
  if (!trimmed || trimmed.length > 64) return undefined
  const match = ISO_TIMESTAMP_RE.exec(trimmed)
  if (!match) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6] || 0)
  if (
    year < 1900 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return undefined
  }
  const normalized = trimmed.includes(' ') ? trimmed.replace(' ', 'T') : trimmed
  const ms = match[7]
    ? Date.parse(normalized)
    : Date.UTC(year, month - 1, day, hour, minute, second)
  if (!Number.isFinite(ms) || ms <= 0) return undefined
  return normalized
}

/**
 * Validates latitude/longitude and rounds to 2 decimal places (~1.1 km) so
 * exact locations are never stored or published. Rejects `(0, 0)` placeholders.
 */
export function sanitizeCoordinates(input: unknown): PhotoCoordinates | undefined {
  if (!isRecord(input)) return undefined
  const rawLat = typeof input.lat === 'number' ? input.lat : Number.NaN
  const rawLng = typeof input.lng === 'number' ? input.lng : Number.NaN
  if (!Number.isFinite(rawLat) || !Number.isFinite(rawLng)) return undefined
  if (rawLat < -90 || rawLat > 90 || rawLng < -180 || rawLng > 180) return undefined
  if (rawLat === 0 && rawLng === 0) return undefined
  const lat = Math.round(rawLat * 100) / 100
  const lng = Math.round(rawLng * 100) / 100
  return { lat: lat === 0 ? 0 : lat, lng: lng === 0 ? 0 : lng }
}

export function sanitizeTags(input: unknown): string[] {
  if (!isStringArray(input)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const tag of input) {
    const trimmed = tag.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

export function isSafeMediaUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false
  if (value.startsWith('/photos/')) {
    return !value.includes('..') && !value.includes('\\')
  }
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

function parsePublishedPhoto(raw: unknown): PublishedPhoto | null {
  if (!isRecord(raw) || !isHexId(raw.id)) return null
  if (raw.published === false || raw.archived || raw.archiving || raw.deleting) {
    return null
  }
  if (
    typeof raw.alt !== 'string' ||
    typeof raw.caption !== 'string' ||
    typeof raw.uploadedAt !== 'string' ||
    typeof raw.capturedDate !== 'string'
  ) {
    return null
  }
  if (
    typeof raw.width !== 'number' ||
    !Number.isSafeInteger(raw.width) ||
    raw.width <= 0 ||
    typeof raw.height !== 'number' ||
    !Number.isSafeInteger(raw.height) ||
    raw.height <= 0
  ) {
    return null
  }
  if (!isSafeMediaUrl(raw.thumbnail) || !isSafeMediaUrl(raw.src)) return null
  if (raw.kind !== undefined && raw.kind !== 'image' && raw.kind !== 'video') {
    return null
  }
  const photo: PublishedPhoto = {
    id: raw.id,
    alt: raw.alt,
    caption: raw.caption,
    tags: sanitizeTags(raw.tags),
    uploadedAt: raw.uploadedAt,
    capturedDate: raw.capturedDate,
    width: raw.width,
    height: raw.height,
    exif: sanitizeExif(raw.exif),
    thumbnail: raw.thumbnail,
    src: raw.src,
  }
  if (typeof raw.updatedAt === 'string' && raw.updatedAt.length > 0) {
    photo.updatedAt = raw.updatedAt
  }
  const fileCreatedAt = sanitizeTimestamp(raw.fileCreatedAt)
  if (fileCreatedAt) photo.fileCreatedAt = fileCreatedAt
  const fileUpdatedAt = sanitizeTimestamp(raw.fileUpdatedAt)
  if (fileUpdatedAt) photo.fileUpdatedAt = fileUpdatedAt
  const location = sanitizeLocation(raw.location)
  if (location) photo.location = location
  const coordinates = sanitizeCoordinates(raw.coordinates)
  if (coordinates) photo.coordinates = coordinates
  if (isSafeMediaUrl(raw.medium)) photo.medium = raw.medium
  if (
    typeof raw.blurhash === 'string' &&
    raw.blurhash.length >= MIN_BLURHASH_LEN &&
    raw.blurhash.length <= MAX_BLURHASH_LEN
  ) {
    photo.blurhash = raw.blurhash
  }
  if (raw.downloadable === true) photo.downloadable = true
  if (raw.kind) photo.kind = raw.kind
  if (raw.kind === 'video') {
    if (typeof raw.duration !== 'number' || !Number.isFinite(raw.duration) || raw.duration <= 0) {
      return null
    }
    photo.duration = raw.duration
  }
  return photo
}

function parsePublicAlbum(raw: unknown): PublishedAlbum | null {
  if (!isRecord(raw) || !isHexId(raw.id)) return null
  if (raw.published !== true) return null
  const access = raw.access ?? 'public'
  if (access !== 'public') return null
  if (
    typeof raw.title !== 'string' ||
    typeof raw.slug !== 'string' ||
    !SLUG_RE.test(raw.slug) ||
    typeof raw.description !== 'string' ||
    typeof raw.coverId !== 'string'
  ) {
    return null
  }
  if (!isStringArray(raw.photoIds) || !raw.photoIds.every(isHexId)) return null
  const uniqueIds = new Set(raw.photoIds)
  if (uniqueIds.size !== raw.photoIds.length) return null
  if (raw.coverId !== '' && !uniqueIds.has(raw.coverId)) return null

  return {
    id: raw.id,
    title: raw.title,
    slug: raw.slug,
    description: raw.description,
    published: true,
    access: 'public',
    photoIds: [...raw.photoIds],
    coverId: raw.coverId,
  }
}

export function parsePublicCatalog(raw: unknown): PublicCatalog | null {
  if (!isRecord(raw) || raw.version !== 1) return null
  if (!Array.isArray(raw.photos) || !Array.isArray(raw.albums)) return null
  if (raw.protectedRelease !== undefined && !isHexId(raw.protectedRelease)) {
    return null
  }
  const photos: PublishedPhoto[] = []
  for (const item of raw.photos) {
    const parsed = parsePublishedPhoto(item)
    if (parsed) photos.push(parsed)
  }
  const albums: PublishedAlbum[] = []
  for (const item of raw.albums) {
    const parsed = parsePublicAlbum(item)
    if (parsed) albums.push(parsed)
  }
  const catalog: PublicCatalog = {
    version: 1,
    photos,
    albums,
  }
  if (typeof raw.publishedAt === 'string') catalog.publishedAt = raw.publishedAt
  if (typeof raw.protectedRelease === 'string') {
    catalog.protectedRelease = raw.protectedRelease
  }
  return catalog
}

export function parseProtectedRelease(raw: unknown): ProtectedRelease | null {
  if (!isRecord(raw) || raw.version !== 1) return null
  if (!Array.isArray(raw.albums) || !Array.isArray(raw.photos)) return null

  const albums: ProtectedAlbumRecord[] = []
  const seenAlbumIds = new Set<string>()
  for (const item of raw.albums) {
    if (!isRecord(item) || !isHexId(item.id)) return null
    if (seenAlbumIds.has(item.id)) return null
    seenAlbumIds.add(item.id)
    if (item.published !== true) continue
    if (item.access !== 'link' && item.access !== 'password') return null
    if (!isHexId(item.accessVersion)) return null
    if (item.access === 'password' && !isPasswordHash(item.passwordHash)) {
      return null
    }
    if (item.access === 'link' && !isLinkKey(item.linkHash)) return null
    if (
      typeof item.title !== 'string' ||
      typeof item.slug !== 'string' ||
      typeof item.description !== 'string' ||
      typeof item.coverId !== 'string'
    ) {
      return null
    }
    if (!isStringArray(item.photoIds) || !item.photoIds.every(isHexId)) {
      return null
    }
    const unique = new Set(item.photoIds)
    if (unique.size !== item.photoIds.length) return null
    if (item.coverId !== '' && !unique.has(item.coverId)) return null

    const album: ProtectedAlbumRecord = {
      id: item.id,
      title: item.title,
      slug: item.slug,
      description: item.description,
      published: true,
      access: item.access,
      photoIds: [...item.photoIds],
      coverId: item.coverId,
      accessVersion: item.accessVersion,
    }
    if (item.access === 'password') {
      album.passwordHash = item.passwordHash as string
    } else {
      album.linkHash = item.linkHash as string
    }
    albums.push(album)
  }

  const photos: ProtectedPhotoRecord[] = []
  const seenPhotoIds = new Set<string>()
  for (const item of raw.photos) {
    if (!isRecord(item) || !isHexId(item.id)) return null
    if (seenPhotoIds.has(item.id)) return null
    seenPhotoIds.add(item.id)
    if (
      typeof item.alt !== 'string' ||
      typeof item.caption !== 'string' ||
      typeof item.uploadedAt !== 'string' ||
      typeof item.capturedDate !== 'string'
    ) {
      return null
    }
    if (
      typeof item.width !== 'number' ||
      !Number.isSafeInteger(item.width) ||
      item.width <= 0 ||
      typeof item.height !== 'number' ||
      !Number.isSafeInteger(item.height) ||
      item.height <= 0
    ) {
      return null
    }
    if (
      item.kind !== undefined &&
      item.kind !== 'image' &&
      item.kind !== 'video'
    ) {
      return null
    }
    if (
      item.updatedAt !== undefined &&
      typeof item.updatedAt !== 'string'
    ) {
      return null
    }
    if (
      item.fileCreatedAt !== undefined &&
      typeof item.fileCreatedAt !== 'string'
    ) {
      return null
    }
    if (
      item.fileUpdatedAt !== undefined &&
      typeof item.fileUpdatedAt !== 'string'
    ) {
      return null
    }
    if (
      item.location !== undefined &&
      typeof item.location !== 'string'
    ) {
      return null
    }
    if (
      item.tags !== null &&
      item.tags !== undefined &&
      !isStringArray(item.tags)
    ) {
      return null
    }
    if (
      item.exif !== null &&
      item.exif !== undefined &&
      (!isRecord(item.exif) ||
        !Object.values(item.exif).every((v) => typeof v === 'string'))
    ) {
      return null
    }
    const photo: ProtectedPhotoRecord = {
      id: item.id,
      alt: item.alt,
      caption: item.caption,
      tags: isStringArray(item.tags) ? [...item.tags] : [],
      uploadedAt: item.uploadedAt,
      capturedDate: item.capturedDate,
      width: item.width,
      height: item.height,
      exif: sanitizeExif(item.exif),
    }
    if (typeof item.updatedAt === 'string' && item.updatedAt.length > 0) {
      photo.updatedAt = item.updatedAt
    }
    const fileCreatedAt = sanitizeTimestamp(item.fileCreatedAt)
    if (fileCreatedAt) photo.fileCreatedAt = fileCreatedAt
    const fileUpdatedAt = sanitizeTimestamp(item.fileUpdatedAt)
    if (fileUpdatedAt) photo.fileUpdatedAt = fileUpdatedAt
    if (typeof item.location === 'string' && item.location.length > 0) {
      photo.location = item.location
    }
    if (item.coordinates !== undefined) {
      const coordinates = sanitizeCoordinates(item.coordinates)
      if (!coordinates) return null
      photo.coordinates = coordinates
    }
    if (
      typeof item.blurhash === 'string' &&
      item.blurhash.length >= MIN_BLURHASH_LEN &&
      item.blurhash.length <= MAX_BLURHASH_LEN
    ) {
      photo.blurhash = item.blurhash
    }
    if (
      item.downloadable !== undefined &&
      typeof item.downloadable !== 'boolean'
    ) {
      return null
    }
    if (item.downloadable === true) photo.downloadable = true
    if (item.kind) photo.kind = item.kind
    if (item.kind === 'video') {
      if (
        typeof item.duration !== 'number' ||
        !Number.isFinite(item.duration) ||
        item.duration <= 0
      ) {
        return null
      }
      photo.duration = item.duration
    }
    photos.push(photo)
  }

  return { version: 1, albums, photos }
}

export function emptyPublicCatalog(): PublicCatalog {
  return { version: 1, photos: [], albums: [] }
}
