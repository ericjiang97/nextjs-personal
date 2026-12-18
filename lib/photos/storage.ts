import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import {
  BlobNotFoundError,
  del as blobDel,
  get as blobGet,
  head as blobHead,
  put as blobPut,
} from '@vercel/blob'
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'
import type { PhotoVariant } from './types'

export type StorageBucket = 'public' | 'private'

export interface ByteRange {
  start: number
  end: number
}

export interface StoredObjectHead {
  size: number
  contentType: string
  etag?: string
}

export interface StoredObjectStream {
  stream: ReadableStream<Uint8Array>
  size: number
  contentType: string
  /** Populated when upstream returned a partial (206) response matching the range. */
  contentRange?: string
  contentLength?: number
}

export interface PhotoStorage {
  readonly mode: 'vercel-blob' | 'local' | 'unconfigured'
  readonly hasPublic: boolean
  readonly hasPrivate: boolean
  /** Base URL for publicly addressed media, e.g. `https://<id>.public.blob.vercel-storage.com` or `/photos/media`. */
  publicMediaBaseUrl(): string
  readText(bucket: StorageBucket, key: string): Promise<string | null>
  readBuffer(bucket: StorageBucket, key: string): Promise<Buffer | null>
  head(bucket: StorageBucket, key: string): Promise<StoredObjectHead | null>
  openStream(
    bucket: StorageBucket,
    key: string,
    range?: ByteRange
  ): Promise<StoredObjectStream | null>
  writeJson(bucket: StorageBucket, key: string, value: unknown): Promise<void>
  writeBuffer(
    bucket: StorageBucket,
    key: string,
    body: Buffer | Uint8Array,
    options: {
      contentType: string
      cacheControlMaxAge?: number
      allowOverwrite?: boolean
      multipart?: boolean
    }
  ): Promise<void>
  deleteObject(bucket: StorageBucket, key: string): Promise<void>
  createPrivateUploadToken?(
    key: string,
    options: {
      contentType: string
      maxBytes: number
      validUntilMs: number
    }
  ): Promise<string>
}

export function variantContentType(variant: PhotoVariant | string): string {
  if (variant.endsWith('.mp4')) return 'video/mp4'
  if (variant.endsWith('.jpg') || variant.endsWith('.jpeg')) return 'image/jpeg'
  if (variant.endsWith('.png')) return 'image/png'
  if (variant.endsWith('.json')) return 'application/json; charset=utf-8'
  return 'application/octet-stream'
}

function normalizeKey(key: string): string {
  const cleaned = key.replace(/^\/+/, '')
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\') || cleaned.includes('\0')) {
    throw new Error(`Invalid storage key: ${key}`)
  }
  return cleaned
}

export function resolveLocalDir(): string {
  const custom = process.env.PHOTOS_LOCAL_DIR?.trim()
  return custom ? path.resolve(custom) : path.resolve(process.cwd(), '.photos-data')
}

function derivePublicBlobBaseUrl(token: string | undefined, explicitUrl: string | undefined): string {
  if (explicitUrl && explicitUrl.trim()) {
    return explicitUrl.trim().replace(/\/+$/, '')
  }
  // Vercel Blob tokens follow `vercel_blob_rw_<storeId>_<secret>`.
  if (token) {
    const match = /^vercel_blob_rw_([a-zA-Z0-9]+)_/.exec(token.trim())
    if (match) {
      return `https://${match[1].toLowerCase()}.public.blob.vercel-storage.com`
    }
  }
  return ''
}

function createLocalStorage(rootDir: string): PhotoStorage {
  const resolveFile = (bucket: StorageBucket, key: string): string => {
    const safeKey = normalizeKey(key)
    const bucketRoot = path.resolve(rootDir, bucket)
    const full = path.resolve(bucketRoot, safeKey)
    if (full !== bucketRoot && !full.startsWith(bucketRoot + path.sep)) {
      throw new Error('Path traversal rejected')
    }
    return full
  }

  return {
    mode: 'local',
    hasPublic: true,
    hasPrivate: true,
    publicMediaBaseUrl: () => '/photos/media',
    async readText(bucket, key) {
      try {
        return await readFile(resolveFile(bucket, key), 'utf8')
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
        throw err
      }
    },
    async readBuffer(bucket, key) {
      try {
        return await readFile(resolveFile(bucket, key))
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
        throw err
      }
    },
    async head(bucket, key) {
      try {
        const info = await stat(resolveFile(bucket, key))
        if (!info.isFile()) return null
        return {
          size: info.size,
          contentType: variantContentType(key),
          etag: `"${info.size}-${Math.trunc(info.mtimeMs)}"`,
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
        throw err
      }
    },
    async openStream(bucket, key, range) {
      const filePath = resolveFile(bucket, key)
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
      const stream = Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>
      const contentLength = range ? range.end - range.start + 1 : info.size
      return {
        stream,
        size: info.size,
        contentType: variantContentType(key),
        contentLength,
        contentRange: range ? `bytes ${range.start}-${range.end}/${info.size}` : undefined,
      }
    },
    async writeJson(bucket, key, value) {
      const filePath = resolveFile(bucket, key)
      await mkdir(path.dirname(filePath), { recursive: true })
      const tmp = `${filePath}.${randomBytes(6).toString('hex')}.tmp`
      await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
      await rename(tmp, filePath)
    },
    async writeBuffer(bucket, key, body) {
      const filePath = resolveFile(bucket, key)
      await mkdir(path.dirname(filePath), { recursive: true })
      await writeFile(filePath, body)
    },
    async deleteObject(bucket, key) {
      try {
        await rm(resolveFile(bucket, key), { force: true })
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return
        throw err
      }
    },
  }
}

function isNotFoundError(err: unknown): boolean {
  if (err instanceof BlobNotFoundError) return true
  if (err && typeof err === 'object' && 'name' in err && err.name === 'BlobNotFoundError') {
    return true
  }
  return false
}

async function readStreamToText(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text()
}

async function readStreamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  return Buffer.from(await new Response(stream).arrayBuffer())
}

