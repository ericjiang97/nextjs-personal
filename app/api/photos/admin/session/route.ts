import { adminErrorResponse, getAdminSessionStatus } from '../../../../../lib/photos/admin-auth'
import { getAdminCapabilities } from '../../../../../lib/photos/admin-store'
import { privateJson, requireSameOrigin } from '../../../../../lib/photos/private-access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    requireSameOrigin(request)
    const status = getAdminSessionStatus(request)
    const caps = getAdminCapabilities()
    return privateJson({
      authenticated: status.authenticated,
      authMode: status.authMode,
      ...(status.configIssue ? { configIssue: status.configIssue } : {}),
      ...caps,
    })
  } catch (err) {
    return adminErrorResponse(err)
  }
}
