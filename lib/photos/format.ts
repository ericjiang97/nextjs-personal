import type { PhotoCoordinates, PhotoExif, PublishedPhoto } from './types'

export function formatDuration(seconds: number | undefined): string {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function formatCaptureDate(value: string | undefined): string {
  if (!value) return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  // Handle YYYY-MM-DD cleanly in UTC so date doesn't shift across timezones.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  const parsed = dateOnly
    ? new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])))
    : new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) return trimmed
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: dateOnly ? 'UTC' : undefined,
  }).format(parsed)
}

const WALL_CLOCK_TS_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/

/**
 * Formats an ISO timestamp for display.
 * - Zoned timestamps (`Z` or `±HH:MM`) are rendered in the visitor's local
 *   timezone (render inside `<time suppressHydrationWarning>`).
 * - Timezone-less wall-clock timestamps (e.g. EXIF `YYYY-MM-DDTHH:mm:ss`) are
 *   rendered in UTC so camera wall-clock times never shift across timezones.
 */
export function formatPhotoTimestamp(value: string | undefined): string {
  if (!value) return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  const wallClock = WALL_CLOCK_TS_RE.exec(trimmed)
  if (wallClock) {
    const parsed = new Date(
      Date.UTC(
        Number(wallClock[1]),
        Number(wallClock[2]) - 1,
        Number(wallClock[3]),
        Number(wallClock[4]),
        Number(wallClock[5]),
        Number(wallClock[6] || 0)
      )
    )
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= 0) return ''
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
    }).format(parsed)
  }
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= 0) return ''
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed)
}

export function formatAlbumDateRange(photos: PublishedPhoto[]): string {
  const dates = photos
    .map((p) => p.capturedDate)
    .filter(Boolean)
    .sort()
  if (dates.length === 0) return ''
  const first = new Date(dates[0].length === 10 ? `${dates[0]}T00:00:00Z` : dates[0])
  const last = new Date(
    dates[dates.length - 1].length === 10
      ? `${dates[dates.length - 1]}T00:00:00Z`
      : dates[dates.length - 1]
  )
  if (Number.isNaN(first.getTime()) || Number.isNaN(last.getTime())) return ''
  const fmt = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const startLabel = fmt.format(first)
  const endLabel = fmt.format(last)
  return startLabel === endLabel ? startLabel : `${startLabel} – ${endLabel}`
}

export function formatCoordinates(
  coords: PhotoCoordinates | undefined
): string {
  if (!coords) return ''
  const lat = Math.round(coords.lat * 100) / 100
  const lng = Math.round(coords.lng * 100) / 100
  const latDir = lat >= 0 ? 'N' : 'S'
  const lngDir = lng >= 0 ? 'E' : 'W'
  return `${Math.abs(lat).toFixed(2)}° ${latDir}, ${Math.abs(lng).toFixed(2)}° ${lngDir}`
}

export function getMapUrl(coords: PhotoCoordinates): string {
  const lat = (Math.round(coords.lat * 100) / 100).toFixed(2)
  const lng = (Math.round(coords.lng * 100) / 100).toFixed(2)
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=12/${lat}/${lng}`
}

export function formatCameraName(exif: PhotoExif): string {
  const make = exif.make?.trim() || ''
  const camera = exif.camera?.trim() || ''
  if (!make && !camera) return ''
  if (!make) return camera
  if (!camera) return make
  if (camera.toLowerCase().startsWith(make.toLowerCase())) return camera
  return `${make} ${camera}`
}

export function buildImageSrcSet(photo: PublishedPhoto): string | undefined {
  if (photo.kind === 'video') return undefined
  const medium =
    photo.medium ||
    (photo.thumbnail.endsWith('/640.jpg')
      ? photo.thumbnail.replace(/\/640\.jpg$/, '/1280.jpg')
      : undefined)
  const entries = [`${photo.thumbnail} 640w`]
  if (medium && medium !== photo.thumbnail) entries.push(`${medium} 1280w`)
  if (photo.src !== photo.thumbnail && photo.src !== medium) {
    entries.push(`${photo.src} 2560w`)
  }
  return entries.length > 1 ? entries.join(', ') : undefined
}

export function getMediumUrl(photo: PublishedPhoto): string {
  if (photo.kind === 'video') return photo.thumbnail
  return (
    photo.medium ||
    (photo.thumbnail.endsWith('/640.jpg')
      ? photo.thumbnail.replace(/\/640\.jpg$/, '/1280.jpg')
      : photo.src)
  )
}

export function buildDownloadFilename(photo: PublishedPhoto): string {
  const ext = photo.kind === 'video' ? 'mp4' : 'jpg'
  const datePrefix = /^\d{4}-\d{2}-\d{2}/.exec(photo.capturedDate || '')?.[0]
  const rawLabel = (photo.caption || photo.alt || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  const base = rawLabel
    ? datePrefix
      ? `${datePrefix}-${rawLabel}`
      : rawLabel
    : datePrefix
      ? `${datePrefix}-photo-${photo.id.slice(0, 8)}`
      : `photo-${photo.id.slice(0, 8)}`
  return `${base}.${ext}`
}

export function getDownloadUrl(photo: PublishedPhoto): string {
  // Vercel Blob honors `?download=1` by returning Content-Disposition: attachment,
  // ensuring cross-origin downloads work natively without buffering large files.
  if (photo.src.startsWith('https://')) {
    try {
      const parsed = new URL(photo.src)
      if (parsed.hostname.endsWith('.blob.vercel-storage.com')) {
        parsed.searchParams.set('download', '1')
        return parsed.toString()
      }
    } catch {
      return photo.src
    }
  }
  return photo.src
}
