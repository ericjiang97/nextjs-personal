import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import {
  MIN_SESSION_SECRET_BYTES,
  SESSION_SECONDS,
  sha256Hex,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './crypto'
import {
  AccessError,
  checkPasswordRateLimit,
  extractSingleCookie,
  getEffectiveOrigin,
  privateJson,
  requireSameOrigin,
  type EffectiveOrigin,
} from './private-access'
import { isPasswordHash, isRecord } from './validation'

const ADMIN_SUBJECT = 'admin'
const ADMIN_COOKIE_PATH = '/api/photos/admin'
const MAX_JSON_BODY_BYTES = 256 * 1024

export type AdminAuthMode = 'password' | 'local-dev' | 'unconfigured'

interface PasswordAuthConfig {
  mode: 'hash' | 'plain'
  value: string
  version: string
  signingSecret: string
}

export class AdminError extends Error {
  readonly status: number
  readonly retryAfter?: number

  constructor(status: number, message: string, retryAfter?: number) {
    super(message)
    this.status = status
    this.retryAfter = retryAfter
  }
}

export function adminErrorResponse(err: unknown): Response {
  if (err instanceof AdminError) {
    const extra: Record<string, string> = {}
    if (err.retryAfter) extra['Retry-After'] = String(err.retryAfter)
    return privateJson({ error: err.message }, extra, err.status)
  }
  if (err instanceof AccessError) {
    const extra: Record<string, string> = {}
    if (err.retryAfter) extra['Retry-After'] = String(err.retryAfter)
    const msg =
      err.status === 403
        ? 'Cross-origin or insecure request rejected.'
        : err.message
    return privateJson({ error: msg }, extra, err.status)
  }
  console.error('[photos/admin]', err)
  return privateJson({ error: 'Internal server error.' }, {}, 500)
}

function getAdminSigningSecret(): string | null {
  const dedicated = process.env.PHOTOS_ADMIN_SESSION_SECRET || ''
  if (Buffer.byteLength(dedicated, 'utf8') >= MIN_SESSION_SECRET_BYTES) {
    return dedicated
  }
  const albumSecret = process.env.ALBUM_SESSION_SECRET || ''
  if (Buffer.byteLength(albumSecret, 'utf8') >= MIN_SESSION_SECRET_BYTES) {
    // Domain-separate admin session signing from private album session cookies.
    return createHmac('sha256', Buffer.from(albumSecret, 'utf8'))
      .update('photo-admin-session-v1', 'utf8')
      .digest('hex')
  }
  return null
}

function hasAnyAdminPasswordEnv(): boolean {
  const rawHash = process.env.PHOTOS_ADMIN_PASSWORD_HASH
  const rawPlain = process.env.PHOTOS_ADMIN_PASSWORD
  return (
    (typeof rawHash === 'string' && rawHash.trim().length > 0) ||
    (typeof rawPlain === 'string' && rawPlain.length > 0)
  )
}

function getPasswordAuthConfig(): PasswordAuthConfig | null {
  const signingSecret = getAdminSigningSecret()
  if (!signingSecret) return null

  const rawHash = process.env.PHOTOS_ADMIN_PASSWORD_HASH?.trim()
  if (rawHash && rawHash.length > 0) {
    if (!isPasswordHash(rawHash)) {
      return null
    }
    return {
      mode: 'hash',
      value: rawHash,
      version: sha256Hex(`hash:${rawHash}`).slice(0, 32),
      signingSecret,
    }
  }

  const rawPlain = process.env.PHOTOS_ADMIN_PASSWORD
  if (typeof rawPlain === 'string' && rawPlain.length > 0) {
    return {
      mode: 'plain',
      value: rawPlain,
      version: sha256Hex(`plain:${rawPlain}`).slice(0, 32),
      signingSecret,
    }
  }

  return null
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '[::1]' ||
    lower === '::1' ||
    lower === '::ffff:127.0.0.1'
  )
}

function stripPort(hostHeader: string): string {
  const trimmed = hostHeader.trim()
  return trimmed.startsWith('[')
    ? trimmed.replace(/\]:\d+$/, ']')
    : trimmed.replace(/:\d+$/, '')
}

