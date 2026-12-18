import {
  serveImageResponse,
  serveVideoResponse,
} from '../../../../../lib/photos/media-response'
import { getPhotoStorage } from '../../../../../lib/photos/storage'
import { isHexId, isPhotoVariant } from '../../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PUBLIC_MEDIA_HEADERS = {
  'Cache-Control': 'public, max-age=31536000, immutable',
  'X-Content-Type-Options': 'nosniff',
}

async function handle(
  request: Request,
  context: { params: Promise<{ id: string; file: string }> }
) {
  const storage = getPhotoStorage()
  // Only serve public media through Next.js in local filesystem mode;
  // in Vercel Blob mode, public items are served straight from the Blob CDN.
  if (storage.mode !== 'local') {
    return new Response('Not found.', { status: 404 })
  }
  const { id, file } = await context.params
  if (!isHexId(id) || !isPhotoVariant(file)) {
    return new Response('Not found.', { status: 404 })
  }
  const key = `photos/${id}/${file}`
  if (file === 'video.mp4') {
    return serveVideoResponse(
      request,
      storage,
      'public',
      key,
      PUBLIC_MEDIA_HEADERS,
      404
    )
  }
  return serveImageResponse(
    request,
    storage,
    'public',
    key,
    PUBLIC_MEDIA_HEADERS,
    404
  )
}

export const GET = handle
export const HEAD = handle
