import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'
import { isRecord, SCRYPT_HASH_RE } from './validation'

export const SESSION_SECONDS = 12 * 60 * 60
export const MIN_SESSION_SECRET_BYTES = 32

const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 5
const SCRYPT_KEYLEN = 32
const SCRYPT_MAXMEM = 32 * 1024 * 1024

export function generateId(): string {
  return randomBytes(16).toString('hex')
}

export function generateLinkToken(): string {
  return randomBytes(32).toString('hex')
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

export function hashLinkToken(token: string): string {
  return sha256Hex(token)
}

export function verifyLinkToken(token: string, expectedHashHex: string): boolean {
  const digest = createHash('sha256').update(token, 'utf8').digest()
  const expected = Buffer.from(expectedHashHex, 'hex')
  if (digest.length !== expected.length) return false
  return timingSafeEqual(digest, expected)
}

/**
 * OWASP 16 MiB scrypt profile matching hugomd/blog photo-access:
 * `scrypt$16384$8$5$<16-byte-hex-salt>$<32-byte-hex-key>`
 */
export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const derived = scryptSync(Buffer.from(password, 'utf8'), salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  })
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const match = SCRYPT_HASH_RE.exec(stored)
  if (!match) return false
  const salt = Buffer.from(match[1], 'hex')
  const expected = Buffer.from(match[2], 'hex')
  const derived = scryptSync(Buffer.from(password, 'utf8'), salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  })
  if (derived.length !== expected.length) return false
  return timingSafeEqual(derived, expected)
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64url')
}

function fromBase64Url(value: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null
  try {
    return Buffer.from(value, 'base64url')
  } catch {
    return null
  }
}

export interface AlbumSessionClaims {
  album: string
  version: string
  exp: number
}

export function signSessionToken(
  secret: string,
  albumId: string,
  accessVersion: string,
  nowSeconds: number
): string {
  const claims: AlbumSessionClaims = {
    album: albumId,
    version: accessVersion,
    exp: nowSeconds + SESSION_SECONDS,
  }
  const payload = toBase64Url(Buffer.from(JSON.stringify(claims), 'utf8'))
  const sig = createHmac('sha256', Buffer.from(secret, 'utf8'))
    .update(payload, 'utf8')
    .digest()
  return `${payload}.${toBase64Url(sig)}`
}

export function verifySessionToken(
  secret: string,
  token: string,
  expectedAlbumId: string,
  expectedAccessVersion: string,
  nowSeconds: number
): boolean {
  if (token.length === 0 || token.length > 1024) return false
  const parts = token.split('.')
  if (parts.length !== 2) return false
  const [payloadB64, sigB64] = parts
  const providedSig = fromBase64Url(sigB64)
  if (!providedSig || providedSig.length !== 32) return false
  const expectedSig = createHmac('sha256', Buffer.from(secret, 'utf8'))
    .update(payloadB64, 'utf8')
    .digest()
  if (!timingSafeEqual(providedSig, expectedSig)) return false

  const payloadBuf = fromBase64Url(payloadB64)
  if (!payloadBuf) return false
  let parsed: unknown
  try {
    parsed = JSON.parse(payloadBuf.toString('utf8'))
  } catch {
    return false
  }
  if (!isRecord(parsed)) return false
  if (parsed.album !== expectedAlbumId) return false
  if (parsed.version !== expectedAccessVersion) return false
  if (
    typeof parsed.exp !== 'number' ||
    !Number.isSafeInteger(parsed.exp) ||
    parsed.exp <= nowSeconds ||
    parsed.exp > nowSeconds + SESSION_SECONDS
  ) {
    return false
  }
  return true
}

export function sessionCookieName(albumId: string, secure: boolean): string {
  return secure ? `__Secure-photo_album_${albumId}` : `photo_album_${albumId}`
}

export function buildSessionCookie(
  albumId: string,
  token: string,
  nowSeconds: number,
  options: { secure: boolean; logout?: boolean }
): string {
  const age = options.logout ? 0 : SESSION_SECONDS
  const expires = new Date((nowSeconds + age) * 1000).toUTCString()
  const parts = [
    `${sessionCookieName(albumId, options.secure)}=${token}`,
    `Path=/photos/private/${albumId}`,
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${age}`,
    `Expires=${expires}`,
  ]
  if (options.secure) parts.push('Secure')
  return parts.join('; ')
}