function createVercelBlobStorage(options: {
  publicToken?: string
  publicBaseUrl: string
  privateToken?: string
}): PhotoStorage {
  const { publicToken, publicBaseUrl, privateToken } = options
  const hasPublic = Boolean(publicToken || publicBaseUrl)
  const hasPrivate = Boolean(privateToken)

  return {
    mode: 'vercel-blob',
    hasPublic,
    hasPrivate,
    publicMediaBaseUrl: () => publicBaseUrl,

    async readText(bucket, key) {
      const safeKey = normalizeKey(key)
      if (bucket === 'public') {
        if (!hasPublic) return null
        if (publicToken) {
          const result = await blobGet(safeKey, {
            access: 'public',
            token: publicToken,
            useCache: false,
            headers: { 'Cache-Control': 'no-cache' },
          })
          if (!result || result.statusCode !== 200) return null
          return readStreamToText(result.stream)
        }
        const res = await fetch(`${publicBaseUrl}/${safeKey}`, {
          cache: 'no-store',
        })
        if (res.status === 404) return null
        if (!res.ok) {
          throw new Error(`Failed to fetch public blob ${safeKey}: ${res.status}`)
        }
        return res.text()
      }

      if (!privateToken) {
        throw new Error('Private photo store is not configured')
      }
      try {
        const result = await blobGet(safeKey, {
          access: 'private',
          token: privateToken,
          useCache: false,
        })
        if (!result || result.statusCode !== 200) return null
        return readStreamToText(result.stream)
      } catch (err) {
        if (isNotFoundError(err)) return null
        throw err
      }
    },

    async readBuffer(bucket, key) {
      const safeKey = normalizeKey(key)
      const token = bucket === 'public' ? publicToken : privateToken
      if (!token) {
        if (bucket === 'public' && publicBaseUrl) {
          const res = await fetch(`${publicBaseUrl}/${safeKey}`, { cache: 'no-store' })
          if (res.status === 404) return null
          if (!res.ok) throw new Error(`Failed to fetch public blob ${safeKey}: ${res.status}`)
          return Buffer.from(await res.arrayBuffer())
        }
        return null
      }
      try {
        const result = await blobGet(safeKey, {
          access: bucket,
          token,
          useCache: false,
        })
        if (!result || result.statusCode !== 200) return null
        return readStreamToBuffer(result.stream)
      } catch (err) {
        if (isNotFoundError(err)) return null
        throw err
      }
    },

    async head(bucket, key) {
      const safeKey = normalizeKey(key)
      const token = bucket === 'public' ? publicToken : privateToken
      if (!token) {
        if (bucket === 'public' && publicBaseUrl) {
          const res = await fetch(`${publicBaseUrl}/${safeKey}`, {
            method: 'HEAD',
            cache: 'no-store',
          })
          if (res.status === 404) return null
          if (!res.ok) throw new Error(`HEAD ${safeKey} failed: ${res.status}`)
          const size = Number(res.headers.get('content-length') || 0)
          return {
            size,
            contentType: res.headers.get('content-type') || variantContentType(safeKey),
            etag: res.headers.get('etag') || undefined,
          }
        }
        return null
      }
      try {
        const meta = await blobHead(safeKey, { token })
        return {
          size: meta.size,
          contentType: meta.contentType || variantContentType(safeKey),
          etag: meta.etag,
        }
      } catch (err) {
        if (isNotFoundError(err)) return null
        throw err
      }
    },

    async openStream(bucket, key, range) {
      const safeKey = normalizeKey(key)
      const token = bucket === 'public' ? publicToken : privateToken
      if (!token) return null
      const headers: Record<string, string> = {}
      if (range) {
        headers.Range = `bytes=${range.start}-${range.end}`
      }
      const result = await blobGet(safeKey, {
        access: bucket,
        token,
        useCache: false,
        headers,
      })
      if (!result || result.statusCode !== 200) return null
      const contentRange = result.headers.get('content-range') || undefined
      const rawLength = result.headers.get('content-length')
      const contentLength = rawLength ? Number.parseInt(rawLength, 10) : result.blob.size
      return {
        stream: result.stream,
        size: result.blob.size,
        contentType: result.blob.contentType || variantContentType(safeKey),
        contentRange,
        contentLength: Number.isFinite(contentLength) ? contentLength : undefined,
      }
    },

    async writeJson(bucket, key, value) {
      const safeKey = normalizeKey(key)
      const token = bucket === 'public' ? publicToken : privateToken
      if (!token) {
        throw new Error(`Missing Vercel Blob token for ${bucket} store`)
      }
      await blobPut(safeKey, JSON.stringify(value, null, 2), {
        access: bucket,
        token,
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json; charset=utf-8',
        cacheControlMaxAge: 0,
      })
    },

    async writeBuffer(bucket, key, body, opts) {
      const safeKey = normalizeKey(key)
      const token = bucket === 'public' ? publicToken : privateToken
      if (!token) {
        throw new Error(`Missing Vercel Blob token for ${bucket} store`)
      }
      await blobPut(safeKey, Buffer.from(body), {
        access: bucket,
        token,
        addRandomSuffix: false,
        allowOverwrite: opts.allowOverwrite ?? true,
        contentType: opts.contentType,
        cacheControlMaxAge: opts.cacheControlMaxAge ?? 0,
        multipart: opts.multipart,
      })
    },

    async deleteObject(bucket, key) {
      const safeKey = normalizeKey(key)
      const token = bucket === 'public' ? publicToken : privateToken
      if (!token) return
      try {
        await blobDel(safeKey, { token })
      } catch (err) {
        if (isNotFoundError(err)) return
        throw err
      }
    },

    async createPrivateUploadToken(key, opts) {
      const safeKey = normalizeKey(key)
      if (!privateToken) {
        throw new Error('Missing Vercel Blob token for private store')
      }
      return generateClientTokenFromReadWriteToken({
        token: privateToken,
        pathname: safeKey,
        allowedContentTypes: [opts.contentType],
        maximumSizeInBytes: opts.maxBytes,
        validUntil: opts.validUntilMs,
        addRandomSuffix: false,
        allowOverwrite: false,
      })
    },
  }
}

