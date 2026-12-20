import { encode as encodeBlurhash } from 'blurhash'
import exifr from 'exifr'
import sharp, { type Metadata } from 'sharp'
import type { PhotoCoordinates, PhotoExif } from './types'
import { sanitizeCoordinates, sanitizeTimestamp } from './validation'

export const MAX_IMAGE_BYTES = 30 * 1024 * 1024
export const MAX_IMAGE_DIM = 16000
export const MAX_IMAGE_PIXELS = 40_000_000
export const IMAGE_SIZES = [640, 1280, 2560] as const

export const ALLOWED_UPLOAD_MIME_TYPES: Readonly<Record<string, 'jpg' | 'png' | 'webp'>> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export const ALLOWED_UPLOAD_EXTS = new Set(['jpg', 'png', 'webp'])

type EmbedExif = Record<string, Record<string, string>>

interface ParsedTimestamp {
  date: string
  time: string
  hasTime: boolean
  exifDateTime: string
  offset: string
}

export interface ProcessedImageResult {
  width: number
  height: number
  exif: PhotoExif
  capturedDate: string
  fileCreatedAt?: string
  fileUpdatedAt?: string
  coordinates?: PhotoCoordinates
  blurhash?: string
  variants: {
    '640.jpg': Buffer
    '1280.jpg': Buffer
    '2560.jpg': Buffer
  }
}

function formatShutter(seconds: number | undefined): string | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return undefined
  }
  if (seconds >= 1) {
    const rounded = Math.round(seconds * 10) / 10
    return `${rounded}s`
  }
  const denom = Math.round(1 / seconds)
  return denom > 0 ? `1/${denom}s` : undefined
}

function formatAperture(fNumber: number | undefined): string | undefined {
  if (typeof fNumber !== 'number' || !Number.isFinite(fNumber) || fNumber <= 0) {
    return undefined
  }
  const rounded = Math.round(fNumber * 10) / 10
  return `f/${rounded}`
}

function formatFocalLength(mm: number | undefined): string | undefined {
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0) {
    return undefined
  }
  return `${Math.round(mm)}mm`
}

function trimMeta(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  const s = String(value).replace(/\0/g, '').trim()
  if (!s) return undefined
  return Buffer.byteLength(s, 'utf8') <= 300 ? s : undefined
}

function parseExifNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (Array.isArray(value) && value.length > 0) return parseExifNumber(value[0])
  if (typeof value === 'string') {
    const trimmed = value.trim()
    const frac = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(trimmed)
    if (frac) {
      const denom = Number(frac[2])
      return denom > 0 ? Number(frac[1]) / denom : undefined
    }
    const num = Number(trimmed)
    return Number.isFinite(num) ? num : undefined
  }
  return undefined
}

export function parseExifCalendarDate(value: unknown): string {
  if (typeof value !== 'string') return ''
  const match = /^(\d{4})[-:](\d{2})[-:](\d{2})/.exec(value.trim())
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return ''
  }
  return `${match[1]}-${match[2]}-${match[3]}`
}

function formatExifRational(num: number | undefined, scale = 10): string | undefined {
  if (typeof num !== 'number' || !Number.isFinite(num) || num <= 0) return undefined
  const rounded = Math.round(num * scale)
  if (rounded <= 0) return undefined
  return rounded % scale === 0 ? `${rounded / scale}/1` : `${rounded}/${scale}`
}

function formatExifExposureRational(seconds: number | undefined): string | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return undefined
  }
  if (seconds < 1) {
    const denom = Math.round(1 / seconds)
    return denom > 0 ? `1/${denom}` : undefined
  }
  return formatExifRational(seconds, 10)
}

function parseExifOffset(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (trimmed === 'Z') return '+00:00'
  if (/^[+-]\d{2}:\d{2}$/.test(trimmed)) return trimmed
  if (/^[+-]\d{4}$/.test(trimmed)) return `${trimmed.slice(0, 3)}:${trimmed.slice(3)}`
  return ''
}

