'use client'

import type {
  AdminAlbum,
  AdminCatalog,
  AdminSession,
  AlbumAccess,
  BulkPhotoPatch,
  PhotoCoordinates,
  PhotoExif,
  PhotoRecord,
  PublishSummary,
} from './types'

const BASE = '/api/photos/admin'

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  const text = await res.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }
  if (!res.ok) {
    const msg =
      data &&
      typeof data === 'object' &&
      'error' in data &&
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status}).`
    throw new ApiError(res.status, msg)
  }
  return data as T
}

async function requestJson<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: options.method || 'GET',
    credentials: 'same-origin',
    headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  return parseResponse<T>(res)
}

export function adminMediaUrl(photoId: string, file: string): string {
  return `${BASE}/media/${photoId}/${file}`
}

export function fetchSession(): Promise<AdminSession> {
  return requestJson<AdminSession>('/session')
}

export function login(password: string): Promise<AdminSession> {
  return requestJson<AdminSession>('/login', { method: 'POST', body: { password } })
}

export function logout(): Promise<{ authenticated: false }> {
  return requestJson<{ authenticated: false }>('/logout', { method: 'POST' })
}

export function fetchCatalog(): Promise<AdminCatalog> {
  return requestJson<AdminCatalog>('/catalog')
}

export function updatePhoto(
  id: string,
  patch: {
    expectedRevision?: number
    caption?: string
    alt?: string
    location?: string
    coordinates?: PhotoCoordinates | null
    tags?: string[]
    capturedDate?: string
    exif?: PhotoExif
    published?: boolean
    archived?: boolean
    downloadable?: boolean
    albumIds?: string[]
  }
): Promise<{ photo: PhotoRecord; catalog: AdminCatalog }> {
  return requestJson(`/photos/${id}`, { method: 'PATCH', body: patch })
}

export function deletePhoto(
  id: string
): Promise<{ deletedId: string; catalog: AdminCatalog }> {
  return requestJson(`/photos/${id}`, { method: 'DELETE' })
}

export function bulkUpdatePhotos(
  photoIds: string[],
  patch: BulkPhotoPatch & { expectedRevision?: number }
): Promise<{ updatedIds: string[]; updatedCount: number; catalog: AdminCatalog }> {
  return requestJson('/photos/bulk', {
    method: 'PATCH',
    body: { photoIds, ...patch },
  })
}

export function bulkDeletePhotos(
  photoIds: string[],
  expectedRevision?: number
): Promise<{ deletedIds: string[]; deletedCount: number; catalog: AdminCatalog }> {
  return requestJson('/photos/bulk', {
    method: 'DELETE',
    body: { photoIds, expectedRevision },
  })
}

export function savePhotostreamOrder(
  photoIds: string[],
  expectedRevision?: number
): Promise<{ catalog: AdminCatalog }> {
  return requestJson('/order', {
    method: 'PUT',
    body: { photoIds, expectedRevision },
  })
}

export function createAlbum(input: {
  expectedRevision?: number
  title: string
  slug?: string
  description?: string
  access?: AlbumAccess
  password?: string
  published?: boolean
  photoIds?: string[]
  coverId?: string
}): Promise<{ album: AdminAlbum; catalog: AdminCatalog }> {
  return requestJson('/albums', { method: 'POST', body: input })
}

export function updateAlbum(
  id: string,
  patch: {
    expectedRevision?: number
    title?: string
    slug?: string
    description?: string
    published?: boolean
    access?: AlbumAccess
    password?: string
    regenerateLink?: boolean
    photoIds?: string[]
    coverId?: string
    sortByDate?: 'asc' | 'desc'
  }
): Promise<{ album: AdminAlbum; catalog: AdminCatalog }> {
  return requestJson(`/albums/${id}`, { method: 'PATCH', body: patch })
}

export function deleteAlbum(
  id: string
): Promise<{ deletedId: string; catalog: AdminCatalog }> {
  return requestJson(`/albums/${id}`, { method: 'DELETE' })
}

export function publishCatalog(
  expectedRevision?: number
): Promise<{ catalog: AdminCatalog; summary: PublishSummary }> {
  return requestJson('/publish', {
    method: 'POST',
    body: { expectedRevision },
  })
}

function inferImageMime(file: File): string {
  if (file.type) return file.type.toLowerCase()
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.webp')) return 'image/webp'
  return ''
}

export async function uploadPhotoFile(
  file: File,
  options: {
    directUpload: boolean
    publish?: boolean
    albumId?: string
    onStage?: (stage: 'uploading' | 'processing', progress?: number) => void
  }
): Promise<{ photo: PhotoRecord; catalog: AdminCatalog }> {
  const fileUpdatedAt =
    typeof file.lastModified === 'number' &&
    Number.isFinite(file.lastModified) &&
    file.lastModified > 0
      ? new Date(file.lastModified).toISOString()
      : undefined

  if (options.directUpload) {
    const contentType = inferImageMime(file)
    options.onStage?.('uploading', 0)
    const tokenRes = await requestJson<{
      uploadId: string
      ext: string
      pathname: string
      token: string
      contentType: string
    }>('/upload/token', {
      method: 'POST',
      body: { contentType, size: file.size },
    })

    const { put } = await import('@vercel/blob/client')
    await put(tokenRes.pathname, file, {
      access: 'private',
      token: tokenRes.token,
      contentType: tokenRes.contentType,
      multipart: file.size > 5 * 1024 * 1024,
      onUploadProgress: (evt) => {
        options.onStage?.('uploading', Math.round(evt.percentage))
      },
    })

    options.onStage?.('processing', 100)
    return requestJson('/upload/process', {
      method: 'POST',
      body: {
        uploadId: tokenRes.uploadId,
        ext: tokenRes.ext,
        filename: file.name,
        publish: Boolean(options.publish),
        albumId: options.albumId || undefined,
        ...(fileUpdatedAt ? { fileUpdatedAt } : {}),
      },
    })
  }

  options.onStage?.('uploading', 25)
  const form = new FormData()
  form.set('file', file)
  if (options.publish) form.set('publish', 'true')
  if (options.albumId) form.set('albumId', options.albumId)
  if (fileUpdatedAt) form.set('fileUpdatedAt', fileUpdatedAt)

  const res = await fetch(`${BASE}/upload`, {
    method: 'POST',
    credentials: 'same-origin',
    body: form,
  })
  options.onStage?.('processing', 100)
  return parseResponse(res)
}

export function slugifyTitle(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}
