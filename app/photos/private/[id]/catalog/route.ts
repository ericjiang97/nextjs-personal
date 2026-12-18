import {
  AccessError,
  buildPrivateCatalog,
  getCurrentProtectedAlbum,
  privateErrorResponse,
  privateJson,
  requireAuthorizedRequest,
  requireSameOrigin,
} from '../../../../../lib/photos/private-access'
import { isHexId } from '../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const effective = requireSameOrigin(request)
    const { id } = await context.params
    if (!isHexId(id)) throw new AccessError(404)
    const { album, release } = await getCurrentProtectedAlbum(id)
    requireAuthorizedRequest(request, album, effective.isHttps)
    return privateJson(buildPrivateCatalog(album, release))
  } catch (err) {
    return privateErrorResponse(err)
  }
}
