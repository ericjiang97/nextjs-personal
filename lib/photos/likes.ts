import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { getPhotoStorage } from './storage'

const REDIS_HASH_KEY = 'photos:likes'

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

function localLikesPath(): string {
  const custom = process.env.PHOTOS_LOCAL_DIR?.trim()
  const root = custom
    ? path.resolve(custom)
    : path.resolve(process.cwd(), '.photos-data')
  return path.join(root, 'likes.json')
}

export function isLikesEnabled(): boolean {
  if (getRedisRestConfig()) return true
  return getPhotoStorage().mode === 'local'
}

export async function getAllLikes(): Promise<{
  enabled: boolean
  counts: Record<string, number>
}> {
  const redis = getRedisRestConfig()
  if (redis) {
    const res = await fetch(`${redis.url}/hgetall/${encodeURIComponent(REDIS_HASH_KEY)}`, {
      headers: { Authorization: `Bearer ${redis.token}` },
      cache: 'no-store',
    })
    if (!res.ok) throw new Error(`Redis HGETALL failed: ${res.status}`)
    const payload = (await res.json()) as { result?: unknown }
    const counts: Record<string, number> = {}
    const raw = payload.result
    if (Array.isArray(raw)) {
      for (let i = 0; i + 1 < raw.length; i += 2) {
        const key = String(raw[i])
        const count = Number(raw[i + 1])
        if (Number.isFinite(count) && count > 0) counts[key] = count
      }
    } else if (raw && typeof raw === 'object') {
      for (const [key, val] of Object.entries(raw)) {
        const count = Number(val)
        if (Number.isFinite(count) && count > 0) counts[key] = count
      }
    }
    return { enabled: true, counts }
  }

  if (getPhotoStorage().mode === 'local') {
    try {
      const text = await readFile(localLikesPath(), 'utf8')
      const parsed = JSON.parse(text) as Record<string, unknown>
      const counts: Record<string, number> = {}
      if (parsed && typeof parsed === 'object') {
        for (const [key, val] of Object.entries(parsed)) {
          const count = Number(val)
          if (Number.isFinite(count) && count > 0) counts[key] = count
        }
      }
      return { enabled: true, counts }
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return { enabled: true, counts: {} }
      }
      throw err
    }
  }

  return { enabled: false, counts: {} }
}

// Serialize concurrent local-file increments within a single dev process.
let localWriteChain: Promise<unknown> = Promise.resolve()

export async function incrementLike(photoId: string): Promise<number | null> {
  const redis = getRedisRestConfig()
  if (redis) {
    const res = await fetch(
      `${redis.url}/hincrby/${encodeURIComponent(REDIS_HASH_KEY)}/${encodeURIComponent(photoId)}/1`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${redis.token}` },
        cache: 'no-store',
      }
    )
    if (!res.ok) throw new Error(`Redis HINCRBY failed: ${res.status}`)
    const payload = (await res.json()) as { result?: unknown }
    const count = Number(payload.result)
    if (!Number.isFinite(count)) throw new Error('Invalid Redis HINCRBY result')
    return count
  }

  if (getPhotoStorage().mode === 'local') {
    const task = localWriteChain.then(async () => {
      const file = localLikesPath()
      let counts: Record<string, number> = {}
      try {
        const parsed = JSON.parse(await readFile(file, 'utf8'))
        if (parsed && typeof parsed === 'object') counts = parsed
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
      }
      const next = (Number(counts[photoId]) || 0) + 1
      counts[photoId] = next
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, JSON.stringify(counts, null, 2), 'utf8')
      return next
    })
    localWriteChain = task.catch(() => undefined)
    return task
  }

  return null
}
