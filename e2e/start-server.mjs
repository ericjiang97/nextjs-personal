import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { E2E_DATA_DIR, E2E_SESSION_SECRET, seedE2eFixtures } from './seed.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const PORT = process.env.PLAYWRIGHT_PORT || '3127'

const { adminPasswordHash } = await seedE2eFixtures()

const nextBin = path.join(ROOT, 'node_modules/.bin/next')
const child = spawn(nextBin, ['dev', '-H', '127.0.0.1', '-p', PORT], {
  cwd: ROOT,
  stdio: 'inherit',
  env: {
    ...process.env,
    PHOTOS_STORAGE: 'local',
    PHOTOS_LOCAL_DIR: E2E_DATA_DIR,
    ALBUM_SESSION_SECRET: E2E_SESSION_SECRET,
    PHOTOS_ADMIN_PASSWORD_HASH: adminPasswordHash,
    UPSTASH_REDIS_REST_URL: '',
    UPSTASH_REDIS_REST_TOKEN: '',
    KV_REST_API_URL: '',
    KV_REST_API_TOKEN: '',
    NEXT_TELEMETRY_DISABLED: '1',
  },
})

const forward = (signal) => {
  if (!child.killed) child.kill(signal)
}
process.on('SIGINT', () => forward('SIGINT'))
process.on('SIGTERM', () => forward('SIGTERM'))

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  process.exit(code ?? 0)
})
