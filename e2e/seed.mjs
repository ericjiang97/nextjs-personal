import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const CLI = path.join(ROOT, 'scripts/photo-manager.mjs')
const TMP_ROOT = path.join(ROOT, 'e2e/.tmp')
const DATA_DIR = path.join(TMP_ROOT, 'photos-data')
const SRC_DIR = path.join(TMP_ROOT, 'src')
const FIXTURE_PATH = path.join(TMP_ROOT, 'fixture.json')

// Deterministic test-only credentials (never used outside Playwright E2E).
export const E2E_SESSION_SECRET =
  'e2e0000000000000000000000000000000000000000000000000000000000001'
export const E2E_ADMIN_PASSWORD = 'e2e-admin-password-123'
export const E2E_ALBUM_PASSWORD = 'e2e-album-password-456'
export const E2E_DATA_DIR = DATA_DIR
export const E2E_FIXTURE_PATH = FIXTURE_PATH

function cli(args, extraEnv = {}) {
  return execFileSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      PHOTOS_STORAGE: 'local',
      PHOTOS_LOCAL_DIR: DATA_DIR,
      ALBUM_SESSION_SECRET: E2E_SESSION_SECRET,
      ...extraEnv,
    },
  }).trim()
}

async function makeJpeg(filename, opts) {
  const filePath = path.join(SRC_DIR, filename)
  let pipeline = sharp({
    create: {
      width: opts.width,
      height: opts.height,
      channels: 3,
      background: opts.bg,
    },
  })
  if (opts.exif) {
    pipeline = pipeline.withExif(opts.exif)
  }
  await pipeline.jpeg({ quality: 88 }).toFile(filePath)
  return filePath
}

