import {
  AdminError,
  adminErrorResponse,
  readJsonObject,
  requireAdmin,
} from '../../../../../../lib/photos/admin-auth'
import {
  assertExpectedRevision,
  buildAdminCatalogResponse,
  deleteWorkingMedia,
  loadWorkingCatalog,
  saveWorkingCatalog,
} from '../../../../../../lib/photos/admin-store'
import { parseExifCalendarDate } from '../../../../../../lib/photos/ingest'
import { privateJson } from '../../../../../../lib/photos/private-access'
import { getPhotoStorage } from '../../../../../../lib/photos/storage'
import {
  isHexId,
  sanitizeCoordinates,
  sanitizeExif,
  sanitizeLocation,
  sanitizeTags,
} from '../../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    requireAdmin(request, { mutate: true })
    const { id } = await context.params
    if (!isHexId(id)) {
      throw new AdminError(404, 'Photo not found.')
    }

    const body = await readJsonObject(request, 64 * 1024)
    const storage = getPhotoStorage()
    const working = await loadWorkingCatalog(storage)
    assertExpectedRevision(working, body.expectedRevision)

    const photo = working.photos.find((p) => p.id === id)
    if (!photo) {
      throw new AdminError(404, 'Photo not found.')
    }

    if (body.caption !== undefined) {
      if (typeof body.caption !== 'string') throw new AdminError(400, 'Invalid caption.')
      photo.caption = body.caption.trim().slice(0, 2000)
    }
    if (body.alt !== undefined) {
      if (typeof body.alt !== 'string') throw new AdminError(400, 'Invalid alt text.')
      photo.alt = body.alt.trim().slice(0, 1000)
    }
    if (body.location !== undefined) {
      if (body.location === null || body.location === '') {
        delete photo.location
      } else if (typeof body.location === 'string') {
        const clean = sanitizeLocation(body.location)
        if (clean) photo.location = clean
        else delete photo.location
      } else {
        throw new AdminError(400, 'Invalid location.')
      }
    }
    if (body.coordinates !== undefined) {
      if (body.coordinates === null) {
        delete photo.coordinates
      } else {
        const clean = sanitizeCoordinates(body.coordinates)
        if (!clean) {
          throw new AdminError(
            400,
            'Coordinates must include valid latitude (-90 to 90) and longitude (-180 to 180), and cannot be (0, 0).'
          )
        }
        photo.coordinates = clean
      }
    }
    if (body.tags !== undefined) {
      if (Array.isArray(body.tags)) {
        photo.tags = sanitizeTags(body.tags)
      } else if (typeof body.tags === 'string') {
        photo.tags = sanitizeTags(body.tags.split(','))
      } else {
        throw new AdminError(400, 'Invalid tags.')
      }
    }
    if (body.capturedDate !== undefined) {
      if (body.capturedDate === '' || body.capturedDate === null) {
        photo.capturedDate = ''
      } else if (typeof body.capturedDate === 'string') {
        const parsed = parseExifCalendarDate(body.capturedDate)
        if (!parsed) {
          throw new AdminError(400, 'Captured date must use YYYY-MM-DD format.')
        }
        photo.capturedDate = parsed
      } else {
        throw new AdminError(400, 'Invalid captured date.')
      }
    }
    if (body.exif !== undefined) {
      photo.exif = sanitizeExif(body.exif)
    }
    if (body.published !== undefined) {
      if (typeof body.published !== 'boolean') {
        throw new AdminError(400, 'Invalid published flag.')
      }
      photo.published = body.published
    }
    if (body.archived !== undefined) {
      if (typeof body.archived !== 'boolean') {
        throw new AdminError(400, 'Invalid archived flag.')
      }
      if (body.archived) photo.archived = true
      else delete photo.archived
    }
    if (body.downloadable !== undefined) {
      if (typeof body.downloadable !== 'boolean') {
        throw new AdminError(400, 'Invalid downloadable flag.')
      }
      if (body.downloadable) photo.downloadable = true
      else delete photo.downloadable
    }
    if (body.albumIds !== undefined) {
      if (!Array.isArray(body.albumIds) || !body.albumIds.every((v) => isHexId(v))) {
        throw new AdminError(400, 'Invalid albumIds list.')
      }
      const desired = new Set(body.albumIds as string[])
      for (const album of working.albums) {
        const has = album.photoIds.includes(id)
        const want = desired.has(album.id)
        if (want && !has) {
          album.photoIds.push(id)
        } else if (!want && has) {
          album.photoIds = album.photoIds.filter((pid) => pid !== id)
          if (album.coverId === id) album.coverId = ''
        }
      }
    }

    photo.updatedAt = new Date().toISOString()
    await saveWorkingCatalog(working, storage)
    const catalog = await buildAdminCatalogResponse(working, storage)
    return privateJson({ photo, catalog })
  } catch (err) {
    return adminErrorResponse(err)
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    requireAdmin(request, { mutate: true })
    const { id } = await context.params
    if (!isHexId(id)) {
      throw new AdminError(404, 'Photo not found.')
    }

    const storage = getPhotoStorage()
    const working = await loadWorkingCatalog(storage)
    const exists = working.photos.some((p) => p.id === id)
    if (!exists) {
      throw new AdminError(404, 'Photo not found.')
    }

    working.photos = working.photos.filter((p) => p.id !== id)
    for (const album of working.albums) {
      if (album.photoIds.includes(id)) {
        album.photoIds = album.photoIds.filter((pid) => pid !== id)
      }
      if (album.coverId === id) album.coverId = ''
    }
    if (working.photostreamOrder) {
      working.photostreamOrder = working.photostreamOrder.filter((pid) => pid !== id)
      if (working.photostreamOrder.length === 0) delete working.photostreamOrder
    }

    await saveWorkingCatalog(working, storage)
    await deleteWorkingMedia(id, storage)
    const catalog = await buildAdminCatalogResponse(working, storage)
    return privateJson({ deletedId: id, catalog })
  } catch (err) {
    return adminErrorResponse(err)
  }
}
