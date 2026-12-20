import {
  buildSessionCookie,
  MIN_SESSION_SECRET_BYTES,
  sessionCookieName,
  sha256Hex,
  signSessionToken,
  verifySessionToken,
} from './crypto'
import { getPhotoStorage, type ByteRange, type PhotoStorage } from './storage'
import type {
  ProtectedAlbumRecord,
  ProtectedRelease,
  PublicCatalog,
  PublishedPhoto,
} from './types'
import {
  isHexId,
  isLinkKey,
  isRecord,
  parseProtectedRelease,
} from './validation'

const BODY_LIMIT_BYTES = 4096
const GLOBAL_LOGIN_LIMIT_PER_MIN = 30
const IP_LOGIN_LIMIT_PER_MIN = 5

export const PRIVATE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'private, no-store, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
  Pragma: 'no-cache',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Cookie, Origin',
}

export class AccessError extends Error {
  readonly status: number
  readonly retryAfter?: number

  constructor(status: number, retryAfter?: number) {
    super(
      status === 401
        ? 'Authentication required.'
        : status === 404
          ? 'Not found.'
          : status === 429
            ? 'Too many attempts. Please wait a minute and try again.'
            : 'Request unavailable.'
    )
    this.status = status
    this.retryAfter = retryAfter
  }
}

export function privateResponse(
  status: number,
  body: BodyInit | null = null,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(body, {
    status,
    headers: {
      ...PRIVATE_SECURITY_HEADERS,
      ...extraHeaders,
    },
  })
}

export function privateJson(
  value: unknown,
  extraHeaders: Record<string, string> = {},
  status = 200
): Response {
  return privateResponse(status, JSON.stringify(value), {
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders,
  })
}

export function privateErrorResponse(err: unknown): Response {
  const status = err instanceof AccessError ? err.status : 503
  const message =
    err instanceof AccessError ? err.message : 'Request unavailable.'
  const extra: Record<string, string> = {
    'Content-Type': 'text/plain; charset=utf-8',
  }
  if (err instanceof AccessError && err.retryAfter) {
    extra['Retry-After'] = String(err.retryAfter)
  }
  return privateResponse(status, message, extra)
}

export interface EffectiveOrigin {
  origin: string
  protocol: string
  hostname: string
  isHttps: boolean
  isLocalHttp: boolean
}

export function getEffectiveOrigin(request: Request): EffectiveOrigin {
  const url = new URL(request.url)
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase()
  const forwardedHost = request.headers
    .get('x-forwarded-host')
    ?.split(',')[0]
    ?.trim()
  const host = forwardedHost || request.headers.get('host')?.trim() || url.host
  const protocol = forwardedProto ? `${forwardedProto}:` : url.protocol
  const hostname = host.replace(/:\d+$/, '').toLowerCase()
  const isHttps = protocol === 'https:'
  const isLocalHttp =
    !isHttps &&
    process.env.NODE_ENV !== 'production' &&
    (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]')
  return {
    origin: `${protocol}//${host}`,
    protocol,
    hostname,
    isHttps,
    isLocalHttp,
  }
}

export function requireSecureTransport(request: Request): EffectiveOrigin {
  const effective = getEffectiveOrigin(request)
  if (!effective.isHttps && !effective.isLocalHttp) {
    throw new AccessError(403)
  }
  return effective
}

export function requireSameOrigin(
  request: Request,
  options: { requireOriginHeader?: boolean } = {}
): EffectiveOrigin {
  const effective = requireSecureTransport(request)
  const origin = request.headers.get('origin')
  if (origin !== null && origin !== effective.origin) {
    throw new AccessError(403)
  }
  if (options.requireOriginHeader && origin !== effective.origin) {
    throw new AccessError(403)
  }
  const secFetchSite = request.headers.get('sec-fetch-site')
  if (secFetchSite === 'cross-site') {
    throw new AccessError(403)
  }
  return effective
}

export function getSessionSecret(): string {
  const secret = process.env.ALBUM_SESSION_SECRET || ''
  if (Buffer.byteLength(secret, 'utf8') < MIN_SESSION_SECRET_BYTES) {
    throw new AccessError(503)
  }
  return secret
}

export function isSessionSecretConfigured(): boolean {
  const secret = process.env.ALBUM_SESSION_SECRET || ''
  return Buffer.byteLength(secret, 'utf8') >= MIN_SESSION_SECRET_BYTES
}

/**
 * Resolves a protected album strictly via the public `index.json` `protectedRelease`
 * pointer. Never lets a URL parameter, cookie, or old session choose a release.
 */