/**
 * Local dev convenience: outside production, when no admin password env var is
 * configured and the request arrives over loopback HTTP (allowing Next.js's
 * internal dev-server proxy forwarding headers for loopback only), allow
 * managing `.photos-data/` without a password. State-changing endpoints still
 * require same-origin `Origin` headers.
 */
function isLocalOpenDev(request: Request, effective: EffectiveOrigin): boolean {
  if (process.env.NODE_ENV === 'production') return false
  if (process.env.PHOTOS_ADMIN_REQUIRE_AUTH?.trim().toLowerCase() === 'true') {
    return false
  }
  if (hasAnyAdminPasswordEnv()) return false
  if (!effective.isLocalHttp) return false
  if (request.headers.get('forwarded') !== null) return false

  const rawHost = request.headers.get('host')?.trim() || ''
  if (!rawHost || !isLoopbackHost(stripPort(rawHost))) return false

  const url = new URL(request.url)
  if (!isLoopbackHost(url.hostname)) return false

  const xfh = request.headers.get('x-forwarded-host')
  if (xfh !== null) {
    const hosts = xfh.split(',').map((h) => h.trim()).filter(Boolean)
    if (hosts.length === 0 || hosts.some((h) => !isLoopbackHost(stripPort(h)))) {
      return false
    }
    if (stripPort(hosts[0]).toLowerCase() !== stripPort(rawHost).toLowerCase()) {
      return false
    }
  }

  const xfp = request.headers.get('x-forwarded-proto')
  if (xfp !== null && xfp.split(',')[0]?.trim().toLowerCase() !== 'http') {
    return false
  }

  const xff = request.headers.get('x-forwarded-for')
  if (xff !== null) {
    const ips = xff.split(',').map((ip) => ip.trim()).filter(Boolean)
    if (ips.length === 0 || ips.some((ip) => !isLoopbackHost(ip))) {
      return false
    }
  }

  const usingRemoteBlob =
    process.env.PHOTOS_STORAGE?.trim().toLowerCase() !== 'local' &&
    Boolean(
      process.env.PHOTOS_PUBLIC_BLOB_TOKEN?.trim() ||
        process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
        process.env.PHOTOS_PRIVATE_BLOB_TOKEN?.trim()
    )
  if (usingRemoteBlob) return false

  return true
}

export function adminCookieName(secure: boolean): string {
  return secure ? '__Secure-photo_admin' : 'photo_admin'
}

