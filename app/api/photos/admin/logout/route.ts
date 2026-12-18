import { adminErrorResponse, clearAdminCookieHeader } from '../../../../../lib/photos/admin-auth'
import { privateJson, requireSameOrigin } from '../../../../../lib/photos/private-access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const effective = requireSameOrigin(request, { requireOriginHeader: true })
    return privateJson(
      { authenticated: false },
      { 'Set-Cookie': clearAdminCookieHeader(effective.isHttps) }
    )
  } catch (err) {
    return adminErrorResponse(err)
  }
}
