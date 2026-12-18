import {
  AdminError,
  adminErrorResponse,
  requireAdmin,
} from '../../../../../../../lib/photos/admin-auth'
import { createAdminMediaStorage } from '../../../../../../../lib/photos/admin-store'
import {
  serveImageResponse,
  serveVideoResponse,
} from '../../../../../../../lib/photos/media-response'
import { PRIVATE_SECURITY_HEADERS } from '../../../../../../../lib/photos/private-access'
import { isHexId, isPhotoVariant } from '../../../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function handleMedia(
  request: Request,
  context: { params: Promise<{ id: string; file: string }> }
) {
  try {
    requireAdmin(request)
    const { id, file } = await context.params
    if (!isHexId(id) || !isPhotoVariant(file)) {
      throw new AdminError(404, 'Not found.')
    }

    const storage = createAdminMediaStorage()
    const key = `${id}/${file}`
    const headers = { ...PRIVATE_SECURITY_HEADERS }

    if (file === 'video.mp4') {
      return await serveVideoResponse(request, storage, 'private', key, headers, 404)
    }
    return await serveImageResponse(request, storage, 'private', key, headers, 404)
  } catch (err) {
    return adminErrorResponse(err)
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; file: string }> }
) {
  return handleMedia(request, context)
}

export async function HEAD(
  request: Request,
  context: { params: Promise<{ id: string; file: string }> }
) {
  return handleMedia(request, context)
}
