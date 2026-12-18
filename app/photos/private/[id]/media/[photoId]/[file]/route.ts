import {
  serveImageResponse,
  serveVideoResponse,
} from '../../../../../../../lib/photos/media-response'
import {
  AccessError,
  getCurrentProtectedAlbum,
  PRIVATE_SECURITY_HEADERS,
  privateErrorResponse,
  requireAuthorizedRequest,
  requireSameOrigin,
} from '../../../../../../../lib/photos/private-access'
import { getPhotoStorage } from '../../../../../../../lib/photos/storage'
import { isHexId, isPhotoVariant } from '../../../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function handle(
  request: Request,
  context: { params: Promise<{ id: string; photoId: string; file: string }> }
) {
  try {
    const effective = requireSameOrigin(request)
    const { id, photoId, file } = await context.params
    if (!isHexId(id) || !isHexId(photoId) || !isPhotoVariant(file)) {
      throw new AccessError(404)
    }

    const storage = getPhotoStorage()
    const { album, release } = await getCurrentProtectedAlbum(id, storage)
    requireAuthorizedRequest(request, album, effective.isHttps)

    if (!album.photoIds.includes(photoId)) {
      throw new AccessError(404)
    }

    const key = `photos/${photoId}/${file}`
    if (file === 'video.mp4') {
      const photo = release.photos.find((p) => p.id === photoId)
      if (!photo) throw new AccessError(503)
      if (photo.kind !== 'video') throw new AccessError(404)
      return serveVideoResponse(
        request,
        storage,
        'private',
        key,
        { ...PRIVATE_SECURITY_HEADERS },
        503
      )
    }

    return serveImageResponse(
      request,
      storage,
      'private',
      key,
      { ...PRIVATE_SECURITY_HEADERS },
      503
    )
  } catch (err) {
    return privateErrorResponse(err)
  }
}

export const GET = handle
export const HEAD = handle
