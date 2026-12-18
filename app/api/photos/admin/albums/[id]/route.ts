import {
  AdminError,
  adminErrorResponse,
  readJsonObject,
  requireAdmin,
} from '../../../../../../lib/photos/admin-auth'
import {
  assertExpectedRevision,
  buildAdminCatalogResponse,
  loadWorkingCatalog,
  saveWorkingCatalog,
} from '../../../../../../lib/photos/admin-store'
import {
  generateId,
  generateLinkToken,
  hashPassword,
  sha256Hex,
} from '../../../../../../lib/photos/crypto'
import { privateJson } from '../../../../../../lib/photos/private-access'
import { getPhotoStorage } from '../../../../../../lib/photos/storage'
import {
  isAlbumAccess,
  isHexId,
  SLUG_RE,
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
      throw new AdminError(404, 'Album not found.')
    }

    const body = await readJsonObject(request, 64 * 1024)
    const storage = getPhotoStorage()
    const working = await loadWorkingCatalog(storage)
    assertExpectedRevision(working, body.expectedRevision)

    const album = working.albums.find((a) => a.id === id)
    if (!album) {
      throw new AdminError(404, 'Album not found.')
    }

    if (body.title !== undefined) {
      if (typeof body.title !== 'string' || !body.title.trim()) {
        throw new AdminError(400, 'Album title cannot be empty.')
      }
      album.title = body.title.trim().slice(0, 160)
    }

    if (body.slug !== undefined) {
      if (typeof body.slug !== 'string') throw new AdminError(400, 'Invalid slug.')
      const slug = body.slug.trim()
      if (!SLUG_RE.test(slug)) {
        throw new AdminError(400, 'Slug must use lowercase letters, numbers, and hyphens.')
      }
      if (working.albums.some((a) => a.id !== id && a.slug === slug)) {
        throw new AdminError(409, `An album with slug "${slug}" already exists.`)
      }
      album.slug = slug
    }

    if (body.description !== undefined) {
      if (typeof body.description !== 'string') {
        throw new AdminError(400, 'Invalid description.')
      }
      album.description = body.description.trim().slice(0, 2000)
    }

    if (body.photoIds !== undefined) {
      if (!Array.isArray(body.photoIds) || !body.photoIds.every((pid) => isHexId(pid))) {
        throw new AdminError(400, 'Invalid photoIds list.')
      }
      const validIds = new Set(working.photos.map((p) => p.id))
      album.photoIds = Array.from(new Set(body.photoIds as string[])).filter((pid) =>
        validIds.has(pid)
      )
      if (album.coverId && !album.photoIds.includes(album.coverId)) {
        album.coverId = ''
      }
    }

    if (body.sortByDate !== undefined) {
      if (body.sortByDate !== 'asc' && body.sortByDate !== 'desc') {
        throw new AdminError(400, 'sortByDate must be asc or desc.')
      }
      const dir = body.sortByDate === 'desc' ? -1 : 1
      const byId = new Map(working.photos.map((p) => [p.id, p]))
      const indexed = album.photoIds.map((pid, idx) => ({
        pid,
        idx,
        date: byId.get(pid)?.capturedDate || '',
      }))
      indexed.sort((a, b) => {
        if (!a.date && !b.date) return a.idx - b.idx
        if (!a.date) return 1
        if (!b.date) return -1
        const cmp = a.date.localeCompare(b.date)
        return cmp !== 0 ? cmp * dir : a.idx - b.idx
      })
      album.photoIds = indexed.map((item) => item.pid)
    }

    if (body.coverId !== undefined) {
      if (body.coverId === '' || body.coverId === null) {
        album.coverId = ''
      } else if (typeof body.coverId === 'string' && album.photoIds.includes(body.coverId)) {
        album.coverId = body.coverId
      } else {
        throw new AdminError(400, 'Cover photo must belong to the album.')
      }
    }

    const suppliedPassword =
      typeof body.password === 'string' && body.password.length > 0 ? body.password : null
    let passwordApplied = false

    if (body.access !== undefined) {
      if (!isAlbumAccess(body.access)) {
        throw new AdminError(400, 'Access must be public, link, or password.')
      }
      if (body.access !== album.access) {
        album.access = body.access
        album.accessVersion = generateId()
        if (body.access === 'public') {
          delete album.linkToken
          delete album.linkHash
          delete album.passwordHash
          delete album.passwordSet
        } else if (body.access === 'link') {
          delete album.passwordHash
          delete album.passwordSet
          const token = generateLinkToken()
          album.linkToken = token
          album.linkHash = sha256Hex(token)
        } else if (body.access === 'password') {
          delete album.linkToken
          delete album.linkHash
          if (suppliedPassword) {
            album.passwordHash = hashPassword(suppliedPassword)
            album.passwordSet = true
            passwordApplied = true
          } else {
            throw new AdminError(400, 'Provide a password when switching to password access.')
          }
        }
      }
    }

    if (body.regenerateLink === true) {
      if (album.access !== 'link') {
        throw new AdminError(400, 'Only share-link albums can regenerate a link.')
      }
      const token = generateLinkToken()
      album.linkToken = token
      album.linkHash = sha256Hex(token)
      album.accessVersion = generateId()
    }

    if (suppliedPassword && album.access === 'password' && !passwordApplied) {
      album.passwordHash = hashPassword(suppliedPassword)
      album.passwordSet = true
      album.accessVersion = generateId()
    }

    if (body.published !== undefined) {
      if (typeof body.published !== 'boolean') {
        throw new AdminError(400, 'Invalid published flag.')
      }
      if (body.published !== album.published) {
        if (album.access !== 'public') {
          album.accessVersion = generateId()
        }
        album.published = body.published
      }
    }

    if (album.published && album.access === 'password' && !album.passwordHash) {
      throw new AdminError(400, 'Set a password before publishing a password-protected album.')
    }
    if (album.published && album.access === 'link' && !album.linkHash) {
      const token = generateLinkToken()
      album.linkToken = token
      album.linkHash = sha256Hex(token)
      album.accessVersion = album.accessVersion || generateId()
    }

    await saveWorkingCatalog(working, storage)
    const catalog = await buildAdminCatalogResponse(working, storage)
    const updated = catalog.albums.find((a) => a.id === album.id)
    return privateJson({ album: updated, catalog })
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
      throw new AdminError(404, 'Album not found.')
    }

    const storage = getPhotoStorage()
    const working = await loadWorkingCatalog(storage)
    const exists = working.albums.some((a) => a.id === id)
    if (!exists) {
      throw new AdminError(404, 'Album not found.')
    }

    working.albums = working.albums.filter((a) => a.id !== id)
    await saveWorkingCatalog(working, storage)
    const catalog = await buildAdminCatalogResponse(working, storage)
    return privateJson({ deletedId: id, catalog })
  } catch (err) {
    return adminErrorResponse(err)
  }
}