export async function seedE2eFixtures() {
  rmSync(TMP_ROOT, { recursive: true, force: true })
  mkdirSync(SRC_DIR, { recursive: true })

  const kyoto = await makeJpeg('kyoto.jpg', {
    width: 900,
    height: 1200,
    bg: { r: 34, g: 82, b: 118 },
    exif: {
      IFD0: {
        Make: 'FUJIFILM',
        Model: 'X-E5',
        Artist: 'Private Name',
        DateTime: '2024:11:10 20:15:00',
      },
      IFD2: {
        DateTimeOriginal: '2024:11:05 16:20:00',
        LensModel: 'XF23mmF2.8',
        ISOSpeedRatings: '200',
        BodySerialNumber: 'SN-12345',
      },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '34/1 59/1 42/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '135/1 47/1 6/1',
      },
    },
  })

  const sydney = await makeJpeg('sydney.jpg', {
    width: 1200,
    height: 800,
    bg: { r: 16, g: 115, b: 158 },
  })

  const tokyo = await makeJpeg('tokyo.jpg', {
    width: 1000,
    height: 1000,
    bg: { r: 140, g: 58, b: 68 },
  })

  const undated = await makeJpeg('undated.jpg', {
    width: 800,
    height: 600,
    bg: { r: 78, g: 92, b: 64 },
  })

  const privDl = await makeJpeg('priv-dl.jpg', {
    width: 900,
    height: 600,
    bg: { r: 120, g: 90, b: 40 },
  })

  const privLocked = await makeJpeg('priv-locked.jpg', {
    width: 900,
    height: 600,
    bg: { r: 80, g: 50, b: 110 },
  })

  cli([
    'ingest',
    kyoto,
    '--publish',
    '--downloadable',
    '--caption',
    'Kiyomizu Pagoda',
    '--alt',
    'Kiyomizu Pagoda in Kyoto',
    '--location',
    'Kyoto, Japan',
    '--tags',
    'japan,kyoto',
  ])

  cli([
    'ingest',
    sydney,
    '--publish',
    '--caption',
    'Alpine Harbour',
    '--alt',
    'Alpine Harbour at dusk',
    '--date',
    '2025-08-12',
    '--tags',
    'australia',
  ])

  cli([
    'ingest',
    tokyo,
    '--publish',
    '--caption',
    'Zephyr Alley',
    '--alt',
    'Zephyr Alley at night',
    '--date',
    '2023-04-01',
    '--tags',
    'japan',
  ])

  cli(['ingest', undated, '--publish'])

  cli([
    'ingest',
    privDl,
    '--downloadable',
    '--caption',
    'Private Downloadable',
    '--alt',
    'Private Downloadable',
    '--date',
    '2025-10-01',
  ])

  cli([
    'ingest',
    privLocked,
    '--caption',
    'Private Protected',
    '--alt',
    'Private Protected',
    '--date',
    '2025-09-01',
  ])

  let working = JSON.parse(readFileSync(path.join(DATA_DIR, 'working/catalog.json'), 'utf8'))
  const byCaption = (cap) => working.photos.find((p) => p.caption === cap).id

  const kyotoId = byCaption('Kiyomizu Pagoda')
  const sydneyId = byCaption('Alpine Harbour')
  const tokyoId = byCaption('Zephyr Alley')
  const undatedId = byCaption('')
  const privDlId = byCaption('Private Downloadable')
  const privLockedId = byCaption('Private Protected')

  // Public album with downloadable cover
  cli(['album', 'create', 'Japan Trip', '--description', 'Autumn in Japan', '--publish'])
  cli(['album', 'update', 'japan-trip', '--add', `${kyotoId},${tokyoId}`, '--cover', kyotoId])

  // Public album with non-downloadable cover
  cli(['album', 'create', 'Harbour Views', '--publish'])
  cli(['album', 'update', 'harbour-views', '--add', sydneyId, '--cover', sydneyId])

  // Draft album (must never be published)
  cli(['album', 'create', 'Secret Draft'])
  cli(['album', 'update', 'secret-draft', '--add', sydneyId])

  // Private share-link album
  cli(['album', 'create', 'Family Dinner', '--access', 'link', '--publish'])
  cli(['album', 'update', 'family-dinner', '--add', `${privDlId},${privLockedId}`])

  // Private password-protected album
  cli(
    [
      'album',
      'create',
      'Client Proofs',
      '--access',
      'password',
      '--password-env',
      'ALBUM_PW',
      '--publish',
    ],
    { ALBUM_PW: E2E_ALBUM_PASSWORD }
  )
  cli(['album', 'update', 'client-proofs', '--add', privLockedId])

  cli(['publish', '--local'])

  working = JSON.parse(readFileSync(path.join(DATA_DIR, 'working/catalog.json'), 'utf8'))
  const albumBySlug = (slug) => working.albums.find((a) => a.slug === slug)
  const familyAlbum = albumBySlug('family-dinner')
  const clientAlbum = albumBySlug('client-proofs')
  const draftAlbum = albumBySlug('secret-draft')

  const hashLine = cli(['hash-password', '--password-env', 'ADMIN_PW'], {
    ADMIN_PW: E2E_ADMIN_PASSWORD,
  })
  const hashMatch = /^PHOTOS_ADMIN_PASSWORD_HASH='([^']+)'$/.exec(hashLine)
  if (!hashMatch) {
    throw new Error(`Unexpected hash-password output: ${hashLine}`)
  }
  const adminPasswordHash = hashMatch[1]

  const fixture = {
    photos: {
      kyotoId,
      sydneyId,
      tokyoId,
      undatedId,
      privDlId,
      privLockedId,
    },
    albums: {
      japanSlug: 'japan-trip',
      harbourSlug: 'harbour-views',
      draftId: draftAlbum.id,
      draftSlug: 'secret-draft',
      familyId: familyAlbum.id,
      familyLinkToken: familyAlbum.linkToken,
      clientId: clientAlbum.id,
      clientPassword: E2E_ALBUM_PASSWORD,
    },
    adminPassword: E2E_ADMIN_PASSWORD,
  }

  writeFileSync(FIXTURE_PATH, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8')
  return { fixture, adminPasswordHash }
}
