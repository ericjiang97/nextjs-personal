import {
  AdminError,
  adminErrorResponse,
  readJsonObject,
  requireAdmin,
} from '../../../../../../lib/photos/admin-auth'
import { generateId } from '../../../../../../lib/photos/crypto'
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_IMAGE_BYTES,
} from '../../../../../../lib/photos/ingest'
import { privateJson } from '../../../../../../lib/photos/private-access'
import { getPhotoStorage } from '../../../../../../lib/photos/storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TOKEN_TTL_MS = 5 * 60 * 1000

export async function POST(request: Request) {
  try {
    requireAdmin(request, { mutate: true })
    const storage = getPhotoStorage()
    if (
      storage.mode !== 'vercel-blob' ||
      !storage.hasPrivate ||
      !storage.createPrivateUploadToken
    ) {
      throw new AdminError(400, 'Direct blob upload is only enabled in Vercel Blob mode.')
    }

    const body = await readJsonObject(request, 4096)
    const rawType = typeof body.contentType === 'string' ? body.contentType.trim().toLowerCase() : ''
    const ext = ALLOWED_UPLOAD_MIME_TYPES[rawType]
    if (!ext) {
      throw new AdminError(415, 'Only JPEG, PNG, and WebP images are supported.')
    }
    const canonicalType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`

    const size = typeof body.size === 'number' ? body.size : Number.NaN
    if (!Number.isSafeInteger(size) || size <= 0) {
      throw new AdminError(400, 'Invalid file size.')
    }
    if (size > MAX_IMAGE_BYTES) {
      throw new AdminError(413, 'Image exceeds the 30 MiB upload limit.')
    }

    const uploadId = generateId()
    const pathname = `tmp/uploads/${uploadId}.${ext}`
    const token = await storage.createPrivateUploadToken(pathname, {
      contentType: canonicalType,
      maxBytes: MAX_IMAGE_BYTES,
      validUntilMs: Date.now() + TOKEN_TTL_MS,
    })

    return privateJson({
      uploadId,
      ext,
      pathname,
      token,
      contentType: canonicalType,
    })
  } catch (err) {
    return adminErrorResponse(err)
  }
}
