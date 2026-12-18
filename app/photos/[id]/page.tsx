import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import PhotoGallery from '../../../components/photos/PhotoGallery'
import { SITE_CONFIG } from '../../../config'
import { loadPublicCatalog, toClientPublicCatalog } from '../../../lib/photos/catalog'
import { formatCaptureDate } from '../../../lib/photos/format'
import { isLikesEnabled } from '../../../lib/photos/likes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function absoluteUrl(url: string): string {
  if (url.startsWith('https://') || url.startsWith('http://')) return url
  return `${SITE_CONFIG.urls.BASE_URL}${url.startsWith('/') ? '' : '/'}${url}`
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  const { catalog } = await loadPublicCatalog()

  const photo = catalog.photos.find((p) => p.id === id)
  if (photo) {
    const dateLabel = formatCaptureDate(photo.capturedDate)
    const title = photo.caption
      ? `${photo.caption.slice(0, 72)} - Photos - Eric Jiang`
      : dateLabel
        ? `Photograph (${dateLabel}) - Eric Jiang`
        : 'Photograph - Eric Jiang'
    const description =
      photo.caption || photo.alt || 'Photograph by Eric Jiang.'
    // Share the JPEG poster for videos, never an MP4.
    const preview = absoluteUrl(
      photo.kind === 'video' ? photo.thumbnail : photo.src
    )
    return {
      title,
      description,
      openGraph: {
        title,
        description,
        url: `${SITE_CONFIG.urls.BASE_URL}/photos/${photo.id}`,
        images: [{ url: preview, width: photo.width, height: photo.height, alt: photo.alt || '' }],
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description,
        images: [preview],
      },
    }
  }

  const album = catalog.albums.find((a) => a.slug === id || a.id === id)
  if (album) {
    const title = `${album.title} - Photos - Eric Jiang`
    const description =
      album.description || `Photo album "${album.title}" by Eric Jiang.`
    const coverId = album.coverId || album.photoIds[0]
    const cover = coverId
      ? catalog.photos.find((p) => p.id === coverId)
      : undefined
    const preview = cover
      ? absoluteUrl(cover.kind === 'video' ? cover.thumbnail : cover.medium || cover.src)
      : undefined
    return {
      title,
      description,
      openGraph: {
        title,
        description,
        url: `${SITE_CONFIG.urls.BASE_URL}/photos/${encodeURIComponent(album.slug)}`,
        ...(preview ? { images: [{ url: preview }] } : {}),
      },
    }
  }

  return { title: 'Photos - Eric Jiang', robots: { index: false, follow: false } }
}

export default async function PhotoItemOrAlbumPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const { catalog, error } = await loadPublicCatalog()
  const clientCatalog = toClientPublicCatalog(catalog)
  const likesEnabled = isLikesEnabled()

  if (error) {
    return (
      <PhotoGallery
        catalog={clientCatalog}
        likesEnabled={likesEnabled}
        loadError
      />
    )
  }

  const photo = clientCatalog.photos.find((p) => p.id === id)
  if (photo) {
    return (
      <PhotoGallery
        catalog={clientCatalog}
        initialView="stream"
        initialPhotoId={photo.id}
        likesEnabled={likesEnabled}
      />
    )
  }

  const album = clientCatalog.albums.find((a) => a.slug === id || a.id === id)
  if (album) {
    return (
      <PhotoGallery
        catalog={clientCatalog}
        initialView="album"
        initialAlbumSlug={album.slug}
        likesEnabled={likesEnabled}
      />
    )
  }

  notFound()
}
