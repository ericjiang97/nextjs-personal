import {
  AdminError,
  adminErrorResponse,
  requireAdmin,
} from '../../../../../lib/photos/admin-auth'
import { ingestAndAddPhoto } from '../../../../../lib/photos/admin-store'
import { MAX_IMAGE_BYTES } from '../../../../../lib/photos/ingest'
import { privateJson } from '../../../../../lib/photos/private-access'
import { getPhotoStorage } from '../../../../../lib/photos/storage'
import { isHexId } from '../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

function readFormString(form: FormData, key: string): string {
  const val = form.get(key)
  return typeof val === 'string' ? val : ''
}

export async function POST(request: Request) {
  try {
    requireAdmin(request, { mutate: true })

    let form: FormData
    try {
      form = await request.formData()
    } catch {
      throw new AdminError(400, 'Expected multipart/form-data upload.')
    }

    const file = form.get('file')
    if (!(file instanceof File)) {
      throw new AdminError(400, 'Missing image file.')
    }
    if (file.size === 0) {
      throw new AdminError(400, 'Uploaded file is empty.')
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new AdminError(413, 'Image exceeds the 30 MiB upload limit.')
    }

    const albumIdRaw = readFormString(form, 'albumId').trim()
    if (albumIdRaw && !isHexId(albumIdRaw)) {
      throw new AdminError(400, 'Invalid album ID.')
    }

    const tagsRaw = readFormString(form, 'tags')
    const tags = tagsRaw
      ? tagsRaw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : []

    const buffer = Buffer.from(await file.arrayBuffer())
    const storage = getPhotoStorage()
    const result = await ingestAndAddPhoto(
      buffer,
      {
        filename: file.name || 'upload.jpg',
        publish: readFormString(form, 'publish') === 'true',
        downloadable: readFormString(form, 'downloadable') === 'true',
        albumId: albumIdRaw || undefined,
        caption: readFormString(form, 'caption'),
        alt: readFormString(form, 'alt'),
        location: readFormString(form, 'location'),
        tags,
        capturedDate: readFormString(form, 'capturedDate') || undefined,
        fileCreatedAt: readFormString(form, 'fileCreatedAt') || undefined,
        fileUpdatedAt: readFormString(form, 'fileUpdatedAt') || undefined,
      },
      storage
    )

    return privateJson(result, {}, 201)
  } catch (err) {
    return adminErrorResponse(err)
  }
}
