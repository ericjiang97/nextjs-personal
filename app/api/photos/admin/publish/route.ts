import { revalidatePath } from 'next/cache'
import {
  adminErrorResponse,
  readJsonObject,
  requireAdmin,
} from '../../../../../lib/photos/admin-auth'
import { publishWorkingCatalog } from '../../../../../lib/photos/admin-store'
import { privateJson } from '../../../../../lib/photos/private-access'
import { getPhotoStorage } from '../../../../../lib/photos/storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  try {
    requireAdmin(request, { mutate: true })
    let expectedRevision: unknown
    const contentType = request.headers.get('content-type') || ''
    if (contentType.toLowerCase().includes('application/json')) {
      const body = await readJsonObject(request, 4096)
      expectedRevision = body.expectedRevision
    }

    const storage = getPhotoStorage()
    const result = await publishWorkingCatalog(storage, { expectedRevision })

    try {
      revalidatePath('/photos')
      revalidatePath('/photos/[id]', 'page')
    } catch {
      // Routes are already force-dynamic; ignore revalidation errors outside request scope.
    }

    return privateJson(result)
  } catch (err) {
    return adminErrorResponse(err)
  }
}