function buildAdminCookie(
  token: string,
  nowSeconds: number,
  options: { secure: boolean; logout?: boolean }
): string {
  const age = options.logout ? 0 : SESSION_SECONDS
  const expires = new Date((nowSeconds + age) * 1000).toUTCString()
  const parts = [
    `${adminCookieName(options.secure)}=${token}`,
    `Path=${ADMIN_COOKIE_PATH}`,
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${age}`,
    `Expires=${expires}`,
  ]
  if (options.secure) parts.push('Secure')
  return parts.join('; ')
}

export function clearAdminCookieHeader(secure: boolean): string {
  return buildAdminCookie('', Math.floor(Date.now() / 1000), {
    secure,
    logout: true,
  })
}

export function getAdminSessionStatus(request: Request): {
  authenticated: boolean
  authMode: AdminAuthMode
  configIssue?: string
  effective: EffectiveOrigin
} {
  const effective = getEffectiveOrigin(request)
  if (isLocalOpenDev(request, effective)) {
    return { authenticated: true, authMode: 'local-dev', effective }
  }

  const config = getPasswordAuthConfig()
  if (!config) {
    let configIssue =
      'Set PHOTOS_ADMIN_PASSWORD_HASH (or PHOTOS_ADMIN_PASSWORD) and a 32+ byte ALBUM_SESSION_SECRET (or PHOTOS_ADMIN_SESSION_SECRET).'
    const rawHash = process.env.PHOTOS_ADMIN_PASSWORD_HASH?.trim()
    if (rawHash && !isPasswordHash(rawHash)) {
      configIssue =
        'PHOTOS_ADMIN_PASSWORD_HASH must be an scrypt$16384$8$5$... hash (generate one with `npm run photos -- hash-password`).'
    } else if (hasAnyAdminPasswordEnv() && !getAdminSigningSecret()) {
      configIssue =
        'Set ALBUM_SESSION_SECRET or PHOTOS_ADMIN_SESSION_SECRET to at least 32 bytes.'
    }
    return { authenticated: false, authMode: 'unconfigured', configIssue, effective }
  }

  if (!effective.isHttps && !effective.isLocalHttp) {
    return { authenticated: false, authMode: 'password', effective }
  }

  const token = extractSingleCookie(
    request.headers.get('cookie'),
    adminCookieName(effective.isHttps)
  )
  if (!token) {
    return { authenticated: false, authMode: 'password', effective }
  }
  const now = Math.floor(Date.now() / 1000)
  const valid = verifySessionToken(
    config.signingSecret,
    token,
    ADMIN_SUBJECT,
    config.version,
    now
  )
  return { authenticated: valid, authMode: 'password', effective }
}

export function requireAdmin(
  request: Request,
  options: { mutate?: boolean } = {}
): { authMode: 'password' | 'local-dev'; effective: EffectiveOrigin } {
  const effective = requireSameOrigin(request, {
    requireOriginHeader: Boolean(options.mutate),
  })
  const status = getAdminSessionStatus(request)
  if (status.authMode === 'unconfigured') {
    throw new AdminError(503, status.configIssue || 'Photo Manager authentication is not configured.')
  }
  if (!status.authenticated) {
    throw new AdminError(401, 'Sign in to access the Photo Manager.')
  }
  return { authMode: status.authMode, effective }
}

function verifyPlainPassword(candidate: string, expected: string): boolean {
  const a = createHash('sha256').update(candidate, 'utf8').digest()
  const b = createHash('sha256').update(expected, 'utf8').digest()
  return timingSafeEqual(a, b)
}

export async function loginAdmin(
  request: Request
): Promise<{ setCookie: string; authMode: 'password' }> {
  const effective = requireSameOrigin(request, { requireOriginHeader: true })
  const config = getPasswordAuthConfig()
  if (!config) {
    const status = getAdminSessionStatus(request)
    throw new AdminError(503, status.configIssue || 'Photo Manager authentication is not configured.')
  }

  await checkPasswordRateLimit(request, ADMIN_SUBJECT)

  const body = await readJsonObject(request, 4096)
  if (typeof body.password !== 'string' || body.password.length === 0) {
    throw new AdminError(400, 'Enter the admin password.')
  }

  const ok =
    config.mode === 'hash'
      ? verifyPassword(body.password, config.value)
      : verifyPlainPassword(body.password, config.value)

  if (!ok) {
    throw new AdminError(401, 'Incorrect password.')
  }

  const now = Math.floor(Date.now() / 1000)
  const token = signSessionToken(config.signingSecret, ADMIN_SUBJECT, config.version, now)
  return {
    setCookie: buildAdminCookie(token, now, { secure: effective.isHttps }),
    authMode: 'password',
  }
}

export async function readJsonObject(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES
): Promise<Record<string, unknown>> {
  const contentType = request.headers
    .get('content-type')
    ?.split(';')[0]
    ?.trim()
    .toLowerCase()
  if (contentType !== 'application/json') {
    throw new AdminError(415, 'Expected application/json request body.')
  }

  const contentLength = request.headers.get('content-length')
  if (
    contentLength !== null &&
    (!/^\d+$/.test(contentLength) || Number(contentLength) > maxBytes)
  ) {
    throw new AdminError(413, 'Request body is too large.')
  }

  const reader = request.body?.getReader()
  if (!reader) {
    throw new AdminError(400, 'Missing request body.')
  }

  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel()
        throw new AdminError(413, 'Request body is too large.')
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
    throw new AdminError(400, 'Invalid JSON body.')
  }

  if (!isRecord(parsed)) {
    throw new AdminError(400, 'Expected a JSON object.')
  }
  return parsed
}
