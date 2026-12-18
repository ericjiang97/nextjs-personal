import {
  AdminError,
  adminErrorResponse,
  readJsonObject,
  requireAdmin,
} from '../../../../../lib/photos/admin-auth'
import {
  assertExpectedRevision,
  buildAdminCatalogResponse,
  loadWorkingCatalog,
  saveWorkingCatalog,
} from '../../../../../lib/photos/admin-store'
import { privateJson } from '../../../../../lib/photos/private-access'
import { getPhotoStorage } from '../../../../../lib/photos/storage'
import { isHexId } from '../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function PUT(request: Request) {
  try {
    requireAdmin(request, { mutate: true })
    const body = await readJsonObject(request, 64 * 1024)
    if (!Array.isArray(body.photoIds) || !body.photoIds.every((id) => isHexId(id))) {
      throw new AdminError(400, 'photoIds must be an array of photo IDs.')
    }

    const storage = getPhotoStorage()
    const working = await loadWorkingCatalog(storage)
    assertExpectedRevision(working, body.expectedRevision)

    const validIds = new Set(working.photos.map((p) => p.id))
    const unique = Array.from(new Set(body.photoIds as string[])).filter((id) =>
      validIds.has(id)
    )

    if (unique.length === 0) {
      delete working.photostreamOrder
    } else {
      working.photostreamOrder = unique
    }

    await saveWorkingCatalog(working, storage)
    const catalog = await buildAdminCatalogResponse(working, storage)
    return privateJson({ catalog })
  } catch (err) {
    return adminErrorResponse(err)
  }
}
