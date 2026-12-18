import { parseSingleByteRange } from './private-access'
import { type PhotoStorage, type StorageBucket } from './storage'

export async function serveVideoResponse(
  request: Request,
  storage: PhotoStorage,
  bucket: StorageBucket,
  key: string,
  baseHeaders: Record<string, string>,
  missingStatus: 404 | 503
): Promise<Response> {
  const meta = await storage.head(bucket, key)
  if (!meta || !Number.isSafeInteger(meta.size) || meta.size <= 0) {
    return new Response(missingStatus === 404 ? 'Not found.' : 'Request unavailable.', {
      status: missingStatus,
      headers: { ...baseHeaders, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }

  const totalSize = meta.size
  const rangeHeader = request.headers.get('range')
  let range = null
  if (rangeHeader !== null) {
    range = parseSingleByteRange(rangeHeader, totalSize)
    if (!range) {
      return new Response(null, {
        status: 416,
        headers: {
          ...baseHeaders,
          'Content-Type': 'video/mp4',
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes */${totalSize}`,
          'Content-Length': '0',
        },
      })
    }
  }

  const headers: Record<string, string> = {
    ...baseHeaders,
    'Content-Type': 'video/mp4',
    'Accept-Ranges': 'bytes',
  }

  if (request.method === 'HEAD') {
    if (range) {
      headers['Content-Range'] = `bytes ${range.start}-${range.end}/${totalSize}`
      headers['Content-Length'] = String(range.end - range.start + 1)
      return new Response(null, { status: 206, headers })
    }
    headers['Content-Length'] = String(totalSize)
    return new Response(null, { status: 200, headers })
  }

  const obj = await storage.openStream(bucket, key, range ?? undefined)
  if (!obj) {
    return new Response(missingStatus === 404 ? 'Not found.' : 'Request unavailable.', {
      status: missingStatus,
      headers: { ...baseHeaders, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }

  if (range && obj.contentRange) {
    headers['Content-Range'] = obj.contentRange
    headers['Content-Length'] = String(
      obj.contentLength ?? range.end - range.start + 1
    )
    return new Response(obj.stream, { status: 206, headers })
  }

  headers['Content-Length'] = String(obj.contentLength ?? totalSize)
  return new Response(obj.stream, { status: 200, headers })
}

export async function serveImageResponse(
  request: Request,
  storage: PhotoStorage,
  bucket: StorageBucket,
  key: string,
  baseHeaders: Record<string, string>,
  missingStatus: 404 | 503
): Promise<Response> {
  const obj = await storage.openStream(bucket, key)
  if (!obj) {
    return new Response(missingStatus === 404 ? 'Not found.' : 'Request unavailable.', {
      status: missingStatus,
      headers: { ...baseHeaders, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }
  if (request.method === 'HEAD') {
    await obj.stream.cancel()
    return new Response(null, {
      status: 200,
      headers: { ...baseHeaders, 'Content-Type': 'image/jpeg' },
    })
  }
  return new Response(obj.stream, {
    status: 200,
    headers: { ...baseHeaders, 'Content-Type': 'image/jpeg' },
  })
}
