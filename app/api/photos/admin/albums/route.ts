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
import {
  generateId,
  generateLinkToken,
  hashPassword,
  sha256Hex,
} from '../../../../../lib/photos/crypto'
import { privateJson } from '../../../../../lib/photos/private-access'
import { getPhotoStorage } from '../../../../../lib/photos/storage'
import type { AlbumAccess, AlbumRecord } from '../../../../../lib/photos/types'
import {
  isAlbumAccess,
  isHexId,
  SLUG_RE,
  slugify,
} from '../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    requireAdmin(request, { mutate: true })
    const body = await readJsonObject(request, 64 * 1024)

    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : ''
    if (!title) {
      throw new AdminError(400, 'Album title is required.')
    }

    const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? body.slug.trim() : slugify(title)
    if (!SLUG_RE.test(rawSlug)) {
      throw new AdminError(400, 'Slug must use lowercase letters, numbers, and hyphens.')
    }

    const access: AlbumAccess = body.access === undefined ? 'public' : (body.access as AlbumAccess)
    if (!isAlbumAccess(access)) {
      throw new AdminError(400, 'Access must be public, link, or password.')
    }

    const storage = getPhotoStorage()
    const working = await loadWorkingCatalog(storage)
    assertExpectedRevision(working, body.expectedRevision)

    if (working.albums.some((a) => a.slug === rawSlug)) {
      throw new AdminError(409, `An album with slug "${rawSlug}" already exists.`)
    }

    const validPhotoIds = new Set(working.photos.map((p) => p.id))
    const photoIds = Array.isArray(body.photoIds)
      ? Array.from(
          new Set(body.photoIds.filter((id): id is string => isHexId(id) && validPhotoIds.has(id)))
        )
      : []
    const coverId =
      typeof body.coverId === 'string' && photoIds.includes(body.coverId) ? body.coverId : ''

    const album: AlbumRecord = {
      id: generateId(),
      title,
      slug: rawSlug,
      description:
        typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : '',
      published: Boolean(body.published),
      access,
      photoIds,
      coverId,
    }

    if (access === 'link') {
      const token = generateLinkToken()
      album.linkToken = token
      album.linkHash = sha256Hex(token)
      album.accessVersion = generateId()
    } else if (access === 'password') {
      const pw = typeof body.password === 'string' ? body.password : ''
      if (pw.length === 0) {
        throw new AdminError(400, 'Provide a password for a password-protected album.')
      }
      album.passwordHash = hashPassword(pw)
      album.passwordSet = true
      album.accessVersion = generateId()
    }

    working.albums.push(album)
    await saveWorkingCatalog(working, storage)
    const catalog = await buildAdminCatalogResponse(working, storage)
    const created = catalog.albums.find((a) => a.id === album.id)
    return privateJson({ album: created, catalog }, {}, 201)
  } catch (err) {
    return adminErrorResponse(err)
  }
}