export async function getCurrentProtectedAlbum(
  albumId: string,
  storage: PhotoStorage = getPhotoStorage()
): Promise<{ album: ProtectedAlbumRecord; release: ProtectedRelease }> {
  if (!isHexId(albumId)) throw new AccessError(404)
  if (!storage.hasPublic || !storage.hasPrivate) throw new AccessError(503)

  const indexText = await storage.readText('public', 'index.json')
  if (indexText === null) throw new AccessError(404)

  let indexRaw: unknown
  try {
    indexRaw = JSON.parse(indexText)
  } catch {
    throw new AccessError(503)
  }
  if (!isRecord(indexRaw)) throw new AccessError(503)
  if (indexRaw.protectedRelease === undefined) throw new AccessError(404)
  if (!isHexId(indexRaw.protectedRelease)) throw new AccessError(503)

  const releaseText = await storage.readText(
    'private',
    `releases/${indexRaw.protectedRelease}.json`
  )
  if (releaseText === null) throw new AccessError(503)

  let releaseRaw: unknown
  try {
    releaseRaw = JSON.parse(releaseText)
  } catch {
    throw new AccessError(503)
  }
  const release = parseProtectedRelease(releaseRaw)
  if (!release) throw new AccessError(503)

  const matches = release.albums.filter((a) => a.id === albumId)
  if (matches.length > 1) throw new AccessError(503)
  const album = matches[0]
  if (!album) throw new AccessError(404)

  return { album, release }
}

export function extractSingleCookie(
  cookieHeader: string | null,
  name: string
): string | null {
  if (!cookieHeader) return null
  const prefix = `${name}=`
  const matches = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(prefix))
  // Reject duplicate cookies rather than relying on browser/path ordering.
  if (matches.length !== 1) return null
  return matches[0].slice(prefix.length)
}

export function isAuthorizedCookieHeader(
  cookieHeader: string | null,
  album: ProtectedAlbumRecord,
  options: { secure: boolean; nowSeconds?: number }
): boolean {
  const secret = process.env.ALBUM_SESSION_SECRET || ''
  if (Buffer.byteLength(secret, 'utf8') < MIN_SESSION_SECRET_BYTES) return false
  const name = sessionCookieName(album.id, options.secure)
  const token = extractSingleCookie(cookieHeader, name)
  if (!token) return false
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000)
  return verifySessionToken(secret, token, album.id, album.accessVersion, now)
}

export function requireAuthorizedRequest(
  request: Request,
  album: ProtectedAlbumRecord,
  secure: boolean
): void {
  const secret = getSessionSecret()
  const name = sessionCookieName(album.id, secure)
  const token = extractSingleCookie(request.headers.get('cookie'), name)
  if (!token) throw new AccessError(401)
  const now = Math.floor(Date.now() / 1000)
  if (!verifySessionToken(secret, token, album.id, album.accessVersion, now)) {
    throw new AccessError(401)
  }
}

export function createSessionCookieHeader(
  album: ProtectedAlbumRecord,
  options: { secure: boolean }
): string {
  const secret = getSessionSecret()
  const now = Math.floor(Date.now() / 1000)
  const token = signSessionToken(secret, album.id, album.accessVersion, now)
  return buildSessionCookie(album.id, token, now, { secure: options.secure })
}

export function clearSessionCookieHeader(
  albumId: string,
  options: { secure: boolean }
): string {
  const now = Math.floor(Date.now() / 1000)
  return buildSessionCookie(albumId, '', now, {
    secure: options.secure,
    logout: true,
  })
}

export async function readLoginCredential(
  request: Request,
  access: 'link' | 'password'
): Promise<string> {
  const contentType = request.headers
    .get('content-type')
    ?.split(';')[0]
    ?.trim()
    .toLowerCase()
  if (contentType !== 'application/json') throw new AccessError(415)

  const contentLength = request.headers.get('content-length')
  if (
    contentLength !== null &&
    (!/^\d+$/.test(contentLength) || Number(contentLength) > BODY_LIMIT_BYTES)
  ) {
    throw new AccessError(413)
  }

  const reader = request.body?.getReader()
  if (!reader) throw new AccessError(400)

  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > BODY_LIMIT_BYTES) {
        await reader.cancel()
        throw new AccessError(413)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(merged))
  } catch {
    throw new AccessError(400)
  }

  const field = access === 'link' ? 'key' : 'password'
  if (!isRecord(parsed) || typeof parsed[field] !== 'string') {
    throw new AccessError(400)
  }
  const value = parsed[field] as string
  if (access === 'link' && !isLinkKey(value)) {
    throw new AccessError(400)
  }
  // Exact UTF-8: deliberately no trim or Unicode normalization.
  return value
}

// Per-instance fallback rate limiter when Upstash/Vercel KV is not configured.
const memoryWindows = new Map<string, { window: number; count: number }>()

function checkMemoryWindow(key: string, limit: number, window: number): boolean {
  if (memoryWindows.size > 2000) {
    for (const [k, entry] of memoryWindows) {
      if (entry.window < window) memoryWindows.delete(k)
    }
  }
  const existing = memoryWindows.get(key)
  const count = existing && existing.window === window ? existing.count + 1 : 1
  if (count > limit) return false
  memoryWindows.set(key, { window, count })
  return true
}