const unconfiguredStorage: PhotoStorage = {
  mode: 'unconfigured',
  hasPublic: false,
  hasPrivate: false,
  publicMediaBaseUrl: () => '',
  async readText() {
    return null
  },
  async readBuffer() {
    return null
  },
  async head() {
    return null
  },
  async openStream() {
    return null
  },
  async writeJson() {
    throw new Error('Photo storage is not configured')
  },
  async writeBuffer() {
    throw new Error('Photo storage is not configured')
  },
  async deleteObject() {
    throw new Error('Photo storage is not configured')
  },
}

/**
 * Resolves the active photo storage backend:
 * 1. Explicit `PHOTOS_STORAGE=local` uses `.photos-data/` (or `PHOTOS_LOCAL_DIR`).
 * 2. Vercel Blob tokens/URL (`PHOTOS_PUBLIC_BLOB_TOKEN`, `BLOB_READ_WRITE_TOKEN`,
 *    `PHOTOS_PUBLIC_BLOB_URL`, `PHOTOS_PRIVATE_BLOB_TOKEN`) enable the two-store
 *    Vercel Blob adapter (public and private tokens are kept strictly separate).
 * 3. Outside production, defaults to local filesystem storage for easy dev previews.
 * 4. In production without configuration, fails closed (`unconfigured`).
 */
export function getPhotoStorage(): PhotoStorage {
  if (process.env.PHOTOS_STORAGE?.trim().toLowerCase() === 'local') {
    return createLocalStorage(resolveLocalDir())
  }

  const publicToken =
    process.env.PHOTOS_PUBLIC_BLOB_TOKEN?.trim() ||
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
    undefined
  const publicBaseUrl = derivePublicBlobBaseUrl(
    publicToken,
    process.env.PHOTOS_PUBLIC_BLOB_URL
  )
  const privateToken = process.env.PHOTOS_PRIVATE_BLOB_TOKEN?.trim() || undefined

  if (publicToken || publicBaseUrl || privateToken) {
    return createVercelBlobStorage({
      publicToken,
      publicBaseUrl,
      privateToken,
    })
  }

  if (process.env.NODE_ENV !== 'production') {
    return createLocalStorage(resolveLocalDir())
  }

  return unconfiguredStorage
}

export function isLocalMediaEnabled(): boolean {
  return getPhotoStorage().mode === 'local'
}
