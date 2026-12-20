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
import type { PhotoCoordinates, PhotoExif } from '../../../../../../lib/photos/types'
import {
  EXIF_KEYS,
  MAX_META_BYTES,
  isHexId,
  isRecord,
  sanitizeCoordinates,
  sanitizeLocation,
  sanitizeTags,
  utf8Length,
} from '../../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BULK_PHOTOS = 500
const EXIF_KEY_SET = new Set<string>(EXIF_KEYS)

function parsePhotoIdList(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new AdminError(400, 'photoIds must be a non-empty array of photo IDs.')
  }
  if (!raw.every((id) => isHexId(id))) {
    throw new AdminError(400, 'Invalid photoIds list.')
  }
  const unique = Array.from(new Set(raw as string[]))
  if (unique.length > MAX_BULK_PHOTOS) {
    throw new AdminError(400, `Cannot bulk edit more than ${MAX_BULK_PHOTOS} photos at once.`)
  }
  return unique
}

function parseAlbumIdList(raw: unknown, fieldName: string): string[] {
  if (!Array.isArray(raw) || !raw.every((id) => isHexId(id))) {
    throw new AdminError(400, `Invalid ${fieldName} list.`)
  }
  return Array.from(new Set(raw as string[]))
}

function parseTagInput(raw: unknown, fieldName: string): string[] {
  if (Array.isArray(raw)) {
    if (!raw.every((t) => typeof t === 'string')) {
      throw new AdminError(400, `Invalid ${fieldName}.`)
    }
    return sanitizeTags(raw)
  }
  if (typeof raw === 'string') {
    return sanitizeTags(raw.split(','))
  }
  throw new AdminError(400, `Invalid ${fieldName}.`)
}

