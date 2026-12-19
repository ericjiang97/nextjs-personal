import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adminCookieName,
  AdminError,
  adminErrorResponse,
  clearAdminCookieHeader,
  getAdminSessionStatus,
  loginAdmin,
  readJsonObject,
  requireAdmin,
} from '../../../lib/photos/admin-auth'
import { hashPassword } from '../../../lib/photos/crypto'
import { AccessError } from '../../../lib/photos/private-access'

const SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const ENV_KEYS = [
  'NODE_ENV',
  'ALBUM_SESSION_SECRET',
  'PHOTOS_ADMIN_SESSION_SECRET',
  'PHOTOS_ADMIN_PASSWORD_HASH',
  'PHOTOS_ADMIN_PASSWORD',
  'PHOTOS_ADMIN_REQUIRE_AUTH',
  'PHOTOS_STORAGE',
  'PHOTOS_PUBLIC_BLOB_TOKEN',
  'PHOTOS_PRIVATE_BLOB_TOKEN',
  'BLOB_READ_WRITE_TOKEN',
] as const

const savedEnv: Record<string, string | undefined> = {}

beforeEach(() => {
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key]
    if (key !== 'NODE_ENV') delete process.env[key]
  }
  vi.stubEnv('NODE_ENV', 'test')
})

afterEach(() => {
  vi.unstubAllEnvs()
  for (const key of ENV_KEYS) {
    if (key === 'NODE_ENV') continue
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
})

describe('admin-auth', () => {
  it('allows local-open-dev over loopback HTTP including loopback proxy headers', () => {
    const req = new Request('http://localhost:3123/api/photos/admin/session', {
      headers: {
        host: 'localhost:3123',
        'x-forwarded-host': 'localhost:3123',
        'x-forwarded-proto': 'http',
        'x-forwarded-for': '::ffff:127.0.0.1',
      },
    })
    const status = getAdminSessionStatus(req)
    expect(status.authenticated).toBe(true)
    expect(status.authMode).toBe('local-dev')
  })

  it('rejects local-open-dev when forwarded headers are spoofed or NODE_ENV is production', () => {
    const spoofed = new Request('http://localhost:3123/api/photos/admin/session', {
      headers: {
        host: 'localhost:3123',
        'x-forwarded-host': 'evil.example',
      },
    })
    expect(getAdminSessionStatus(spoofed).authMode).toBe('unconfigured')

    const withForwarded = new Request('http://localhost:3123/api/photos/admin/session', {
      headers: { host: 'localhost:3123', forwarded: 'for=1.2.3.4' },
    })
    expect(getAdminSessionStatus(withForwarded).authMode).toBe('unconfigured')

    const nonLoopbackIp = new Request('http://localhost:3123/api/photos/admin/session', {
      headers: { host: 'localhost:3123', 'x-forwarded-for': '203.0.113.5' },
    })
    expect(getAdminSessionStatus(nonLoopbackIp).authMode).toBe('unconfigured')

    vi.stubEnv('NODE_ENV', 'production')
    const prodReq = new Request('https://ericjiang.dev/api/photos/admin/session', {
      headers: { host: 'ericjiang.dev' },
    })
    expect(getAdminSessionStatus(prodReq).authMode).toBe('unconfigured')
    expect(() => requireAdmin(prodReq)).toThrow(AdminError)
    try {
      requireAdmin(prodReq)
    } catch (err) {
      expect((err as AdminError).status).toBe(503)
    }
  })

  it('supports scrypt password login, cookie verification, and rotation invalidation', async () => {
    process.env.ALBUM_SESSION_SECRET = SECRET
    process.env.PHOTOS_ADMIN_PASSWORD_HASH = hashPassword('correct-horse')
    vi.stubEnv('NODE_ENV', 'production')

    const badReq = new Request('https://ericjiang.dev/api/photos/admin/login', {
      method: 'POST',
      headers: {
        host: 'ericjiang.dev',
        origin: 'https://ericjiang.dev',
        'content-type': 'application/json',
        'x-real-ip': '198.51.100.1',
      },
      body: JSON.stringify({ password: 'wrong' }),
    })
    await expect(loginAdmin(badReq)).rejects.toMatchObject({ status: 401 })

    const okReq = new Request('https://ericjiang.dev/api/photos/admin/login', {
      method: 'POST',
      headers: {
        host: 'ericjiang.dev',
        origin: 'https://ericjiang.dev',
        'content-type': 'application/json',
        'x-real-ip': '198.51.100.1',
      },
      body: JSON.stringify({ password: 'correct-horse' }),
    })
    const { setCookie } = await loginAdmin(okReq)
    expect(setCookie).toContain(`${adminCookieName(true)}=`)
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Strict')
    expect(setCookie).toContain('Secure')

    const cookiePair = setCookie.split(';')[0]
    const authed = new Request('https://ericjiang.dev/api/photos/admin/catalog', {
      headers: { host: 'ericjiang.dev', cookie: cookiePair },
    })
    expect(getAdminSessionStatus(authed).authenticated).toBe(true)

    // Duplicate cookie rejected
    const dup = new Request('https://ericjiang.dev/api/photos/admin/catalog', {
      headers: { host: 'ericjiang.dev', cookie: `${cookiePair}; ${cookiePair}` },
    })
    expect(getAdminSessionStatus(dup).authenticated).toBe(false)

    // Password rotation invalidates prior cookie
    process.env.PHOTOS_ADMIN_PASSWORD_HASH = hashPassword('new-battery-staple')
    expect(getAdminSessionStatus(authed).authenticated).toBe(false)

    expect(clearAdminCookieHeader(true)).toContain('Max-Age=0')
  })

  it('rejects malformed password hash env var with actionable configIssue', () => {
    process.env.ALBUM_SESSION_SECRET = SECRET
    process.env.PHOTOS_ADMIN_PASSWORD_HASH = 'not-scrypt'
    const req = new Request('https://ericjiang.dev/api/photos/admin/session', {
      headers: { host: 'ericjiang.dev' },
    })
    const status = getAdminSessionStatus(req)
    expect(status.authMode).toBe('unconfigured')
    expect(status.configIssue).toMatch(/scrypt/)
  })

  it('validates JSON request bodies and maps errors consistently', async () => {
    await expect(
      readJsonObject(
        new Request('https://ericjiang.dev/x', {
          method: 'POST',
          headers: { 'content-type': 'text/plain' },
          body: '{}',
        })
      )
    ).rejects.toMatchObject({ status: 415 })

    await expect(
      readJsonObject(
        new Request('https://ericjiang.dev/x', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ data: 'x'.repeat(200) }),
        }),
        64
      )
    ).rejects.toMatchObject({ status: 413 })

    await expect(
      readJsonObject(
        new Request('https://ericjiang.dev/x', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '[1,2,3]',
        })
      )
    ).rejects.toMatchObject({ status: 400 })

    expect(adminErrorResponse(new AdminError(409, 'Conflict')).status).toBe(409)
    expect(adminErrorResponse(new AccessError(403)).status).toBe(403)
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res500 = adminErrorResponse(new Error('boom'))
    expect(res500.status).toBe(500)
    expect(await res500.json()).toEqual({ error: 'Internal server error.' })
    expect(errSpy).toHaveBeenCalledTimes(1)
  })
})
