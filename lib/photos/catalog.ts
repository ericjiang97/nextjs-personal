import { getPhotoStorage } from './storage'
import type { PublicCatalog } from './types'
import { emptyPublicCatalog, parsePublicCatalog } from './validation'

export interface LoadedPublicCatalog {
  catalog: PublicCatalog
  /** True when the storage read itself failed or the manifest was malformed. */
  error: boolean
  mode: 'vercel-blob' | 'local' | 'unconfigured'
}

export async function loadPublicCatalog(): Promise<LoadedPublicCatalog> {
  const storage = getPhotoStorage()
  if (!storage.hasPublic) {
    return { catalog: emptyPublicCatalog(), error: false, mode: storage.mode }
  }
  try {
    const text = await storage.readText('public', 'index.json')
    if (text === null) {
      return { catalog: emptyPublicCatalog(), error: false, mode: storage.mode }
    }
    const parsed = parsePublicCatalog(JSON.parse(text))
    if (!parsed) {
      return { catalog: emptyPublicCatalog(), error: true, mode: storage.mode }
    }
    return { catalog: parsed, error: false, mode: storage.mode }
  } catch (err) {
    console.error('[photos] Failed to load public catalog:', err)
    return { catalog: emptyPublicCatalog(), error: true, mode: storage.mode }
  }
}

/**
 * Strips the internal `protectedRelease` pointer before serializing the catalog
 * into public HTML / client props.
 */
export function toClientPublicCatalog(catalog: PublicCatalog): PublicCatalog {
  return {
    version: 1,
    publishedAt: catalog.publishedAt,
    photos: catalog.photos,
    albums: catalog.albums,
  }
}
