import {
  AdminError,
  adminErrorResponse,
  readJsonObject,
  requireAdmin,
} from '../../../../../../lib/photos/admin-auth'
import { ingestAndAddPhoto } from '../../../../../../lib/photos/admin-store'
import { ALLOWED_UPLOAD_EXTS, MAX_IMAGE_BYTES } from '../../../../../../lib/photos/ingest'
import { privateJson } from '../../../../../../lib/photos/private-access'
import { getPhotoStorage } from '../../../../../../lib/photos/storage'
import { isHexId } from '../../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  let cleanupKey: string | null = null
  const storage = getPhotoStorage()
  try {
    requireAdmin(request, { mutate: true })
    if (storage.mode !== 'vercel-blob' || !storage.hasPrivate) {
      throw new AdminError(400, 'Direct blob upload processing requires Vercel Blob mode.')
    }

    const body = await readJsonObject(request, 16 * 1024)
    const uploadId = body.uploadId
    const ext = typeof body.ext === 'string' ? body.ext.trim().toLowerCase() : ''
    if (!isHexId(uploadId) || !ALLOWED_UPLOAD_EXTS.has(ext)) {
      throw new AdminError(400, 'Invalid upload reference.')
    }

    const albumId = typeof body.albumId === 'string' ? body.albumId.trim() : ''
    if (albumId && !isHexId(albumId)) {
      throw new AdminError(400, 'Invalid album ID.')
    }

    const pathname = `tmp/uploads/${uploadId}.${ext}`
    cleanupKey = pathname

    const meta = await storage.head('private', pathname)
    if (!meta) {
      throw new AdminError(404, 'Staged upload not found or already processed.')
    }
    if (meta.size > MAX_IMAGE_BYTES) {
      throw new AdminError(413, 'Image exceeds the 30 MiB upload limit.')
    }

    const buffer = await storage.readBuffer('private', pathname)
    if (!buffer) {
      throw new AdminError(404, 'Staged upload could not be read.')
    }

    const tags = Array.isArray(body.tags)
      ? body.tags.filter((t): t is string => typeof t === 'string')
      : typeof body.tags === 'string'
        ? body.tags.split(',').map((t) => t.trim()).filter(Boolean)
        : []

    const result = await ingestAndAddPhoto(
      buffer,
      {
        filename: typeof body.filename === 'string' ? body.filename : `${uploadId}.${ext}`,
        publish: Boolean(body.publish),
        downloadable: body.downloadable === true,
        albumId: albumId || undefined,
        caption: typeof body.caption === 'string' ? body.caption : '',
        alt: typeof body.alt === 'string' ? body.alt : '',
        location: typeof body.location === 'string' ? body.location : '',
        tags,
        capturedDate: typeof body.capturedDate === 'string' ? body.capturedDate : undefined,
        fileCreatedAt: typeof body.fileCreatedAt === 'string' ? body.fileCreatedAt : undefined,
        fileUpdatedAt: typeof body.fileUpdatedAt === 'string' ? body.fileUpdatedAt : undefined,
      },
      storage
    )

    return privateJson(result, {}, 201)
  } catch (err) {
    return adminErrorResponse(err)
  } finally {
    if (cleanupKey && storage.mode === 'vercel-blob' && storage.hasPrivate) {
      await storage.deleteObject('private', cleanupKey).catch(() => undefined)
    }
  }
}
