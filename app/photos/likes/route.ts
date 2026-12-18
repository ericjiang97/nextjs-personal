import { NextResponse } from 'next/server'
import { getAllLikes } from '../../../lib/photos/likes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const HEADERS = {
  'Cache-Control': 'no-store',
  'CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
}

export async function GET() {
  try {
    const result = await getAllLikes()
    return NextResponse.json(result, { status: 200, headers: HEADERS })
  } catch (err) {
    console.error('[photos/likes] GET failed:', err)
    return NextResponse.json(
      { enabled: false, counts: {}, error: 'Unavailable' },
      { status: 503, headers: HEADERS }
    )
  }
}
