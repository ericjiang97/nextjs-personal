import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { AdminError } from './admin-auth'
import { generateId } from './crypto'
import { ImageValidationError, processImageUpload } from './ingest'
import { isSessionSecretConfigured } from './private-access'
import { buildPublication } from './publication'
import {
  getPhotoStorage,
  resolveLocalDir,
  variantContentType,
  type ByteRange,
  type PhotoStorage,
  type StoredObjectHead,
  type StoredObjectStream,
} from './storage'
import type {
  AlbumAccess,
  AlbumRecord,
  PhotoRecord,
  PhotoVariant,
  WorkingCatalog,
} from './types'
import {
  isHexId,
  isRecord,
  parsePublicCatalog,
  sanitizeCoordinates,
  sanitizeExif,
  sanitizeLocation,
  sanitizeTags,
  sanitizeTimestamp,
} from './validation'

const WORKING_CATALOG_KEY = 'working/catalog.json'

export interface AdminAlbum extends Omit<AlbumRecord, 'passwordHash'> {
  passwordSet: boolean
}

export interface PublishedSummary {
  photoCount: number
  albumCount: number
  publishedAt: string | null
  hasProtectedRelease: boolean
}

export interface AdminCatalogResponse {
  version: 1
  revision: number
  publishedRevision?: number
  publishedAt?: string
  hasUnpublishedChanges: boolean
  photostreamOrder: string[]
  photos: PhotoRecord[]
  albums: AdminAlbum[]
  publishedSummary: PublishedSummary
  storageMode: PhotoStorage['mode']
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

export function getAdminCapabilities(storage: PhotoStorage = getPhotoStorage()) {
  return {
    storageMode: storage.mode,
    directUpload:
      storage.mode === 'vercel-blob' &&
      storage.hasPrivate &&
      typeof storage.createPrivateUploadToken === 'function',
    hasPublicStore: storage.hasPublic,
    hasPrivateStore: storage.hasPrivate,
    albumSessionConfigured: isSessionSecretConfigured(),
  }
}

function assertWritableStorage(storage: PhotoStorage): void {
  if (storage.mode === 'unconfigured') {
    throw new AdminError(
      503,
      'Photo storage is not configured. Set PHOTOS_PUBLIC_BLOB_TOKEN and PHOTOS_PRIVATE_BLOB_TOKEN (or PHOTOS_STORAGE=local).'
    )
  }
  if (storage.mode === 'vercel-blob' && !storage.hasPrivate) {
    throw new AdminError(
      503,
      'PHOTOS_PRIVATE_BLOB_TOKEN is required for the Studio Photo Manager to store drafts and working media.'
    )
  }
}

function resolveLocalWorkingPath(...segments: string[]): string {
  const root = path.resolve(resolveLocalDir(), 'working')
  const full = path.resolve(root, ...segments)
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new AdminError(400, 'Invalid path.')
  }
  return full
}

function normalizePhotoRecord(raw: unknown): PhotoRecord | null {
  if (!isRecord(raw) || !isHexId(raw.id)) return null
  const width = typeof raw.width === 'number' && Number.isSafeInteger(raw.width) ? raw.width : 0
  const height =
    typeof raw.height === 'number' && Number.isSafeInteger(raw.height) ? raw.height : 0
  if (width <= 0 || height <= 0) return null
  const record: PhotoRecord = {
    id: raw.id,
    alt: typeof raw.alt === 'string' ? raw.alt : '',
    caption: typeof raw.caption === 'string' ? raw.caption : '',
    tags: sanitizeTags(raw.tags),
    published: Boolean(raw.published),
    uploadedAt:
      typeof raw.uploadedAt === 'string' && raw.uploadedAt
        ? raw.uploadedAt
        : new Date(0).toISOString(),
    capturedDate: typeof raw.capturedDate === 'string' ? raw.capturedDate : '',
    width,
    height,
    kind: raw.kind === 'video' ? 'video' : 'image',
    exif: sanitizeExif(raw.exif),
  }
  if (typeof raw.filename === 'string' && raw.filename) record.filename = raw.filename
  if (typeof raw.updatedAt === 'string' && raw.updatedAt) record.updatedAt = raw.updatedAt
  const fileCreatedAt = sanitizeTimestamp(raw.fileCreatedAt)
  if (fileCreatedAt) record.fileCreatedAt = fileCreatedAt
  const fileUpdatedAt = sanitizeTimestamp(raw.fileUpdatedAt)
  if (fileUpdatedAt) record.fileUpdatedAt = fileUpdatedAt
  if (raw.archived) record.archived = true
  if (raw.downloadable === true) record.downloadable = true
  const location = sanitizeLocation(raw.location)
  if (location) record.location = location
  const coordinates = sanitizeCoordinates(raw.coordinates)
  if (coordinates) record.coordinates = coordinates
  if (typeof raw.blurhash === 'string' && raw.blurhash) record.blurhash = raw.blurhash
  if (record.kind === 'video' && typeof raw.duration === 'number' && Number.isFinite(raw.duration)) {
    record.duration = raw.duration
  }
  return record
}

