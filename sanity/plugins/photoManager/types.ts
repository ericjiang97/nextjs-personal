import type {
  AlbumAccess,
  AlbumRecord,
  BulkExifPatch,
  BulkPhotoPatch,
  PhotoCoordinates,
  PhotoExif,
  PhotoRecord,
} from '../../../lib/photos/types'

export type {
  AlbumAccess,
  BulkExifPatch,
  BulkPhotoPatch,
  PhotoCoordinates,
  PhotoExif,
  PhotoRecord,
}

export type AdminAuthMode = 'password' | 'local-dev' | 'unconfigured'

export interface AdminSession {
  authenticated: boolean
  authMode: AdminAuthMode
  configIssue?: string
  storageMode: 'vercel-blob' | 'local' | 'unconfigured'
  directUpload: boolean
  hasPublicStore: boolean
  hasPrivateStore: boolean
  albumSessionConfigured: boolean
}

export interface AdminAlbum extends Omit<AlbumRecord, 'passwordHash'> {
  passwordSet: boolean
}

export interface PublishedSummary {
  photoCount: number
  albumCount: number
  publishedAt: string | null
  hasProtectedRelease: boolean
}

export interface AdminCatalog {
  version: 1
  revision: number
  publishedRevision?: number
  publishedAt?: string
  hasUnpublishedChanges: boolean
  photostreamOrder: string[]
  photos: PhotoRecord[]
  albums: AdminAlbum[]
  publishedSummary: PublishedSummary
  storageMode: 'vercel-blob' | 'local' | 'unconfigured'
  directUpload: boolean
  hasPublicStore: boolean
  hasPrivateStore: boolean
  albumSessionConfigured: boolean
}

export interface PublishSummary {
  publicPhotos: number
  publicAlbums: number
  protectedAlbums: number
  publishedAt: string
  uploadedFiles: number
}

export interface UploadQueueItem {
  key: string
  filename: string
  status: 'queued' | 'uploading' | 'processing' | 'done' | 'error'
  progress?: number
  error?: string
}
