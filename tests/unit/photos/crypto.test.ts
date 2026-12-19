import { describe, expect, it } from 'vitest'
import {
  buildSessionCookie,
  generateId,
  generateLinkToken,
  hashLinkToken,
  hashPassword,
  SESSION_SECONDS,
  sessionCookieName,
  sha256Hex,
  signSessionToken,
  verifyLinkToken,
  verifyPassword,
  verifySessionToken,
} from '../../../lib/photos/crypto'

const SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const ALBUM_ID = 'a'.repeat(32)
const VERSION = 'b'.repeat(32)

describe('photos crypto helpers', () => {
  it('generates valid hex IDs, link tokens, and SHA-256 hashes', () => {
    const id = generateId()
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    const token = generateLinkToken()
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    const hash = hashLinkToken(token)
    expect(hash).toBe(sha256Hex(token))
    expect(verifyLinkToken(token, hash)).toBe(true)
    expect(verifyLinkToken('wrong', hash)).toBe(false)
    expect(verifyLinkToken(token, 'deadbeef')).toBe(false)
  })

  it('hashes and verifies scrypt passwords preserving exact UTF-8', () => {
    const stored = hashPassword('  pässwörd! ')
    expect(stored).toMatch(/^scrypt\$16384\$8\$5\$[0-9a-f]{32}\$[0-9a-f]{64}$/)
    expect(verifyPassword('  pässwörd! ', stored)).toBe(true)
    expect(verifyPassword('pässwörd!', stored)).toBe(false)
    expect(verifyPassword('wrong', stored)).toBe(false)
    expect(verifyPassword('anything', 'not-a-valid-hash')).toBe(false)
  })

  it('signs and verifies HMAC-SHA256 session tokens with strict claim checks', () => {
    const now = 1_700_000_000
    const token = signSessionToken(SECRET, ALBUM_ID, VERSION, now)
    expect(verifySessionToken(SECRET, token, ALBUM_ID, VERSION, now)).toBe(true)
    expect(
      verifySessionToken(SECRET, token, ALBUM_ID, VERSION, now + SESSION_SECONDS - 1)
    ).toBe(true)
    // Expired
    expect(
      verifySessionToken(SECRET, token, ALBUM_ID, VERSION, now + SESSION_SECONDS)
    ).toBe(false)
    // Clock moved backwards beyond TTL
    expect(verifySessionToken(SECRET, token, ALBUM_ID, VERSION, now - 10)).toBe(false)
    // Wrong secret / album / version
    expect(verifySessionToken('x'.repeat(64), token, ALBUM_ID, VERSION, now)).toBe(false)
    expect(verifySessionToken(SECRET, token, 'f'.repeat(32), VERSION, now)).toBe(false)
    expect(verifySessionToken(SECRET, token, ALBUM_ID, 'f'.repeat(32), now)).toBe(false)
    // Tampered / malformed / oversized
    const [payload, sig] = token.split('.')
    const flippedSig = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1)
    expect(verifySessionToken(SECRET, `${payload}.${flippedSig}`, ALBUM_ID, VERSION, now)).toBe(
      false
    )
    expect(verifySessionToken(SECRET, '', ALBUM_ID, VERSION, now)).toBe(false)
    expect(verifySessionToken(SECRET, 'a.b.c', ALBUM_ID, VERSION, now)).toBe(false)
    expect(verifySessionToken(SECRET, 'a'.repeat(1025), ALBUM_ID, VERSION, now)).toBe(false)
  })

  it('builds HttpOnly SameSite=Strict session and logout cookies', () => {
    const now = 1_700_000_000
    expect(sessionCookieName(ALBUM_ID, true)).toBe(`__Secure-photo_album_${ALBUM_ID}`)
    expect(sessionCookieName(ALBUM_ID, false)).toBe(`photo_album_${ALBUM_ID}`)

    const secureCookie = buildSessionCookie(ALBUM_ID, 'tok', now, { secure: true })
    expect(secureCookie).toContain(`__Secure-photo_album_${ALBUM_ID}=tok`)
    expect(secureCookie).toContain(`Path=/photos/private/${ALBUM_ID}`)
    expect(secureCookie).toContain('HttpOnly')
    expect(secureCookie).toContain('SameSite=Strict')
    expect(secureCookie).toContain(`Max-Age=${SESSION_SECONDS}`)
    expect(secureCookie).toContain('Secure')

    const logoutCookie = buildSessionCookie(ALBUM_ID, '', now, {
      secure: false,
      logout: true,
    })
    expect(logoutCookie).toContain('Max-Age=0')
    expect(logoutCookie).not.toContain('Secure')
  })
})