export async function PATCH(request: Request) {
  try {
    requireAdmin(request, { mutate: true })
    const body = await readJsonObject(request, 128 * 1024)
    const targetIds = parsePhotoIdList(body.photoIds)

    const storage = getPhotoStorage()
    const working = await loadWorkingCatalog(storage)
    assertExpectedRevision(working, body.expectedRevision)

    const photosById = new Map(working.photos.map((p) => [p.id, p]))
    const targets = targetIds.map((id) => photosById.get(id))
    if (targets.some((p) => !p)) {
      throw new AdminError(404, 'One or more photos were not found.')
    }

    let hasChanges = false

    let nextCaption: string | undefined
    if (body.caption !== undefined) {
      if (body.caption === null) {
        nextCaption = ''
      } else if (typeof body.caption === 'string') {
        nextCaption = body.caption.trim().slice(0, 2000)
      } else {
        throw new AdminError(400, 'Invalid caption.')
      }
      hasChanges = true
    }

    let nextAlt: string | undefined
    if (body.alt !== undefined) {
      if (body.alt === null) {
        nextAlt = ''
      } else if (typeof body.alt === 'string') {
        nextAlt = body.alt.trim().slice(0, 1000)
      } else {
        throw new AdminError(400, 'Invalid alt text.')
      }
      hasChanges = true
    }

    let locationAction: { mode: 'set'; value: string } | { mode: 'clear' } | null = null
    if (body.location !== undefined) {
      if (body.location === null || body.location === '') {
        locationAction = { mode: 'clear' }
      } else if (typeof body.location === 'string') {
        const trimmed = body.location.trim()
        if (!trimmed) {
          locationAction = { mode: 'clear' }
        } else {
          const clean = sanitizeLocation(trimmed)
          if (!clean) {
            throw new AdminError(400, 'Location exceeds the maximum allowed length.')
          }
          locationAction = { mode: 'set', value: clean }
        }
      } else {
        throw new AdminError(400, 'Invalid location.')
      }
      hasChanges = true
    }

    let coordsAction: { mode: 'set'; value: PhotoCoordinates } | { mode: 'clear' } | null =
      null
    if (body.coordinates !== undefined) {
      if (body.coordinates === null) {
        coordsAction = { mode: 'clear' }
      } else {
        const clean = sanitizeCoordinates(body.coordinates)
        if (!clean) {
          throw new AdminError(
            400,
            'Coordinates must include valid latitude (-90 to 90) and longitude (-180 to 180), and cannot be (0, 0).'
          )
        }
        coordsAction = { mode: 'set', value: clean }
      }
      hasChanges = true
    }

    let nextCapturedDate: string | undefined
    if (body.capturedDate !== undefined) {
      if (body.capturedDate === '' || body.capturedDate === null) {
        nextCapturedDate = ''
      } else if (typeof body.capturedDate === 'string') {
        const parsed = parseExifCalendarDate(body.capturedDate)
        if (!parsed) {
          throw new AdminError(400, 'Captured date must use YYYY-MM-DD format.')
        }
        nextCapturedDate = parsed
      } else {
        throw new AdminError(400, 'Invalid captured date.')
      }
      hasChanges = true
    }

    if (
      body.tags !== undefined &&
      (body.addTags !== undefined || body.removeTags !== undefined)
    ) {
      throw new AdminError(400, 'Cannot combine tags with addTags or removeTags.')
    }

    let replaceTags: string[] | undefined
    if (body.tags !== undefined) {
      replaceTags = parseTagInput(body.tags, 'tags')
      hasChanges = true
    }
    let addTags: string[] = []
    if (body.addTags !== undefined) {
      addTags = parseTagInput(body.addTags, 'addTags')
      if (addTags.length > 0) hasChanges = true
    }
    let removeTagKeys: Set<string> | null = null
    if (body.removeTags !== undefined) {
      const parsed = parseTagInput(body.removeTags, 'removeTags')
      if (parsed.length > 0) {
        removeTagKeys = new Set(parsed.map((t) => t.toLowerCase()))
        hasChanges = true
      }
    }

    const exifOps: Array<{ key: keyof PhotoExif; value: string | null }> = []
    if (body.exif !== undefined) {
      if (!isRecord(body.exif)) {
        throw new AdminError(400, 'Invalid exif patch.')
      }
      const entries = Object.entries(body.exif)
      for (const [key, raw] of entries) {
        if (!EXIF_KEY_SET.has(key)) {
          throw new AdminError(400, `Unsupported EXIF field: ${key}.`)
        }
        if (raw === undefined) continue
        if (raw === null) {
          exifOps.push({ key: key as keyof PhotoExif, value: null })
          continue
        }
        if (typeof raw !== 'string') {
          throw new AdminError(400, `Invalid EXIF value for ${key}.`)
        }
        const trimmed = raw.trim()
        if (!trimmed) {
          exifOps.push({ key: key as keyof PhotoExif, value: null })
        } else {
          if (utf8Length(trimmed) > MAX_META_BYTES) {
            throw new AdminError(400, `EXIF field ${key} exceeds maximum length.`)
          }
          exifOps.push({ key: key as keyof PhotoExif, value: trimmed })
        }
      }
      if (exifOps.length > 0) hasChanges = true
    }

    let nextPublished: boolean | undefined
    if (body.published !== undefined) {
      if (typeof body.published !== 'boolean') {
        throw new AdminError(400, 'Invalid published flag.')
      }
      nextPublished = body.published
      hasChanges = true
    }

    let nextArchived: boolean | undefined
    if (body.archived !== undefined) {
      if (typeof body.archived !== 'boolean') {
        throw new AdminError(400, 'Invalid archived flag.')
      }
      nextArchived = body.archived
      hasChanges = true
    }

    let nextDownloadable: boolean | undefined
    if (body.downloadable !== undefined) {
      if (typeof body.downloadable !== 'boolean') {
        throw new AdminError(400, 'Invalid downloadable flag.')
      }
      nextDownloadable = body.downloadable
      hasChanges = true
    }

    const albumsById = new Map(working.albums.map((a) => [a.id, a]))
    const addAlbumIds =
      body.addAlbumIds !== undefined ? parseAlbumIdList(body.addAlbumIds, 'addAlbumIds') : []
    const removeAlbumIds =
      body.removeAlbumIds !== undefined
        ? parseAlbumIdList(body.removeAlbumIds, 'removeAlbumIds')
        : []

    for (const albumId of addAlbumIds) {
      if (!albumsById.has(albumId)) {
        throw new AdminError(404, `Album not found: ${albumId}.`)
      }
    }
    const addAlbumSet = new Set(addAlbumIds)
    for (const albumId of removeAlbumIds) {
      if (!albumsById.has(albumId)) {
        throw new AdminError(404, `Album not found: ${albumId}.`)
      }
      if (addAlbumSet.has(albumId)) {
        throw new AdminError(400, 'An album cannot be both added and removed.')
      }
    }
    if (addAlbumIds.length > 0 || removeAlbumIds.length > 0) {
      hasChanges = true
    }

    if (!hasChanges) {
      throw new AdminError(400, 'No changes specified.')
    }

    // Apply all validated mutations atomically.
    const nowIso = new Date().toISOString()
    const targetIdSet = new Set(targetIds)

    for (const photo of targets) {
      if (!photo) continue
      if (nextCaption !== undefined) photo.caption = nextCaption
      if (nextAlt !== undefined) photo.alt = nextAlt
      if (locationAction) {
        if (locationAction.mode === 'clear') delete photo.location
        else photo.location = locationAction.value
      }
      if (coordsAction) {
        if (coordsAction.mode === 'clear') delete photo.coordinates
        else photo.coordinates = { ...coordsAction.value }
      }
      if (nextCapturedDate !== undefined) photo.capturedDate = nextCapturedDate

      if (replaceTags !== undefined) {
        photo.tags = [...replaceTags]
      } else if (removeTagKeys || addTags.length > 0) {
        let tags = [...photo.tags]
        if (removeTagKeys) {
          tags = tags.filter((t) => !removeTagKeys.has(t.toLowerCase()))
        }
        if (addTags.length > 0) {
          tags = sanitizeTags([...tags, ...addTags])
        }
        photo.tags = tags
      }

      if (exifOps.length > 0) {
        const nextExif: PhotoExif = { ...photo.exif }
        for (const op of exifOps) {
          if (op.value === null) delete nextExif[op.key]
          else nextExif[op.key] = op.value
        }
        photo.exif = nextExif
      }

      if (nextPublished !== undefined) photo.published = nextPublished
      if (nextArchived !== undefined) {
        if (nextArchived) photo.archived = true
        else delete photo.archived
      }
      if (nextDownloadable !== undefined) {
        if (nextDownloadable) photo.downloadable = true
        else delete photo.downloadable
      }

      photo.updatedAt = nowIso
    }

    for (const albumId of addAlbumIds) {
      const album = albumsById.get(albumId)!
      const existing = new Set(album.photoIds)
      for (const id of targetIds) {
        if (!existing.has(id)) {
          album.photoIds.push(id)
          existing.add(id)
        }
      }
    }

    for (const albumId of removeAlbumIds) {
      const album = albumsById.get(albumId)!
      album.photoIds = album.photoIds.filter((pid) => !targetIdSet.has(pid))
      if (album.coverId && targetIdSet.has(album.coverId)) {
        album.coverId = ''
      }
    }

    await saveWorkingCatalog(working, storage)
    const catalog = await buildAdminCatalogResponse(working, storage)
    return privateJson({
      updatedIds: targetIds,
      updatedCount: targetIds.length,
      catalog,
    })
  } catch (err) {
    return adminErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    requireAdmin(request, { mutate: true })
    const body = await readJsonObject(request, 64 * 1024)
    const targetIds = parsePhotoIdList(body.photoIds)

    const storage = getPhotoStorage()
    const working = await loadWorkingCatalog(storage)
    assertExpectedRevision(working, body.expectedRevision)

    const existingIds = new Set(working.photos.map((p) => p.id))
    if (targetIds.some((id) => !existingIds.has(id))) {
      throw new AdminError(404, 'One or more photos were not found.')
    }

    const targetIdSet = new Set(targetIds)
    working.photos = working.photos.filter((p) => !targetIdSet.has(p.id))
    for (const album of working.albums) {
      if (album.photoIds.some((pid) => targetIdSet.has(pid))) {
        album.photoIds = album.photoIds.filter((pid) => !targetIdSet.has(pid))
      }
      if (album.coverId && targetIdSet.has(album.coverId)) {
        album.coverId = ''
      }
    }
    if (working.photostreamOrder) {
      working.photostreamOrder = working.photostreamOrder.filter((pid) => !targetIdSet.has(pid))
      if (working.photostreamOrder.length === 0) delete working.photostreamOrder
    }

    await saveWorkingCatalog(working, storage)
    await Promise.all(targetIds.map((id) => deleteWorkingMedia(id, storage)))
    const catalog = await buildAdminCatalogResponse(working, storage)
    return privateJson({
      deletedIds: targetIds,
      deletedCount: targetIds.length,
      catalog,
    })
  } catch (err) {
    return adminErrorResponse(err)
  }
}