function getRedisRestConfig(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    process.env.KV_REST_API_URL?.trim()
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    process.env.KV_REST_API_TOKEN?.trim()
  if (!url || !token) return null
  return { url: url.replace(/\/+$/, ''), token }
}

async function incrementRedisWindow(
  redis: { url: string; token: string },
  key: string
): Promise<number> {
  const res = await fetch(`${redis.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${redis.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([
      ['INCR', key],
      ['EXPIRE', key, 65],
    ]),
    cache: 'no-store',
  })
  if (!res.ok) throw new AccessError(503)
  const payload = (await res.json()) as Array<{ result?: unknown }>
  const count = Number(payload?.[0]?.result)
  if (!Number.isFinite(count)) throw new AccessError(503)
  return count
}

function extractClientIp(request: Request): string {
  const candidates = [
    request.headers.get('x-real-ip'),
    request.headers.get('x-forwarded-for')?.split(',')[0],
    request.headers.get('cf-connecting-ip'),
  ]
  for (const candidate of candidates) {
    const trimmed = candidate?.trim()
    if (trimmed && trimmed.length <= 64) return trimmed
  }
  return 'unknown'
}

export async function checkPasswordRateLimit(
  request: Request,
  albumId: string
): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  const window = Math.floor(now / 60)
  const ipHash = sha256Hex(extractClientIp(request))
  const globalKey = `photo:auth:${albumId}:global:${window}`
  const ipKey = `photo:auth:${albumId}:ip:${ipHash}:${window}`

  const redis = getRedisRestConfig()
  if (redis) {
    const [globalCount, ipCount] = await Promise.all([
      incrementRedisWindow(redis, globalKey),
      incrementRedisWindow(redis, ipKey),
    ])
    if (
      globalCount > GLOBAL_LOGIN_LIMIT_PER_MIN ||
      ipCount > IP_LOGIN_LIMIT_PER_MIN
    ) {
      throw new AccessError(429, 60)
    }
    return
  }

  if (
    !checkMemoryWindow(globalKey, GLOBAL_LOGIN_LIMIT_PER_MIN, window) ||
    !checkMemoryWindow(ipKey, IP_LOGIN_LIMIT_PER_MIN, window)
  ) {
    throw new AccessError(429, 60)
  }
}

/**
 * Explicitly whitelists every field returned for an unlocked private album and
 * rewrites all media URLs to the authenticated gateway route.
 */
export function buildPrivateCatalog(
  album: ProtectedAlbumRecord,
  release: ProtectedRelease
): PublicCatalog {
  const photosById = new Map(release.photos.map((p) => [p.id, p]))
  const mediaPrefix = `/photos/private/${album.id}/media`

  const photos: PublishedPhoto[] = album.photoIds.map((photoId) => {
    const source = photosById.get(photoId)
    if (!source) throw new AccessError(503)
    const isVideo = source.kind === 'video'
    const item: PublishedPhoto = {
      id: source.id,
      alt: source.alt,
      caption: source.caption,
      tags: [...source.tags],
      uploadedAt: source.uploadedAt,
      capturedDate: source.capturedDate,
      width: source.width,
      height: source.height,
      exif: { ...source.exif },
      thumbnail: `${mediaPrefix}/${photoId}/640.jpg`,
      src: `${mediaPrefix}/${photoId}/${isVideo ? 'video.mp4' : '2560.jpg'}`,
    }
    if (!isVideo) item.medium = `${mediaPrefix}/${photoId}/1280.jpg`
    if (source.updatedAt) item.updatedAt = source.updatedAt
    if (source.fileCreatedAt) item.fileCreatedAt = source.fileCreatedAt
    if (source.fileUpdatedAt) item.fileUpdatedAt = source.fileUpdatedAt
    if (source.location) item.location = source.location
    if (source.coordinates) item.coordinates = source.coordinates
    if (source.blurhash) item.blurhash = source.blurhash
    if (source.downloadable) item.downloadable = true
    if (source.kind) item.kind = source.kind
    if (isVideo && source.duration) item.duration = source.duration
    return item
  })

  return {
    version: 1,
    photos,
    albums: [
      {
        id: album.id,
        title: album.title,
        slug: album.slug,
        description: album.description,
        published: true,
        access: album.access,
        photoIds: [...album.photoIds],
        coverId: album.coverId,
      },
    ],
  }
}

export function parseSingleByteRange(
  headerValue: string,
  totalSize: number
): ByteRange | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(headerValue.trim())
  if (!match || (!match[1] && !match[2])) return null
  let start: number
  let end: number
  if (!match[1]) {
    const suffix = Number(match[2])
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null
    start = Math.max(0, totalSize - suffix)
    end = totalSize - 1
  } else {
    start = Number(match[1])
    end = match[2] ? Number(match[2]) : totalSize - 1
  }
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= totalSize ||
    end < start
  ) {
    return null
  }
  return { start, end: Math.min(end, totalSize - 1) }
}