function normalizeAlbumRecord(raw: unknown): AlbumRecord | null {
  if (!isRecord(raw) || !isHexId(raw.id)) return null
  const access: AlbumAccess =
    raw.access === 'link' || raw.access === 'password' ? raw.access : 'public'
  const photoIds = Array.isArray(raw.photoIds)
    ? Array.from(new Set(raw.photoIds.filter((id): id is string => isHexId(id))))
    : []
  const album: AlbumRecord = {
    id: raw.id,
    title: typeof raw.title === 'string' ? raw.title : 'Untitled',
    slug: typeof raw.slug === 'string' ? raw.slug : raw.id,
    description: typeof raw.description === 'string' ? raw.description : '',
    published: Boolean(raw.published),
    photoIds,
    coverId: typeof raw.coverId === 'string' && photoIds.includes(raw.coverId) ? raw.coverId : '',
    access,
  }
  if (typeof raw.passwordHash === 'string' && raw.passwordHash) {
    album.passwordHash = raw.passwordHash
    album.passwordSet = true
  }
  if (typeof raw.linkToken === 'string' && raw.linkToken) album.linkToken = raw.linkToken
  if (typeof raw.linkHash === 'string' && raw.linkHash) album.linkHash = raw.linkHash
  if (typeof raw.accessVersion === 'string' && raw.accessVersion) {
    album.accessVersion = raw.accessVersion
  }
  return album
}

function emptyWorkingCatalog(): WorkingCatalog {
  return { version: 1, revision: 0, photos: [], albums: [] }
}

function parseWorkingCatalog(text: string | null): WorkingCatalog {
  if (!text) return emptyWorkingCatalog()
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new AdminError(500, 'Working catalog JSON is malformed.')
  }
  if (!isRecord(raw)) {
    throw new AdminError(500, 'Working catalog format is invalid.')
  }
  const photos = Array.isArray(raw.photos)
    ? raw.photos.map(normalizePhotoRecord).filter((p): p is PhotoRecord => p !== null)
    : []
  const albums = Array.isArray(raw.albums)
    ? raw.albums.map(normalizeAlbumRecord).filter((a): a is AlbumRecord => a !== null)
    : []
  const catalog: WorkingCatalog = {
    version: 1,
    revision: typeof raw.revision === 'number' && Number.isFinite(raw.revision) ? raw.revision : 0,
    photos,
    albums,
  }
  if (
    typeof raw.publishedRevision === 'number' &&
    Number.isFinite(raw.publishedRevision)
  ) {
    catalog.publishedRevision = raw.publishedRevision
  }
  if (typeof raw.publishedAt === 'string' && raw.publishedAt) {
    catalog.publishedAt = raw.publishedAt
  }
  if (typeof raw.protectedRelease === 'string' && raw.protectedRelease) {
    catalog.protectedRelease = raw.protectedRelease
  }
  if (Array.isArray(raw.photostreamOrder)) {
    const order = Array.from(
      new Set(raw.photostreamOrder.filter((id): id is string => isHexId(id)))
    )
    if (order.length > 0) catalog.photostreamOrder = order
  }
  return catalog
}

