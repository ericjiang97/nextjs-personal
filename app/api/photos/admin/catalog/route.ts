import { adminErrorResponse, requireAdmin } from '../../../../../lib/photos/admin-auth'
import {
  buildAdminCatalogResponse,
  loadWorkingCatalog,
} from '../../../../../lib/photos/admin-store'
import { privateJson } from '../../../../../lib/photos/private-access'
import { getPhotoStorage } from '../../../../../lib/photos/storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    requireAdmin(request)
    const storage = getPhotoStorage()
    const working = await loadWorkingCatalog(storage)
    const payload = await buildAdminCatalogResponse(working, storage)
    return privateJson(payload)
  } catch (err) {
    return adminErrorResponse(err)
  }
}
