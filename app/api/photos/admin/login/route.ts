import { adminErrorResponse, loginAdmin } from '../../../../../lib/photos/admin-auth'
import { getAdminCapabilities } from '../../../../../lib/photos/admin-store'
import { privateJson } from '../../../../../lib/photos/private-access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const { setCookie, authMode } = await loginAdmin(request)
    const caps = getAdminCapabilities()
    return privateJson(
      { authenticated: true, authMode, ...caps },
      { 'Set-Cookie': setCookie }
    )
  } catch (err) {
    return adminErrorResponse(err)
  }
}