function parseExifTimestamp(value: unknown): ParsedTimestamp {
  if (typeof value !== 'string') {
    return { date: '', time: '', hasTime: false, exifDateTime: '', offset: '' }
  }
  const date = parseExifCalendarDate(value)
  if (!date) {
    return { date: '', time: '', hasTime: false, exifDateTime: '', offset: '' }
  }
  const timeMatch = /[T ](\d{2}):(\d{2}):(\d{2})/.exec(value)
  const hasTime = Boolean(timeMatch)
  const time = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}:${timeMatch[3]}` : '00:00:00'
  const offsetMatch = /([+-]\d{2}:?\d{2}|Z)\s*$/.exec(value.trim())
  const offset = offsetMatch ? parseExifOffset(offsetMatch[1]) : ''
  return { date, time, hasTime, exifDateTime: `${date.replaceAll('-', ':')} ${time}`, offset }
}

function toIsoTimestamp(ts: ParsedTimestamp, explicitOffset = ''): string | undefined {
  if (!ts.date || !ts.hasTime) return undefined
  const offset = parseExifOffset(explicitOffset) || ts.offset
  return sanitizeTimestamp(`${ts.date}T${ts.time}${offset}`)
}

function buildEmbedExif(input: {
  exif: PhotoExif
  rawExposure?: number
  rawAperture?: number
  rawFocalLength?: number
  rawIso?: number
  exifDateTime: string
  offsetTimeOriginal: string
}): EmbedExif | null {
  const ifd0: Record<string, string> = {}
  const ifd2: Record<string, string> = {}
  if (input.exif.make) ifd0.Make = input.exif.make
  if (input.exif.camera) ifd0.Model = input.exif.camera
  if (input.exif.lens) ifd2.LensModel = input.exif.lens
  if (input.rawIso && input.rawIso > 0) {
    ifd2.ISOSpeedRatings = String(Math.round(input.rawIso))
  }
  const exp = formatExifExposureRational(input.rawExposure)
  if (exp) ifd2.ExposureTime = exp
  const fnum = formatExifRational(input.rawAperture, 10)
  if (fnum) ifd2.FNumber = fnum
  const fl = formatExifRational(input.rawFocalLength, 10)
  if (fl) ifd2.FocalLength = fl
  if (input.exifDateTime) ifd2.DateTimeOriginal = input.exifDateTime
  if (input.offsetTimeOriginal) ifd2.OffsetTimeOriginal = input.offsetTimeOriginal
  const out: EmbedExif = {}
  if (Object.keys(ifd0).length > 0) out.IFD0 = ifd0
  if (Object.keys(ifd2).length > 0) out.IFD2 = ifd2
  return Object.keys(out).length > 0 ? out : null
}

function asObj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/**
 * Extracts allowlisted camera EXIF metadata, wall-clock photo-taken date
 * (`DateTimeOriginal` or XMP `exif:DateTimeOriginal` / `photoshop:DateCreated`
 * fallback; never export `CreateDate`), original file creation/modification
 * timestamps (EXIF `CreateDate`/`DateTimeOriginal`/`ModifyDate` and XMP
 * `xmp:CreateDate`/`xmp:ModifyDate`/`xmp:MetadataDate`), and prepares a
 * sanitized IFD0/IFD2 block without GPS, serials, MakerNote, owner/copyright,
 * XMP, or IPTC.
 */
async function extractSafeExif(
  buffer: Buffer
): Promise<{
  exif: PhotoExif
  capturedDate: string
  fileCreatedAt?: string
  fileUpdatedAt?: string
  coordinates?: PhotoCoordinates
  embedExif: EmbedExif | null
}> {
  try {
    const raw = asObj(
      await exifr.parse(buffer, {
        pick: [
          'Make',
          'Model',
          'LensModel',
          'ISO',
          'ExposureTime',
          'FNumber',
          'FocalLength',
          'DateTimeOriginal',
          'OffsetTimeOriginal',
          'CreateDate',
          'OffsetTimeDigitized',
          'ModifyDate',
          'OffsetTime',
        ],
        reviveValues: false,
        gps: false,
        xmp: false,
        iptc: false,
        icc: false,
        jfif: false,
        ihdr: false,
        ifd1: false,
      })
    )

    const exif: PhotoExif = {}
    const make = trimMeta(raw.Make)
    const camera = trimMeta(raw.Model)
    const lens = trimMeta(raw.LensModel)
    let rawIso = parseExifNumber(raw.ISO)
    let rawExposure = parseExifNumber(raw.ExposureTime)
    let rawAperture = parseExifNumber(raw.FNumber)
    let rawFocalLength = parseExifNumber(raw.FocalLength)
    const iso = rawIso && rawIso > 0 ? String(Math.round(rawIso)) : undefined
    const shutter = formatShutter(rawExposure)
    const aperture = formatAperture(rawAperture)
    const focalLength = formatFocalLength(rawFocalLength)
    if (make) exif.make = make
    if (camera) exif.camera = camera
    if (lens) exif.lens = lens
    if (iso) exif.iso = iso
    if (shutter) exif.shutter = shutter
    if (aperture) exif.aperture = aperture
    if (focalLength) exif.focalLength = focalLength

    let ts = parseExifTimestamp(raw.DateTimeOriginal)
    let offsetTimeOriginal = parseExifOffset(raw.OffsetTimeOriginal) || ts.offset
    const createTs = parseExifTimestamp(raw.CreateDate)
    const offsetTimeDigitized = parseExifOffset(raw.OffsetTimeDigitized) || createTs.offset
    const modifyTs = parseExifTimestamp(raw.ModifyDate)
    const offsetTime = parseExifOffset(raw.OffsetTime) || modifyTs.offset

    let fileCreatedAt =
      toIsoTimestamp(createTs, offsetTimeDigitized) ||
      toIsoTimestamp(ts, offsetTimeOriginal)
    let fileUpdatedAt = toIsoTimestamp(modifyTs, offsetTime)

    const needsFallback =
      !ts.date ||
      !fileCreatedAt ||
      !fileUpdatedAt ||
      !exif.make ||
      !exif.camera ||
      !exif.lens ||
      !exif.iso ||
      !exif.shutter ||
      !exif.aperture ||
      !exif.focalLength

    if (needsFallback) {
      const xmp = asObj(
        await exifr
          .parse(buffer, {
            mergeOutput: false,
            tiff: false,
            exif: false,
            xmp: true,
            gps: false,
            iptc: false,
            icc: false,
            jfif: false,
            ihdr: false,
            ifd1: false,
            reviveValues: false,
          })
          .catch(() => null)
      )
      const xmpRoot = asObj(xmp.xmp)
      const xmpTiff = asObj(xmp.tiff)
      const xmpExif = asObj(xmp.exif)
      const xmpExifEx = asObj(xmp.exifEX)
      const xmpAux = asObj(xmp.aux)
      const xmpPhotoshop = asObj(xmp.photoshop)

      if (!exif.make) {
        const v = trimMeta(xmpTiff.Make)
        if (v) exif.make = v
      }
      if (!exif.camera) {
        const v = trimMeta(xmpTiff.Model)
        if (v) exif.camera = v
      }
      if (!exif.lens) {
        const v = trimMeta(xmpExifEx.LensModel ?? xmpAux.Lens)
        if (v) exif.lens = v
      }
      if (!exif.iso) {
        const n = parseExifNumber(
          xmpExifEx.PhotographicSensitivity ?? xmpExif.ISOSpeedRatings ?? xmpExif.ISO
        )
        if (n && n > 0) {
          rawIso = n
          exif.iso = String(Math.round(n))
        }
      }
      if (!exif.shutter) {
        const n = parseExifNumber(xmpExif.ExposureTime)
        const v = formatShutter(n)
        if (v) {
          rawExposure = n
          exif.shutter = v
        }
      }
      if (!exif.aperture) {
        const n = parseExifNumber(xmpExif.FNumber)
        const v = formatAperture(n)
        if (v) {
          rawAperture = n
          exif.aperture = v
        }
      }
      if (!exif.focalLength) {
        const n = parseExifNumber(xmpExif.FocalLength)
        const v = formatFocalLength(n)
        if (v) {
          rawFocalLength = n
          exif.focalLength = v
        }
      }
      if (!ts.date) {
        const origTs = parseExifTimestamp(xmpExif.DateTimeOriginal)
        ts = origTs.date ? origTs : parseExifTimestamp(xmpPhotoshop.DateCreated)
        if (!offsetTimeOriginal && ts.offset) offsetTimeOriginal = ts.offset
      }
      if (!fileCreatedAt) {
        fileCreatedAt =
          toIsoTimestamp(parseExifTimestamp(xmpRoot.CreateDate)) ||
          toIsoTimestamp(parseExifTimestamp(xmpExif.DateTimeDigitized)) ||
          toIsoTimestamp(parseExifTimestamp(xmpExif.DateTimeOriginal)) ||
          toIsoTimestamp(parseExifTimestamp(xmpPhotoshop.DateCreated))
      }
      if (!fileUpdatedAt) {
        fileUpdatedAt =
          toIsoTimestamp(parseExifTimestamp(xmpRoot.ModifyDate)) ||
          toIsoTimestamp(parseExifTimestamp(xmpRoot.MetadataDate))
      }
    }

    const embedExif = buildEmbedExif({
      exif,
      rawExposure,
      rawAperture,
      rawFocalLength,
      rawIso,
      exifDateTime: ts.exifDateTime,
      offsetTimeOriginal,
    })

    const gps = await exifr.gps(buffer).catch(() => null)
    const coordinates =
      gps && typeof gps.latitude === 'number' && typeof gps.longitude === 'number'
        ? sanitizeCoordinates({ lat: gps.latitude, lng: gps.longitude })
        : undefined

    // Note: GPS is intentionally NEVER added to `embedExif` so downloadable
    // derivatives stay free of EXIF GPS (IFD3) metadata.
    return {
      exif,
      capturedDate: ts.date,
      ...(fileCreatedAt ? { fileCreatedAt } : {}),
      ...(fileUpdatedAt ? { fileUpdatedAt } : {}),
      coordinates,
      embedExif,
    }
  } catch {
    return { exif: {}, capturedDate: '', embedExif: null }
  }
}

async function computeBlurhash(jpeg640: Buffer): Promise<string> {
  const { data, info } = await sharp(jpeg640)
    .resize({ width: 32, height: 32, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return encodeBlurhash(new Uint8ClampedArray(data), info.width, info.height, 4, 3)
}

export class ImageValidationError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

export async function processImageUpload(
  inputBuffer: Buffer,
  options: { overrideDate?: string; fileCreatedAt?: string; fileUpdatedAt?: string } = {}
): Promise<ProcessedImageResult> {
  if (inputBuffer.byteLength === 0) {
    throw new ImageValidationError('Uploaded file is empty.')
  }
  if (inputBuffer.byteLength > MAX_IMAGE_BYTES) {
    throw new ImageValidationError('Image exceeds the 30 MiB upload limit.', 413)
  }

  let meta: Metadata
  try {
    meta = await sharp(inputBuffer, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata()
  } catch {
    throw new ImageValidationError('Unsupported or unreadable image file.')
  }

  if (meta.format !== 'jpeg' && meta.format !== 'png' && meta.format !== 'webp') {
    throw new ImageValidationError('Only JPEG, PNG, and WebP images are supported.', 415)
  }

  const rawW = meta.width || 0
  const rawH = meta.height || 0
  if (rawW <= 0 || rawH <= 0 || rawW > MAX_IMAGE_DIM || rawH > MAX_IMAGE_DIM) {
    throw new ImageValidationError(`Invalid image dimensions (${rawW}x${rawH}).`)
  }
  if (rawW * rawH > MAX_IMAGE_PIXELS) {
    throw new ImageValidationError(`Image exceeds the 40 MP limit (${rawW}x${rawH}).`)
  }

  const rotated = (meta.orientation || 1) >= 5
  const width = rotated ? rawH : rawW
  const height = rotated ? rawW : rawH

  const {
    exif,
    capturedDate: exifDate,
    fileCreatedAt: exifFileCreatedAt,
    fileUpdatedAt: exifFileUpdatedAt,
    coordinates,
    embedExif,
  } = await extractSafeExif(inputBuffer)
  let capturedDate = exifDate
  let finalEmbedExif = embedExif
  const fileCreatedAt = exifFileCreatedAt || sanitizeTimestamp(options.fileCreatedAt)
  const fileUpdatedAt = exifFileUpdatedAt || sanitizeTimestamp(options.fileUpdatedAt)

  if (options.overrideDate && options.overrideDate.trim()) {
    const parsedOverride = parseExifTimestamp(options.overrideDate)
    if (!parsedOverride.date) {
      throw new ImageValidationError('Captured date must use YYYY-MM-DD format.')
    }
    capturedDate = parsedOverride.date
    const nextIfd2: Record<string, string> = {
      ...(embedExif?.IFD2 || {}),
      DateTimeOriginal: parsedOverride.exifDateTime,
    }
    if (parsedOverride.offset) nextIfd2.OffsetTimeOriginal = parsedOverride.offset
    else delete nextIfd2.OffsetTimeOriginal
    finalEmbedExif = {
      ...(embedExif || {}),
      IFD2: nextIfd2,
    }
  }

  const baseBuffer = await sharp(inputBuffer, { limitInputPixels: MAX_IMAGE_PIXELS })
    .rotate()
    .flatten({ background: '#ffffff' })
    .toBuffer()

  const outputs: Partial<Record<'640.jpg' | '1280.jpg' | '2560.jpg', Buffer>> = {}
  for (const edge of IMAGE_SIZES) {
    let pipeline = sharp(baseBuffer).resize({
      width: edge,
      height: edge,
      fit: 'inside',
      withoutEnlargement: true,
    })
    if (finalEmbedExif) {
      pipeline = pipeline.withExif(finalEmbedExif)
    }
    const out = await pipeline
      .jpeg({ quality: edge === 640 ? 84 : 88, mozjpeg: true })
      .toBuffer()
    outputs[`${edge}.jpg`] = out
  }

  const buf640 = outputs['640.jpg']!
  const blurhash = await computeBlurhash(buf640)

  return {
    width,
    height,
    exif,
    capturedDate,
    ...(fileCreatedAt ? { fileCreatedAt } : {}),
    ...(fileUpdatedAt ? { fileUpdatedAt } : {}),
    ...(coordinates ? { coordinates } : {}),
    blurhash,
    variants: {
      '640.jpg': buf640,
      '1280.jpg': outputs['1280.jpg']!,
      '2560.jpg': outputs['2560.jpg']!,
    },
  }
}