export async function loadWorkingCatalog(
  storage: PhotoStorage = getPhotoStorage()
): Promise<WorkingCatalog> {
  assertWritableStorage(storage)
  if (storage.mode === 'local') {
    try {
      const text = await readFile(resolveLocalWorkingPath('catalog.json'), 'utf8')
      return parseWorkingCatalog(text)
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return emptyWorkingCatalog()
      }
      throw err
    }
  }
  const text = await storage.readText('private', WORKING_CATALOG_KEY)
  return parseWorkingCatalog(text)
}

export function assertExpectedRevision(
  catalog: WorkingCatalog,
  expected: unknown
): void {
  if (expected === undefined || expected === null) return
  if (typeof expected !== 'number' || !Number.isSafeInteger(expected)) {
    throw new AdminError(400, 'Invalid revision number.')
  }
  if (catalog.revision !== expected) {
    throw new AdminError(
      409,
      'The catalog was updated elsewhere. Reloading the latest version is required.'
    )
  }
}

export async function saveWorkingCatalog(
  catalog: WorkingCatalog,
  storage: PhotoStorage = getPhotoStorage(),
  options: { markPublished?: boolean } = {}
): Promise<WorkingCatalog> {
  assertWritableStorage(storage)
  catalog.revision = (Number(catalog.revision) || 0) + 1
  if (options.markPublished) {
    catalog.publishedRevision = catalog.revision
  }
  if (storage.mode === 'local') {
    const filePath = resolveLocalWorkingPath('catalog.json')
    await mkdir(path.dirname(filePath), { recursive: true })
    const tmp = `${filePath}.${randomBytes(6).toString('hex')}.tmp`
    await writeFile(tmp, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8')
    await rename(tmp, filePath)
    return catalog
  }
  await storage.writeJson('private', WORKING_CATALOG_KEY, catalog)
  return catalog
}

export async function writeWorkingMedia(
  photoId: string,
  file: PhotoVariant,
  body: Buffer,
  storage: PhotoStorage = getPhotoStorage()
): Promise<void> {
  assertWritableStorage(storage)
  if (storage.mode === 'local') {
    const filePath = resolveLocalWorkingPath('media', photoId, file)
    await mkdir(path.dirname(filePath), { recursive: true })
    await writeFile(filePath, body)
    return
  }
  await storage.writeBuffer('private', `working/media/${photoId}/${file}`, body, {
    contentType: variantContentType(file),
    cacheControlMaxAge: 0,
    allowOverwrite: true,
    multipart: file.endsWith('.mp4'),
  })
}

export async function readWorkingOrPublishedMedia(
  photoId: string,
  file: PhotoVariant,
  storage: PhotoStorage = getPhotoStorage()
): Promise<Buffer | null> {
  if (storage.mode === 'local') {
    try {
      return await readFile(resolveLocalWorkingPath('media', photoId, file))
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
    }
  } else if (storage.hasPrivate) {
    const buf = await storage.readBuffer('private', `working/media/${photoId}/${file}`)
    if (buf) return buf
  }
  if (storage.hasPrivate) {
    const priv = await storage.readBuffer('private', `photos/${photoId}/${file}`)
    if (priv) return priv
  }
  if (storage.hasPublic) {
    const pub = await storage.readBuffer('public', `photos/${photoId}/${file}`)
    if (pub) return pub
  }
  return null
}

export async function deleteWorkingMedia(
  photoId: string,
  storage: PhotoStorage = getPhotoStorage()
): Promise<void> {
  if (storage.mode === 'local') {
    await rm(resolveLocalWorkingPath('media', photoId), {
      recursive: true,
      force: true,
    }).catch(() => undefined)
    return
  }
  if (!storage.hasPrivate) return
  const variants: PhotoVariant[] = ['640.jpg', '1280.jpg', '2560.jpg', 'video.mp4']
  await Promise.all(
    variants.map((v) =>
      storage.deleteObject('private', `working/media/${photoId}/${v}`).catch(() => undefined)
    )
  )
}

/**
 * Exposes working media (with fallback to private/public published stores) via
 * the `PhotoStorage` interface so admin media routes can reuse `serveImageResponse`
 * and `serveVideoResponse` (including HTTP 206 byte ranges for video previews).
 */
export function createAdminMediaStorage(
  storage: PhotoStorage = getPhotoStorage()
): PhotoStorage {
  const localFileFor = (key: string): string | null => {
    if (storage.mode !== 'local') return null
    const parts = key.split('/')
    if (parts.length !== 2) return null
    return resolveLocalWorkingPath('media', parts[0], parts[1])
  }

  const headLocal = async (filePath: string): Promise<StoredObjectHead | null> => {
    try {
      const info = await stat(filePath)
      if (!info.isFile()) return null
      return {
        size: info.size,
        contentType: variantContentType(filePath),
        etag: `"${info.size}-${Math.trunc(info.mtimeMs)}"`,
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
      throw err
    }
  }

  const streamLocal = async (
    filePath: string,
    range?: ByteRange
  ): Promise<StoredObjectStream | null> => {
    let info
    try {
      info = await stat(filePath)
      if (!info.isFile()) return null
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
      throw err
    }
    const nodeStream = range
      ? createReadStream(filePath, { start: range.start, end: range.end })
      : createReadStream(filePath)
    return {
      stream: Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>,
      size: info.size,
      contentType: variantContentType(filePath),
      contentLength: range ? range.end - range.start + 1 : info.size,
      contentRange: range ? `bytes ${range.start}-${range.end}/${info.size}` : undefined,
    }
  }

  return {
    mode: storage.mode,
    hasPublic: false,
    hasPrivate: true,
    publicMediaBaseUrl: () => '',
    async readText() {
      return null
    },
    async readBuffer() {
      return null
    },
    async head(_bucket, key) {
      const localPath = localFileFor(key)
      if (localPath) {
        const found = await headLocal(localPath)
        if (found) return found
      } else if (storage.hasPrivate) {
        const found = await storage.head('private', `working/media/${key}`)
        if (found) return found
      }
      if (storage.hasPrivate) {
        const priv = await storage.head('private', `photos/${key}`)
        if (priv) return priv
      }
      if (storage.hasPublic) {
        const pub = await storage.head('public', `photos/${key}`)
        if (pub) return pub
      }
      return null
    },
    async openStream(_bucket, key, range) {
      const localPath = localFileFor(key)
      if (localPath) {
        const found = await streamLocal(localPath, range)
        if (found) return found
      } else if (storage.hasPrivate) {
        const found = await storage.openStream('private', `working/media/${key}`, range)
        if (found) return found
      }
      if (storage.hasPrivate) {
        const priv = await storage.openStream('private', `photos/${key}`, range)
        if (priv) return priv
      }
      if (storage.hasPublic) {
        const pub = await storage.openStream('public', `photos/${key}`, range)
        if (pub) return pub
      }
      return null
    },
    async writeJson() {
      throw new Error('Read-only admin media adapter')
    },
    async writeBuffer() {
      throw new Error('Read-only admin media adapter')
    },
    async deleteObject() {
      throw new Error('Read-only admin media adapter')
    },
  }
}

export async function loadPublishedSummary(
  storage: PhotoStorage = getPhotoStorage()
): Promise<PublishedSummary> {
  if (!storage.hasPublic) {
    return { photoCount: 0, albumCount: 0, publishedAt: null, hasProtectedRelease: false }
  }
  try {
    const text = await storage.readText('public', 'index.json')
    if (!text) {
      return { photoCount: 0, albumCount: 0, publishedAt: null, hasProtectedRelease: false }
    }
    const parsed = parsePublicCatalog(JSON.parse(text))
    if (!parsed) {
      return { photoCount: 0, albumCount: 0, publishedAt: null, hasProtectedRelease: false }
    }
    return {
      photoCount: parsed.photos.length,
      albumCount: parsed.albums.length,
      publishedAt: parsed.publishedAt ?? null,
      hasProtectedRelease: Boolean(parsed.protectedRelease),
    }
  } catch {
    return { photoCount: 0, albumCount: 0, publishedAt: null, hasProtectedRelease: false }
  }
}

function toAdminAlbum(album: AlbumRecord): AdminAlbum {
  const { passwordHash, ...rest } = album
  return {
    ...rest,
    passwordSet: Boolean(passwordHash),
  }
}

function computeUnpublishedChanges(
  working: WorkingCatalog,
  published: PublishedSummary
): boolean {
  if (working.publishedRevision !== undefined) {
    return working.revision !== working.publishedRevision
  }
  if (!working.publishedAt) {
    return (
      working.photos.some((p) => p.published && !p.archived) ||
      working.albums.some((a) => a.published)
    )
  }
  if (published.publishedAt && published.publishedAt !== working.publishedAt) {
    return true
  }
  return false
}

export async function buildAdminCatalogResponse(
  working: WorkingCatalog,
  storage: PhotoStorage = getPhotoStorage()
): Promise<AdminCatalogResponse> {
  const publishedSummary = await loadPublishedSummary(storage)
  const caps = getAdminCapabilities(storage)
  return {
    version: 1,
    revision: working.revision,
    publishedRevision: working.publishedRevision,
    publishedAt: working.publishedAt,
    hasUnpublishedChanges: computeUnpublishedChanges(working, publishedSummary),
    photostreamOrder: working.photostreamOrder ? [...working.photostreamOrder] : [],
    photos: working.photos,
    albums: working.albums.map(toAdminAlbum),
    publishedSummary,
    ...caps,
  }
}

export interface IngestUploadOptions {
  filename: string
  publish?: boolean
  downloadable?: boolean
  albumId?: string
  caption?: string
  alt?: string
  location?: string
  tags?: string[]
  capturedDate?: string
  fileCreatedAt?: string
  fileUpdatedAt?: string
}

export async function ingestAndAddPhoto(
  buffer: Buffer,
  options: IngestUploadOptions,
  storage: PhotoStorage = getPhotoStorage()
): Promise<{ photo: PhotoRecord; catalog: AdminCatalogResponse }> {
  assertWritableStorage(storage)

  let processed
  try {
    processed = await processImageUpload(buffer, {
      overrideDate: options.capturedDate,
      fileCreatedAt: options.fileCreatedAt,
      fileUpdatedAt: options.fileUpdatedAt,
    })
  } catch (err) {
    if (err instanceof ImageValidationError) {
      throw new AdminError(err.status, err.message)
    }
    throw err
  }

  const id = generateId()
  await Promise.all([
    writeWorkingMedia(id, '640.jpg', processed.variants['640.jpg'], storage),
    writeWorkingMedia(id, '1280.jpg', processed.variants['1280.jpg'], storage),
    writeWorkingMedia(id, '2560.jpg', processed.variants['2560.jpg'], storage),
  ])

  const safeFilename = path
    .basename(options.filename || `${id}.jpg`)
    .replace(/[\r\n\0]/g, '')
    .slice(0, 180)
  const location = sanitizeLocation(options.location)
  const nowIso = new Date().toISOString()
  const photo: PhotoRecord = {
    id,
    filename: safeFilename || `${id}.jpg`,
    alt: (options.alt || '').trim().slice(0, 1000),
    caption: (options.caption || '').trim().slice(0, 2000),
    ...(location ? { location } : {}),
    ...(processed.coordinates ? { coordinates: processed.coordinates } : {}),
    tags: sanitizeTags(options.tags || []),
    published: Boolean(options.publish),
    ...(options.downloadable ? { downloadable: true } : {}),
    uploadedAt: nowIso,
    updatedAt: nowIso,
    ...(processed.fileCreatedAt ? { fileCreatedAt: processed.fileCreatedAt } : {}),
    ...(processed.fileUpdatedAt ? { fileUpdatedAt: processed.fileUpdatedAt } : {}),
    capturedDate: processed.capturedDate,
    width: processed.width,
    height: processed.height,
    kind: 'image',
    exif: processed.exif,
    ...(processed.blurhash ? { blurhash: processed.blurhash } : {}),
  }

  const working = await loadWorkingCatalog(storage)
  working.photos.push(photo)

  if (options.albumId) {
    const album = working.albums.find((a) => a.id === options.albumId)
    if (album && !album.photoIds.includes(id)) {
      album.photoIds.push(id)
    }
  }

  await saveWorkingCatalog(working, storage)
  const catalog = await buildAdminCatalogResponse(working, storage)
  return { photo, catalog }
}

function variantFilesFor(photo: PhotoRecord): PhotoVariant[] {
  return photo.kind === 'video'
    ? ['640.jpg', '1280.jpg', '2560.jpg', 'video.mp4']
    : ['640.jpg', '1280.jpg', '2560.jpg']
}

export async function publishWorkingCatalog(
  storage: PhotoStorage = getPhotoStorage(),
  options: { expectedRevision?: unknown } = {}
): Promise<{
  catalog: AdminCatalogResponse
  summary: PublishSummary
}> {
  assertWritableStorage(storage)
  const hasPublicWrite =
    storage.mode === 'local' ||
    Boolean(
      process.env.PHOTOS_PUBLIC_BLOB_TOKEN?.trim() ||
        process.env.BLOB_READ_WRITE_TOKEN?.trim()
    )
  if (!storage.hasPublic || !hasPublicWrite) {
    throw new AdminError(
      503,
      'PHOTOS_PUBLIC_BLOB_TOKEN is required to publish to the public store.'
    )
  }
  const publicBase = storage.publicMediaBaseUrl()
  if (!publicBase) {
    throw new AdminError(
      503,
      'Could not determine the public media URL. Set PHOTOS_PUBLIC_BLOB_TOKEN or PHOTOS_PUBLIC_BLOB_URL.'
    )
  }

  const working = await loadWorkingCatalog(storage)
  assertExpectedRevision(working, options.expectedRevision)

  const releaseId = generateId()
  const nowIso = new Date().toISOString()
  const publicMediaUrl =
    storage.mode === 'local'
      ? (id: string, variant: string) => `${publicBase}/${id}/${variant}`
      : (id: string, variant: string) => `${publicBase}/photos/${id}/${variant}`

  let plan
  try {
    plan = buildPublication(working, { nowIso, releaseId, publicMediaUrl })
  } catch (err) {
    throw new AdminError(400, err instanceof Error ? err.message : 'Invalid catalog state.')
  }

  const photosById = new Map(working.photos.map((p) => [p.id, p]))
  let uploadedFiles = 0

  const syncBucket = async (bucket: 'public' | 'private', photoIds: string[]) => {
    for (const id of photoIds) {
      const photo = photosById.get(id)
      if (!photo) continue
      for (const file of variantFilesFor(photo)) {
        const destKey = `photos/${id}/${file}`
        const existing = await storage.head(bucket, destKey)
        if (existing) continue
        const bytes = await readWorkingOrPublishedMedia(id, file, storage)
        if (!bytes) {
          throw new AdminError(
            500,
            `Missing derivative ${id}/${file}. Re-upload this item or run \`npm run photos -- push-working\`.`
          )
        }
        await storage.writeBuffer(bucket, destKey, bytes, {
          contentType: variantContentType(file),
          cacheControlMaxAge: bucket === 'public' ? 31536000 : 0,
          allowOverwrite: false,
          multipart: file.endsWith('.mp4'),
        })
        uploadedFiles += 1
      }
    }
  }

  await syncBucket('public', plan.publicPhotoIds)
  await syncBucket('private', plan.protectedPhotoIds)

  // Write the immutable protected release BEFORE updating the public index pointer.
  if (plan.protectedRelease) {
    await storage.writeBuffer(
      'private',
      `releases/${releaseId}.json`,
      Buffer.from(JSON.stringify(plan.protectedRelease), 'utf8'),
      {
        contentType: 'application/json; charset=utf-8',
        cacheControlMaxAge: 0,
        allowOverwrite: false,
      }
    )
  }

  await storage.writeJson('public', 'index.json', plan.publicCatalog)

  working.publishedAt = nowIso
  if (plan.protectedRelease) working.protectedRelease = releaseId
  else delete working.protectedRelease
  await saveWorkingCatalog(working, storage, { markPublished: true })

  const catalog = await buildAdminCatalogResponse(working, storage)
  return {
    catalog,
    summary: {
      publicPhotos: plan.publicPhotoIds.length,
      publicAlbums: plan.publicCatalog.albums.length,
      protectedAlbums: plan.protectedRelease ? plan.protectedRelease.albums.length : 0,
      publishedAt: nowIso,
      uploadedFiles,
    },
  }
}
