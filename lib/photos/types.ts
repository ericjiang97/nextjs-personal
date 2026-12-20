export type PhotoKind = 'image' | 'video'

export type AlbumAccess = 'public' | 'link' | 'password'

export type PhotoVariant = '640.jpg' | '1280.jpg' | '2560.jpg' | 'video.mp4'

export interface PhotoCoordinates {
  /** Latitude rounded to 2 decimal places (~1.1 km) for privacy. */
  lat: number
  /** Longitude rounded to 2 decimal places (~1.1 km at equator) for privacy. */
  lng: number
}

export interface PhotoExif {
  make?: string
  camera?: string
  lens?: string
  iso?: string
  shutter?: string
  aperture?: string
  focalLength?: string
}

/**
 * Private working-catalog record managed by the photo-manager CLI (and future Studio UI).
 */
export interface PhotoRecord {
  id: string
  filename?: string
  alt: string
  caption: string
  location?: string
  coordinates?: PhotoCoordinates
  tags: string[]
  published: boolean
  archived?: boolean
  /** When true, visitors see the download button and right-click context menu. Defaults to false. */
  downloadable?: boolean
  uploadedAt: string
  updatedAt?: string
  /** Original file creation timestamp (EXIF/XMP or filesystem birthtime). */
  fileCreatedAt?: string
  /** Original file last-modified timestamp (EXIF/XMP or filesystem mtime / File.lastModified). */
  fileUpdatedAt?: string
  capturedDate: string
  width: number
  height: number
  kind?: PhotoKind
  duration?: number
  exif: PhotoExif
  blurhash?: string
  /** Relative keys in the private working store for staged/published derivatives. */
  variants?: {
    '640.jpg'?: string
    '1280.jpg'?: string
    '2560.jpg'?: string
    'video.mp4'?: string
  }
}

/**
 * Public or unlocked-private item serialized to the gallery viewer.
 */
export interface PublishedPhoto {
  id: string
  alt: string
  caption: string
  location?: string
  coordinates?: PhotoCoordinates
  tags: string[]
  uploadedAt: string
  updatedAt?: string
  fileCreatedAt?: string
  fileUpdatedAt?: string
  capturedDate: string
  width: number
  height: number
  kind?: PhotoKind
  duration?: number
  exif: PhotoExif
  blurhash?: string
  downloadable?: boolean
  thumbnail: string
  src: string
  medium?: string
}

/**
 * Working-catalog album record (may include linkToken while in private working storage).
 */
export interface AlbumRecord {
  id: string
  title: string
  slug: string
  description: string
  published: boolean
  photoIds: string[]
  coverId: string
  access: AlbumAccess
  passwordHash?: string
  passwordSet?: boolean
  linkToken?: string
  linkHash?: string
  accessVersion?: string
}

export interface PublishedAlbum {
  id: string
  title: string
  slug: string
  description: string
  published: true
  access: AlbumAccess
  photoIds: string[]
  coverId: string
}

/**
 * Stored exclusively inside the private release manifest (`releases/<releaseId>.json`).
 * Never sent directly to visitors; the access gateway verifies credentials against it.
 */
export interface ProtectedAlbumRecord {
  id: string
  title: string
  slug: string
  description: string
  published: true
  access: 'link' | 'password'
  photoIds: string[]
  coverId: string
  accessVersion: string
  passwordHash?: string
  linkHash?: string
}

export interface ProtectedPhotoRecord {
  id: string
  alt: string
  caption: string
  location?: string
  coordinates?: PhotoCoordinates
  tags: string[]
  uploadedAt: string
  updatedAt?: string
  fileCreatedAt?: string
  fileUpdatedAt?: string
  capturedDate: string
  width: number
  height: number
  kind?: PhotoKind
  duration?: number
  exif: PhotoExif
  blurhash?: string
  downloadable?: boolean
}

export interface ProtectedRelease {
  version: 1
  albums: ProtectedAlbumRecord[]
  photos: ProtectedPhotoRecord[]
}

/**
 * Public manifest (`index.json`) — the sole authoritative publication pointer.
 */
export interface PublicCatalog {
  version: 1
  publishedAt?: string
  protectedRelease?: string
  photos: PublishedPhoto[]
  albums: PublishedAlbum[]
}

export interface WorkingCatalog {
  version: 1
  revision: number
  /** Revision number at the time of the most recent successful publish. */
  publishedRevision?: number
  publishedAt?: string
  protectedRelease?: string
  /**
   * Optional manual photostream order. Public photos not listed appear first
   * (newest upload first); an empty or omitted array keeps pure upload order.
   */
  photostreamOrder?: string[]
  photos: PhotoRecord[]
  albums: AlbumRecord[]
}

export interface LikesResponse {
  enabled: boolean
  counts: Record<string, number>
}

export type BulkExifPatch = Partial<Record<keyof PhotoExif, string | null>>

export interface BulkPhotoPatch {
  caption?: string | null
  alt?: string | null
  location?: string | null
  coordinates?: PhotoCoordinates | null
  capturedDate?: string | null
  tags?: string[]
  addTags?: string[]
  removeTags?: string[]
  exif?: BulkExifPatch
  published?: boolean
  archived?: boolean
  downloadable?: boolean
  addAlbumIds?: string[]
  removeAlbumIds?: string[]
}
