import { NextResponse } from 'next/server'
import { loadPublicCatalog } from '../../../../lib/photos/catalog'
import { incrementLike, isLikesEnabled } from '../../../../lib/photos/likes'
import { getEffectiveOrigin } from '../../../../lib/photos/private-access'
import { isHexId } from '../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const HEADERS = {
  'Cache-Control': 'no-store',
  'CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  if (!isHexId(id)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404, headers: HEADERS })
  }

  const effective = getEffectiveOrigin(request)
  const origin = request.headers.get('origin')
  if (origin !== effective.origin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: HEADERS })
  }
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: HEADERS })
  }

  if (!isLikesEnabled()) {
    return NextResponse.json(
      { error: 'Unavailable' },
      { status: 503, headers: HEADERS }
    )
  }

  try {
    // Only currently published public photos may be liked; private-only or arbitrary IDs fail 404.
    const loaded = await loadPublicCatalog()
    if (loaded.error) {
      return NextResponse.json(
        { error: 'Unavailable' },
        { status: 503, headers: HEADERS }
      )
    }
    if (!loaded.catalog.photos.some((photo) => photo.id === id)) {
      return NextResponse.json(
        { error: 'Not found' },
        { status: 404, headers: HEADERS }
      )
    }
    const count = await incrementLike(id)
    if (count === null) {
      return NextResponse.json(
        { error: 'Unavailable' },
        { status: 503, headers: HEADERS }
      )
    }
    return NextResponse.json({ count }, { status: 200, headers: HEADERS })
  } catch (err) {
    console.error('[photos/likes] POST failed:', err)
    return NextResponse.json(
      { error: 'Unavailable' },
      { status: 503, headers: HEADERS }
    )
  }
}
