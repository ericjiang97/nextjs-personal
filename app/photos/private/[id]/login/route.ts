import { verifyLinkToken, verifyPassword } from '../../../../../lib/photos/crypto'
import {
  AccessError,
  checkPasswordRateLimit,
  createSessionCookieHeader,
  getCurrentProtectedAlbum,
  getSessionSecret,
  privateErrorResponse,
  privateJson,
  readLoginCredential,
  requireSameOrigin,
} from '../../../../../lib/photos/private-access'
import { isHexId } from '../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const effective = requireSameOrigin(request, { requireOriginHeader: true })
    const { id } = await context.params
    if (!isHexId(id)) throw new AccessError(404)

    const { album } = await getCurrentProtectedAlbum(id)
    getSessionSecret()

    const credential = await readLoginCredential(request, album.access)
    if (album.access === 'link') {
      if (!album.linkHash || !verifyLinkToken(credential, album.linkHash)) {
        throw new AccessError(401)
      }
    } else {
      await checkPasswordRateLimit(request, id)
      if (!album.passwordHash || !verifyPassword(credential, album.passwordHash)) {
        throw new AccessError(401)
      }
    }

    const cookie = createSessionCookieHeader(album, { secure: effective.isHttps })
    return privateJson({ ok: true }, { 'Set-Cookie': cookie })
  } catch (err) {
    return privateErrorResponse(err)
  }
}
