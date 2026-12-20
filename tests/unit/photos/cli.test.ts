import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { verifyPassword } from '../../../lib/photos/crypto'

const CLI = path.resolve(process.cwd(), 'scripts/photo-manager.mjs')

let dir = ''

function runCli(args: string[], options: { env?: NodeJS.ProcessEnv; input?: string } = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    input: options.input,
    env: {
      ...process.env,
      PHOTOS_LOCAL_DIR: path.join(dir, 'data'),
      ...options.env,
    },
  })
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'photos-cli-test-'))
})

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('scripts/photo-manager.mjs CLI', () => {
  it('hashes passwords from an environment variable and from stdin', () => {
    const extractHash = (out: string) => {
      const m = /^PHOTOS_ADMIN_PASSWORD_HASH='([^']+)'$/.exec(out.trim())
      expect(m, `unexpected output: ${out}`).not.toBeNull()
      return m![1]
    }
    const fromEnv = execFileSync(process.execPath, [CLI, 'hash-password', '--password-env', 'PW'], {
      encoding: 'utf8',
      env: { ...process.env, PW: 'my-secret-pw' },
    })
    expect(verifyPassword('my-secret-pw', extractHash(fromEnv))).toBe(true)

    const fromStdin = runCli(['hash-password'], { input: 'stdin-pw\n' })
    expect(fromStdin.status).toBe(0)
    expect(verifyPassword('stdin-pw', extractHash(fromStdin.stdout))).toBe(true)
  })

  it('ingests, edits coords/downloadable flags, manages albums, and publishes locally', async () => {
    const imgPath = path.join(dir, 'tokyo.jpg')
    await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r: 20, g: 50, b: 90 } },
    })
      .withExif({
        IFD0: { DateTime: '2025:02:14 19:45:00' },
        IFD2: {
          DateTimeOriginal: '2025:02:10 11:20:00',
          DateTimeDigitized: '2025:02:10 11:20:05',
          OffsetTime: '+09:00',
          OffsetTimeOriginal: '+09:00',
          OffsetTimeDigitized: '+09:00',
        },
      })
      .jpeg()
      .toFile(imgPath)

    const ingest = runCli([
      'ingest',
      imgPath,
      '--publish',
      '--downloadable',
      '--caption',
      'Shibuya',
      '--coords',
      '35.6595,139.7004',
    ])
    expect(ingest.status, ingest.stderr).toBe(0)

    const readWorking = () =>
      JSON.parse(readFileSync(path.join(dir, 'data/working/catalog.json'), 'utf8'))

    let working = readWorking()
    expect(working.photos).toHaveLength(1)
    const id: string = working.photos[0].id
    expect(working.photos[0].coordinates).toEqual({ lat: 35.66, lng: 139.7 })
    expect(working.photos[0].downloadable).toBe(true)
    expect(working.photos[0].fileCreatedAt).toBe('2025-02-10T11:20:05+09:00')
    expect(working.photos[0].fileUpdatedAt).toBe('2025-02-14T19:45:00+09:00')

    // Conflicting flags fail
    const conflict = runCli(['photo', id, '--downloadable', '--no-download'])
    expect(conflict.status).not.toBe(0)

    // Clear coords & disable download
    expect(runCli(['photo', id, '--clear-coords', '--no-download']).status).toBe(0)
    working = readWorking()
    expect(working.photos[0].coordinates).toBeUndefined()
    expect(working.photos[0].downloadable).toBeUndefined()
    // Editing catalog metadata must not overwrite original file timestamps
    expect(working.photos[0].fileCreatedAt).toBe('2025-02-10T11:20:05+09:00')
    expect(working.photos[0].fileUpdatedAt).toBe('2025-02-14T19:45:00+09:00')

    // Album create & publish
    expect(runCli(['album', 'create', 'Tokyo', '--access', 'link', '--publish']).status).toBe(0)
    expect(runCli(['album', 'update', 'tokyo', '--add', id]).status).toBe(0)
    expect(runCli(['publish', '--local']).status).toBe(0)

    const pub = JSON.parse(readFileSync(path.join(dir, 'data/public/index.json'), 'utf8'))
    expect(pub.photos).toHaveLength(1)
    expect(pub.photos[0].fileCreatedAt).toBe('2025-02-10T11:20:05+09:00')
    expect(pub.photos[0].fileUpdatedAt).toBe('2025-02-14T19:45:00+09:00')
    expect(pub.protectedRelease).toMatch(/^[0-9a-f]{32}$/)

    expect(runCli(['album', 'delete', 'tokyo']).status).toBe(0)
    expect(runCli(['photo', id, '--delete']).status).toBe(0)
    expect(readWorking().photos).toHaveLength(0)
  })
})
