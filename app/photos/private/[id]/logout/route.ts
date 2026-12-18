import {
  AccessError,
  clearSessionCookieHeader,
  privateErrorResponse,
  privateJson,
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
    // Same-origin validation is sufficient; clearing the cookie must work even
    // after unpublication or a storage outage, so no session or store read runs.
    const effective = requireSameOrigin(request, { requireOriginHeader: true })
    const { id } = await context.params
    if (!isHexId(id)) throw new AccessError(404)
    const cookie = clearSessionCookieHeader(id, { secure: effective.isHttps })
    return privateJson({ ok: true }, { 'Set-Cookie': cookie })
  } catch (err) {
    return privateErrorResponse(err)
  }
}
