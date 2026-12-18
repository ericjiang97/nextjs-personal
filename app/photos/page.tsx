import type { Metadata } from 'next'
import PhotoGallery from '../../components/photos/PhotoGallery'
import { SITE_CONFIG } from '../../config'
import { loadPublicCatalog, toClientPublicCatalog } from '../../lib/photos/catalog'
import { isLikesEnabled } from '../../lib/photos/likes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Photos - Eric Jiang',
  description: 'Photographs and albums by Eric Jiang.',
  openGraph: {
    title: 'Photos - Eric Jiang',
    description: 'Photographs and albums by Eric Jiang.',
    url: `${SITE_CONFIG.urls.BASE_URL}/photos`,
    type: 'website',
  },
}

export default async function PhotosPage() {
  const { catalog, error } = await loadPublicCatalog()
  const clientCatalog = toClientPublicCatalog(catalog)
  const likesEnabled = isLikesEnabled()

  return (
    <PhotoGallery
      catalog={clientCatalog}
      likesEnabled={likesEnabled}
      loadError={error}
    />
  )
}
