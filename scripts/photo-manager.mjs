#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { createHash, randomBytes, scryptSync } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { get as blobGet, head as blobHead, put as blobPut } from '@vercel/blob'
import { encode as encodeBlurhash } from 'blurhash'
import exifr from 'exifr'
import sharp from 'sharp'

const MAX_IMAGE_BYTES = 30 * 1024 * 1024
const MAX_IMAGE_DIM = 16000
const MAX_IMAGE_PIXELS = 40_000_000
const MAX_VIDEO_BYTES = 512 * 1024 * 1024
const MAX_VIDEO_SECONDS = 600
const IMAGE_SIZES = [640, 1280, 2560]

const HEX_ID_RE = /^[0-9a-f]{32}$/
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return
  const lines = readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    if (!key || process.env[key] !== undefined) continue
    let val = line.slice(eq + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    process.env[key] = val
  }
}

loadEnvFile(path.resolve(process.cwd(), '.env.local'))
loadEnvFile(path.resolve(process.cwd(), '.env'))

const ROOT_DIR = process.env.PHOTOS_LOCAL_DIR
  ? path.resolve(process.env.PHOTOS_LOCAL_DIR)
  : path.resolve(process.cwd(), '.photos-data')
const WORKING_DIR = path.join(ROOT_DIR, 'working')
const WORKING_CATALOG_PATH = path.join(WORKING_DIR, 'catalog.json')
const WORKING_MEDIA_DIR = path.join(WORKING_DIR, 'media')
const WORKING_ORIGINALS_DIR = path.join(WORKING_DIR, 'originals')
const LOCAL_PUBLIC_DIR = path.join(ROOT_DIR, 'public')
const LOCAL_PRIVATE_DIR = path.join(ROOT_DIR, 'private')

function generateId() {
  return randomBytes(16).toString('hex')
}

function generateLinkToken() {
  return randomBytes(32).toString('hex')
}

function sha256Hex(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function hashPassword(password) {
  const salt = randomBytes(16)
  const derived = scryptSync(Buffer.from(password, 'utf8'), salt, 32, {
    N: 16384,
    r: 8,
    p: 5,
    maxmem: 32 * 1024 * 1024,
  })
  return `scrypt$16384$8$5$${salt.toString('hex')}$${derived.toString('hex')}`
}

function slugify(input) {
  return String(input)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

function die(message) {
  console.error(`Error: ${message}`)
  process.exit(1)
}

function writeJsonAtomic(filePath, value) {
  mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${randomBytes(6).toString('hex')}.tmp`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  renameSync(tmp, filePath)
}

function loadWorkingCatalog() {
  if (!existsSync(WORKING_CATALOG_PATH)) {
    return {
      version: 1,
      revision: 0,
      photos: [],
      albums: [],
    }
  }
  return JSON.parse(readFileSync(WORKING_CATALOG_PATH, 'utf8'))
}

function saveWorkingCatalog(catalog) {
  catalog.revision = (Number(catalog.revision) || 0) + 1
  writeJsonAtomic(WORKING_CATALOG_PATH, catalog)
}

function parseFlags(argv) {
  const positional = []
  const flags = {}
  const boolFlags = new Set([
    'publish',
    'unpublish',
    'downloadable',
    'no-download',
    'archive',
    'restore',
    'delete',
    'drafts',
    'archived',
    'albums',
    'clear',
    'clear-location',
    'clear-coords',
    'regenerate-link',
    'local',
    'help',
  ])
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (!token.startsWith('--')) {
      positional.push(token)
      continue
    }
    const eq = token.indexOf('=')
    if (eq > 2) {
      flags[token.slice(2, eq)] = token.slice(eq + 1)
      continue
    }
    const name = token.slice(2)
    if (boolFlags.has(name)) {
      flags[name] = true
    } else if (i + 1 < argv.length) {
      flags[name] = argv[++i]
    } else {
      die(`Flag --${name} requires a value.`)
    }
  }
  return { positional, flags }
}

function parseTags(raw) {
  if (!raw) return []
  const seen = new Set()
  const out = []
  for (const part of String(raw).split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

function formatShutter(seconds) {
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

function formatAperture(fNumber) {
  if (typeof fNumber !== 'number' || !Number.isFinite(fNumber) || fNumber <= 0) {
    return undefined
  }
  const rounded = Math.round(fNumber * 10) / 10
  return `f/${rounded}`
}

function formatFocalLength(mm) {
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0) {
    return undefined
  }
  return `${Math.round(mm)}mm`
}

function trimMeta(value) {
  if (value === undefined || value === null) return undefined
  const s = String(value).replace(/\0/g, '').trim()
  if (!s) return undefined
  return Buffer.byteLength(s, 'utf8') <= 300 ? s : undefined
}

function parseExifNumber(value) {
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

/**
 * Extracts the wall-clock calendar date (YYYY-MM-DD) directly from a raw EXIF
 * or ISO/XMP timestamp string so timezone-less camera timestamps (e.g.
 * `2024:01:01 02:15:00`) are never shifted by the ingest machine's timezone.
 */
function parseExifCalendarDate(value) {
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

function formatExifRational(num, scale = 10) {
  if (typeof num !== 'number' || !Number.isFinite(num) || num <= 0) return undefined
  const rounded = Math.round(num * scale)
  if (rounded <= 0) return undefined
  return rounded % scale === 0 ? `${rounded / scale}/1` : `${rounded}/${scale}`
}

function formatExifExposureRational(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return undefined
  }
  if (seconds < 1) {
    const denom = Math.round(1 / seconds)
    return denom > 0 ? `1/${denom}` : undefined
  }
  return formatExifRational(seconds, 10)
}

const ISO_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?$/

function sanitizeTimestamp(input) {
  if (typeof input !== 'string') return undefined
  const trimmed = input.trim()
  if (!trimmed || trimmed.length > 64) return undefined
  const match = ISO_TIMESTAMP_RE.exec(trimmed)
  if (!match) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6] || 0)
  if (
    year < 1900 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return undefined
  }
  const normalized = trimmed.includes(' ') ? trimmed.replace(' ', 'T') : trimmed
  const ms = match[7]
    ? Date.parse(normalized)
    : Date.UTC(year, month - 1, day, hour, minute, second)
  if (!Number.isFinite(ms) || ms <= 0) return undefined
  return normalized
}

function parseExifOffset(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (trimmed === 'Z') return '+00:00'
  if (/^[+-]\d{2}:\d{2}$/.test(trimmed)) return trimmed
  if (/^[+-]\d{4}$/.test(trimmed)) return `${trimmed.slice(0, 3)}:${trimmed.slice(3)}`
  return ''
}

function parseExifTimestamp(value) {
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

function toIsoTimestamp(ts, explicitOffset = '') {
  if (!ts.date || !ts.hasTime) return undefined
  const offset = parseExifOffset(explicitOffset) || ts.offset
  return sanitizeTimestamp(`${ts.date}T${ts.time}${offset}`)
}

function extractFilesystemTimestamps(stats) {
  const mtimeMs =
    typeof stats?.mtimeMs === 'number' && Number.isFinite(stats.mtimeMs) && stats.mtimeMs > 0
      ? stats.mtimeMs
      : 0
  const birthMs =
    typeof stats?.birthtimeMs === 'number' &&
    Number.isFinite(stats.birthtimeMs) &&
    stats.birthtimeMs > 0
      ? stats.birthtimeMs
      : 0
  const fileUpdatedAt = mtimeMs > 0 ? new Date(mtimeMs).toISOString() : undefined
  const createdMs = birthMs > 0 ? (mtimeMs > 0 ? Math.min(birthMs, mtimeMs) : birthMs) : 0
  const fileCreatedAt = createdMs > 0 ? new Date(createdMs).toISOString() : undefined
  return { fileCreatedAt, fileUpdatedAt }
}

function sanitizeCoordinates(rawLat, rawLng) {
  const lat = typeof rawLat === 'number' ? rawLat : Number(rawLat)
  const lng = typeof rawLng === 'number' ? rawLng : Number(rawLng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return undefined
  if (lat === 0 && lng === 0) return undefined
  const rLat = Math.round(lat * 100) / 100
  const rLng = Math.round(lng * 100) / 100
  return { lat: rLat === 0 ? 0 : rLat, lng: rLng === 0 ? 0 : rLng }
}

function parseCoordsFlag(raw) {
  const parts = String(raw)
    .split(',')
    .map((p) => p.trim())
  if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined
  return sanitizeCoordinates(parts[0], parts[1])
}

function buildEmbedExif({
  exif,
  rawExposure,
  rawAperture,
  rawFocalLength,
  rawIso,
  exifDateTime,
  offsetTimeOriginal,
}) {
  const ifd0 = {}
  const ifd2 = {}
  if (exif.make) ifd0.Make = exif.make
  if (exif.camera) ifd0.Model = exif.camera
  if (exif.lens) ifd2.LensModel = exif.lens
  if (rawIso && rawIso > 0) ifd2.ISOSpeedRatings = String(Math.round(rawIso))
  const exp = formatExifExposureRational(rawExposure)
  if (exp) ifd2.ExposureTime = exp
  const fnum = formatExifRational(rawAperture, 10)
  if (fnum) ifd2.FNumber = fnum
  const fl = formatExifRational(rawFocalLength, 10)
  if (fl) ifd2.FocalLength = fl
  if (exifDateTime) ifd2.DateTimeOriginal = exifDateTime
  if (offsetTimeOriginal) ifd2.OffsetTimeOriginal = offsetTimeOriginal
  const out = {}
  if (Object.keys(ifd0).length > 0) out.IFD0 = ifd0
  if (Object.keys(ifd2).length > 0) out.IFD2 = ifd2
  return Object.keys(out).length > 0 ? out : null
}

async function extractSafeExif(buffer) {
  try {
    // Pass 1: EXIF/TIFF tags only (`reviveValues: false` preserves raw camera
    // wall-clock date strings without local-timezone conversion).
    const raw =
      (await exifr.parse(buffer, {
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
        thumbnail: false,
      })) || {}

    const exif = {}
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

    // Use only the true photo-taken date (EXIF DateTimeOriginal, tag 0x9003).
    // Deliberately ignore CreateDate / DateTimeDigitized / ModifyDate for capturedDate
    // because image editors write the export timestamp there when DateTimeOriginal is absent.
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

    // Pass 2: Fallback for Lightroom/editor exports where EXIF IFD is stripped
    // and capture/file timestamps or lens live in XMP.
    // Strictly copy only allowlisted fields; creator, rights, serials, filenames,
    // history, and GPS are ignored here.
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
      const xmp = await exifr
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
          thumbnail: false,
          reviveValues: false,
        })
        .catch(() => null)
      if (xmp && typeof xmp === 'object') {
        const xmpRoot = xmp.xmp && typeof xmp.xmp === 'object' ? xmp.xmp : {}
        const xmpTiff = xmp.tiff && typeof xmp.tiff === 'object' ? xmp.tiff : {}
        const xmpExif = xmp.exif && typeof xmp.exif === 'object' ? xmp.exif : {}
        const xmpExifEx = xmp.exifEX && typeof xmp.exifEX === 'object' ? xmp.exifEX : {}
        const xmpAux = xmp.aux && typeof xmp.aux === 'object' ? xmp.aux : {}
        const xmpPhotoshop =
          xmp.photoshop && typeof xmp.photoshop === 'object' ? xmp.photoshop : {}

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
            xmpExifEx.PhotographicSensitivity ??
              xmpExif.ISOSpeedRatings ??
              xmpExif.ISO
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
        ? sanitizeCoordinates(gps.latitude, gps.longitude)
        : undefined

    // GPS is intentionally omitted from `embedExif` so downloadable JPEGs stay stripped.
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

async function computeBlurhash(jpeg640Buffer) {
  const { data, info } = await sharp(jpeg640Buffer)
    .resize({ width: 32, height: 32, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return encodeBlurhash(new Uint8ClampedArray(data), info.width, info.height, 4, 3)
}

async function generateImageVariants(orientedSharp, outDir, embedExif = null) {
  mkdirSync(outDir, { recursive: true })
  const baseBuffer = await orientedSharp
    .clone()
    .flatten({ background: '#ffffff' })
    .toBuffer()
  let buf640 = null
  for (const edge of IMAGE_SIZES) {
    // Re-embed only the sanitized camera EXIF IFD (no GPS IFD3, serials,
    // MakerNote, owner/copyright, XMP, IPTC, or embedded thumbnails).
    let pipeline = sharp(baseBuffer).resize({
      width: edge,
      height: edge,
      fit: 'inside',
      withoutEnlargement: true,
    })
    if (embedExif) {
      pipeline = pipeline.withExif(embedExif)
    }
    const out = await pipeline
      .jpeg({ quality: edge === 640 ? 84 : 88, mozjpeg: true })
      .toBuffer()
    writeFileSync(path.join(outDir, `${edge}.jpg`), out)
    if (edge === 640) buf640 = out
  }
  const blurhash = buf640 ? await computeBlurhash(buf640) : undefined
  return { blurhash }
}

function runProcess(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (err) => reject(err))
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr })
      else reject(new Error(`${cmd} exited with code ${code}: ${stderr.trim()}`))
    })
  })
}

async function ingestImage(filePath, flags) {
  const stats = statSync(filePath)
  if (stats.size > MAX_IMAGE_BYTES) {
    throw new Error(`Image exceeds 30 MiB limit (${filePath})`)
  }
  const inputBuffer = readFileSync(filePath)
  const meta = await sharp(inputBuffer, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata()
  const rawW = meta.width || 0
  const rawH = meta.height || 0
  if (rawW <= 0 || rawH <= 0 || rawW > MAX_IMAGE_DIM || rawH > MAX_IMAGE_DIM) {
    throw new Error(`Invalid image dimensions (${rawW}x${rawH})`)
  }
  if (rawW * rawH > MAX_IMAGE_PIXELS) {
    throw new Error(`Image exceeds 40 MP limit (${rawW}x${rawH})`)
  }

  const rotated = (meta.orientation || 1) >= 5
  const width = rotated ? rawH : rawW
  const height = rotated ? rawW : rawH

  const {
    exif,
    capturedDate: exifDate,
    fileCreatedAt: exifFileCreatedAt,
    fileUpdatedAt: exifFileUpdatedAt,
    coordinates: exifCoordinates,
    embedExif,
  } = await extractSafeExif(inputBuffer)
  const fsTimestamps = extractFilesystemTimestamps(stats)
  const fileCreatedAt = exifFileCreatedAt || fsTimestamps.fileCreatedAt
  const fileUpdatedAt = exifFileUpdatedAt || fsTimestamps.fileUpdatedAt
  let coordinates = exifCoordinates
  if (flags['clear-coords']) {
    coordinates = undefined
  } else if (flags.coords !== undefined) {
    coordinates = parseCoordsFlag(flags.coords)
    if (!coordinates) {
      throw new Error(`Invalid --coords value (${flags.coords}). Use "lat,lng".`)
    }
  }
  const capturedDate = flags.date ? String(flags.date) : exifDate
  let finalEmbedExif = embedExif
  if (flags.date) {
    const overrideTs = parseExifTimestamp(String(flags.date))
    if (overrideTs.exifDateTime) {
      finalEmbedExif = {
        ...(embedExif || {}),
        IFD2: { ...(embedExif?.IFD2 || {}), DateTimeOriginal: overrideTs.exifDateTime },
      }
      if (overrideTs.offset) finalEmbedExif.IFD2.OffsetTimeOriginal = overrideTs.offset
      else delete finalEmbedExif.IFD2.OffsetTimeOriginal
    }
  }
  const id = generateId()
  const outDir = path.join(WORKING_MEDIA_DIR, id)
  const { blurhash } = await generateImageVariants(
    sharp(inputBuffer).rotate(),
    outDir,
    finalEmbedExif
  )

  mkdirSync(WORKING_ORIGINALS_DIR, { recursive: true })
  const ext = path.extname(filePath).toLowerCase() || '.jpg'
  copyFileSync(filePath, path.join(WORKING_ORIGINALS_DIR, `${id}${ext}`))

  const nowIso = new Date().toISOString()
  return {
    id,
    filename: path.basename(filePath),
    alt: flags.alt ? String(flags.alt) : '',
    caption: flags.caption ? String(flags.caption) : '',
    ...(trimMeta(flags.location) ? { location: trimMeta(flags.location) } : {}),
    ...(coordinates ? { coordinates } : {}),
    tags: parseTags(flags.tags),
    published: Boolean(flags.publish),
    ...(flags.downloadable ? { downloadable: true } : {}),
    uploadedAt: nowIso,
    updatedAt: nowIso,
    ...(fileCreatedAt ? { fileCreatedAt } : {}),
    ...(fileUpdatedAt ? { fileUpdatedAt } : {}),
    capturedDate,
    width,
    height,
    kind: 'image',
    exif,
    blurhash,
  }
}

async function ingestVideo(filePath, flags) {
  const stats = statSync(filePath)
  if (stats.size > MAX_VIDEO_BYTES) {
    throw new Error(`Video exceeds 512 MiB limit (${filePath})`)
  }
  const fsTimestamps = extractFilesystemTimestamps(stats)

  let probeRaw
  try {
    const res = await runProcess('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height,side_data_list:format=duration:format_tags=creation_time',
      '-of',
      'json',
      filePath,
    ])
    probeRaw = JSON.parse(res.stdout)
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error('ffprobe/ffmpeg must be installed on PATH to ingest videos.')
    }
    throw err
  }

  const duration = Number(probeRaw?.format?.duration || 0)
  if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_VIDEO_SECONDS) {
    throw new Error(`Video duration must be between 0 and ${MAX_VIDEO_SECONDS} seconds.`)
  }
  const fileCreatedAt =
    sanitizeTimestamp(probeRaw?.format?.tags?.creation_time) || fsTimestamps.fileCreatedAt
  const fileUpdatedAt = fsTimestamps.fileUpdatedAt

  const id = generateId()
  const outDir = path.join(WORKING_MEDIA_DIR, id)
  mkdirSync(outDir, { recursive: true })
  const outMp4 = path.join(outDir, 'video.mp4')
  const tmpPoster = path.join(os.tmpdir(), `poster-${id}.jpg`)

  try {
    await runProcess('ffmpeg', [
      '-y',
      '-i',
      filePath,
      '-map_metadata',
      '-1',
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-vf',
      "scale='if(gte(iw,ih),min(1920,iw),-2)':'if(gte(iw,ih),-2,min(1920,ih))',fps=fps=min(30\\,source_fps)",
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      outMp4,
    ])

    await runProcess('ffmpeg', [
      '-y',
      '-ss',
      String(Math.min(1, duration / 4)),
      '-i',
      outMp4,
      '-frames:v',
      '1',
      '-q:v',
      '2',
      tmpPoster,
    ])

    const posterBuf = readFileSync(tmpPoster)
    const posterMeta = await sharp(posterBuf).metadata()
    const { blurhash } = await generateImageVariants(sharp(posterBuf), outDir)

    mkdirSync(WORKING_ORIGINALS_DIR, { recursive: true })
    const ext = path.extname(filePath).toLowerCase() || '.mp4'
    copyFileSync(filePath, path.join(WORKING_ORIGINALS_DIR, `${id}${ext}`))

    const nowIso = new Date().toISOString()
    return {
      id,
      filename: path.basename(filePath),
      alt: flags.alt ? String(flags.alt) : '',
      caption: flags.caption ? String(flags.caption) : '',
      ...(trimMeta(flags.location) ? { location: trimMeta(flags.location) } : {}),
      tags: parseTags(flags.tags),
      published: Boolean(flags.publish),
      ...(flags.downloadable ? { downloadable: true } : {}),
      uploadedAt: nowIso,
      updatedAt: nowIso,
      ...(fileCreatedAt ? { fileCreatedAt } : {}),
      ...(fileUpdatedAt ? { fileUpdatedAt } : {}),
      capturedDate: flags.date ? String(flags.date) : '',
      width: posterMeta.width || 1280,
      height: posterMeta.height || 720,
      kind: 'video',
      duration: Math.round(duration * 10) / 10,
      exif: {},
      blurhash,
    }
  } finally {
    if (existsSync(tmpPoster)) rmSync(tmpPoster, { force: true })
  }
}

function findAlbum(catalog, ref) {
  return catalog.albums.find(
    (a) => a.id === ref || a.slug === ref || a.id.startsWith(ref)
  )
}

function findPhoto(catalog, ref) {
  const matches = catalog.photos.filter((p) => p.id === ref || p.id.startsWith(ref))
  if (matches.length > 1) die(`Ambiguous photo prefix "${ref}".`)
  return matches[0]
}

function orderPhotostream(publicPhotos, order) {
  const byUploadDesc = (a, b) => {
    const diff = (Date.parse(b.uploadedAt) || 0) - (Date.parse(a.uploadedAt) || 0)
    return diff !== 0 ? diff : b.id.localeCompare(a.id)
  }
  if (!order || order.length === 0) return [...publicPhotos].sort(byUploadDesc)
  const byId = new Map(publicPhotos.map((p) => [p.id, p]))
  const set = new Set(order)
  const unlisted = publicPhotos.filter((p) => !set.has(p.id)).sort(byUploadDesc)
  const listed = []
  const seen = new Set()
  for (const id of order) {
    if (seen.has(id)) continue
    seen.add(id)
    const p = byId.get(id)
    if (p) listed.push(p)
  }
  return [...unlisted, ...listed]
}

function buildPublication(working, { nowIso, releaseId, publicMediaUrl }) {
  const active = new Map(working.photos.filter((p) => !p.archived).map((p) => [p.id, p]))
  const publicAlbumPhotoIds = new Set()
  const protectedPhotoIds = new Set()
  const publicAlbums = []
  const protectedAlbums = []

  const toBase = (p) => {
    const rec = {
      id: p.id,
      alt: p.alt || '',
      caption: p.caption || '',
      tags: Array.isArray(p.tags) ? p.tags : [],
      uploadedAt: p.uploadedAt,
      capturedDate: p.capturedDate || '',
      width: p.width,
      height: p.height,
      exif: p.exif || {},
    }
    if (p.updatedAt) rec.updatedAt = p.updatedAt
    if (p.fileCreatedAt) rec.fileCreatedAt = p.fileCreatedAt
    if (p.fileUpdatedAt) rec.fileUpdatedAt = p.fileUpdatedAt
    if (p.location) rec.location = p.location
    if (p.coordinates) {
      const cleanCoords = sanitizeCoordinates(p.coordinates.lat, p.coordinates.lng)
      if (cleanCoords) rec.coordinates = cleanCoords
    }
    if (p.blurhash) rec.blurhash = p.blurhash
    if (p.downloadable) rec.downloadable = true
    if (p.kind === 'video') {
      rec.kind = 'video'
      rec.duration = p.duration
    } else if (p.kind === 'image') {
      rec.kind = 'image'
    }
    return rec
  }

  for (const album of working.albums) {
    if (!album.published) continue
    const photoIds = album.photoIds.filter((id) => active.has(id))
    const coverId = photoIds.includes(album.coverId) ? album.coverId : ''
    if (album.access === 'public' || !album.access) {
      for (const id of photoIds) publicAlbumPhotoIds.add(id)
      publicAlbums.push({
        id: album.id,
        title: album.title,
        slug: album.slug,
        description: album.description || '',
        published: true,
        access: 'public',
        photoIds,
        coverId,
      })
    } else {
      if (!HEX_ID_RE.test(album.accessVersion || '')) {
        die(`Protected album "${album.title}" is missing accessVersion.`)
      }
      if (album.access === 'password' && !album.passwordHash) {
        die(`Password album "${album.title}" has no password set.`)
      }
      if (album.access === 'link' && !album.linkHash) {
        die(`Share-link album "${album.title}" has no link key set.`)
      }
      for (const id of photoIds) protectedPhotoIds.add(id)
      protectedAlbums.push({
        id: album.id,
        title: album.title,
        slug: album.slug,
        description: album.description || '',
        published: true,
        access: album.access,
        photoIds,
        coverId,
        accessVersion: album.accessVersion,
        ...(album.access === 'password'
          ? { passwordHash: album.passwordHash }
          : { linkHash: album.linkHash }),
      })
    }
  }

  const publicRecords = [...active.values()].filter(
    (p) => p.published || publicAlbumPhotoIds.has(p.id)
  )
  const ordered = orderPhotostream(publicRecords, working.photostreamOrder)
  const publicPhotos = ordered.map((p) => {
    const base = toBase(p)
    const isVideo = base.kind === 'video'
    return {
      ...base,
      thumbnail: publicMediaUrl(p.id, '640.jpg'),
      src: publicMediaUrl(p.id, isVideo ? 'video.mp4' : '2560.jpg'),
      ...(!isVideo ? { medium: publicMediaUrl(p.id, '1280.jpg') } : {}),
    }
  })

  const hasProtected = protectedAlbums.length > 0
  const publicCatalog = {
    version: 1,
    publishedAt: nowIso,
    ...(hasProtected ? { protectedRelease: releaseId } : {}),
    photos: publicPhotos,
    albums: publicAlbums,
  }
  const protectedRelease = hasProtected
    ? {
        version: 1,
        albums: protectedAlbums,
        photos: [...protectedPhotoIds].map((id) => toBase(active.get(id))),
      }
    : null

  return {
    publicCatalog,
    protectedRelease,
    publicPhotoIds: ordered.map((p) => p.id),
    protectedPhotoIds: [...protectedPhotoIds],
    protectedAlbums,
  }
}

function variantFilesFor(photo) {
  const files = ['640.jpg', '1280.jpg', '2560.jpg']
  if (photo.kind === 'video') files.push('video.mp4')
  return files
}

async function blobExists(key, token) {
  try {
    await blobHead(key, { token })
    return true
  } catch (err) {
    if (err && err.name === 'BlobNotFoundError') return false
    throw err
  }
}

async function publishCatalog(working, flags) {
  const publicToken =
    process.env.PHOTOS_PUBLIC_BLOB_TOKEN?.trim() ||
    process.env.BLOB_READ_WRITE_TOKEN?.trim()
  const privateToken = process.env.PHOTOS_PRIVATE_BLOB_TOKEN?.trim()
  const useLocal =
    Boolean(flags.local) ||
    process.env.PHOTOS_STORAGE?.trim().toLowerCase() === 'local' ||
    !publicToken

  const releaseId = generateId()
  const nowIso = new Date().toISOString()
  const photosById = new Map(working.photos.map((p) => [p.id, p]))

  let publicBaseUrl = '/photos/media'
  if (!useLocal) {
    const explicit = process.env.PHOTOS_PUBLIC_BLOB_URL?.trim()
    if (explicit) {
      publicBaseUrl = `${explicit.replace(/\/+$/, '')}/photos`
    } else {
      const m = /^vercel_blob_rw_([a-zA-Z0-9]+)_/.exec(publicToken)
      if (!m) die('Could not derive Vercel Blob public URL from token; set PHOTOS_PUBLIC_BLOB_URL.')
      publicBaseUrl = `https://${m[1].toLowerCase()}.public.blob.vercel-storage.com/photos`
    }
  }

  const plan = buildPublication(working, {
    nowIso,
    releaseId,
    publicMediaUrl: (id, variant) => `${publicBaseUrl}/${id}/${variant}`,
  })

  if (useLocal) {
    for (const id of plan.publicPhotoIds) {
      const photo = photosById.get(id)
      const destDir = path.join(LOCAL_PUBLIC_DIR, 'photos', id)
      mkdirSync(destDir, { recursive: true })
      for (const file of variantFilesFor(photo)) {
        const src = path.join(WORKING_MEDIA_DIR, id, file)
        if (!existsSync(src)) die(`Missing derivative ${src}`)
        copyFileSync(src, path.join(destDir, file))
      }
    }
    for (const id of plan.protectedPhotoIds) {
      const photo = photosById.get(id)
      const destDir = path.join(LOCAL_PRIVATE_DIR, 'photos', id)
      mkdirSync(destDir, { recursive: true })
      for (const file of variantFilesFor(photo)) {
        const src = path.join(WORKING_MEDIA_DIR, id, file)
        if (!existsSync(src)) die(`Missing derivative ${src}`)
        copyFileSync(src, path.join(destDir, file))
      }
    }
    // Write immutable protected release BEFORE updating the public index pointer.
    if (plan.protectedRelease) {
      writeJsonAtomic(
        path.join(LOCAL_PRIVATE_DIR, 'releases', `${releaseId}.json`),
        plan.protectedRelease
      )
    }
    writeJsonAtomic(path.join(LOCAL_PUBLIC_DIR, 'index.json'), plan.publicCatalog)
    console.log(
      `Published locally to ${ROOT_DIR} (${plan.publicPhotoIds.length} public item(s), ${plan.publicCatalog.albums.length} public album(s), ${plan.protectedAlbums.length} protected album(s)).`
    )
  } else {
    if (plan.protectedRelease && !privateToken) {
      die('PHOTOS_PRIVATE_BLOB_TOKEN is required to publish protected albums.')
    }
    for (const id of plan.publicPhotoIds) {
      const photo = photosById.get(id)
      for (const file of variantFilesFor(photo)) {
        const key = `photos/${id}/${file}`
        if (await blobExists(key, publicToken)) continue
        const src = path.join(WORKING_MEDIA_DIR, id, file)
        if (!existsSync(src)) die(`Missing derivative ${src}`)
        await blobPut(key, readFileSync(src), {
          access: 'public',
          token: publicToken,
          addRandomSuffix: false,
          allowOverwrite: false,
          contentType: file.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg',
          cacheControlMaxAge: 31536000,
          multipart: file.endsWith('.mp4'),
        })
        console.log(`  uploaded public/${key}`)
      }
    }
    for (const id of plan.protectedPhotoIds) {
      const photo = photosById.get(id)
      for (const file of variantFilesFor(photo)) {
        const key = `photos/${id}/${file}`
        if (await blobExists(key, privateToken)) continue
        const src = path.join(WORKING_MEDIA_DIR, id, file)
        if (!existsSync(src)) die(`Missing derivative ${src}`)
        await blobPut(key, readFileSync(src), {
          access: 'private',
          token: privateToken,
          addRandomSuffix: false,
          allowOverwrite: false,
          contentType: file.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg',
          cacheControlMaxAge: 0,
          multipart: file.endsWith('.mp4'),
        })
        console.log(`  uploaded private/${key}`)
      }
    }
    if (plan.protectedRelease) {
      const releaseKey = `releases/${releaseId}.json`
      await blobPut(releaseKey, JSON.stringify(plan.protectedRelease), {
        access: 'private',
        token: privateToken,
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: 'application/json; charset=utf-8',
        cacheControlMaxAge: 0,
      })
      console.log(`  uploaded private/${releaseKey}`)
    }
    await blobPut('index.json', JSON.stringify(plan.publicCatalog), {
      access: 'public',
      token: publicToken,
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json; charset=utf-8',
      cacheControlMaxAge: 0,
    })
    console.log(
      `Published to Vercel Blob (${plan.publicPhotoIds.length} public item(s), ${plan.publicCatalog.albums.length} public album(s), ${plan.protectedAlbums.length} protected album(s)).`
    )
  }

  working.publishedAt = nowIso
  if (plan.protectedRelease) working.protectedRelease = releaseId
  else delete working.protectedRelease
  working.publishedRevision = (Number(working.revision) || 0) + 1
  saveWorkingCatalog(working)

  const siteUrl = (flags['site-url'] || 'http://localhost:3000').replace(/\/+$/, '')
  const linkAlbums = working.albums.filter(
    (a) => a.published && a.access === 'link' && a.linkToken
  )
  const pwAlbums = working.albums.filter((a) => a.published && a.access === 'password')
  if (linkAlbums.length > 0 || pwAlbums.length > 0) {
    console.log('\nPrivate album URLs:')
    for (const a of linkAlbums) {
      console.log(`  [link]     ${a.title}: ${siteUrl}/photos/private/${a.id}#key=${a.linkToken}`)
    }
    for (const a of pwAlbums) {
      console.log(`  [password] ${a.title}: ${siteUrl}/photos/private/${a.id}`)
    }
  }
}

async function seedDemo() {
  const catalog = loadWorkingCatalog()
  if (catalog.photos.length > 0) {
    die(
      `Working catalog at ${WORKING_CATALOG_PATH} already has ${catalog.photos.length} item(s). Remove ${ROOT_DIR} first to re-seed.`
    )
  }

  const samples = [
    {
      wallpaper: 'mt-takao-1',
      title: 'Overlooking Mt. Takao',
      alt: 'Mountain ridge and forested slopes at Mt. Takao',
      location: 'Hachioji, Tokyo',
      tags: ['japan', 'tokyo', 'mountains'],
      w: 1600,
      h: 900,
      c1: '#1e3a5f',
      c2: '#d99b66',
      pub: true,
    },
    {
      wallpaper: 'kiyomizudera-1',
      file: 'kiyomizudera-1.jpg',
      title: 'Kiyomizu-dera pagoda',
      alt: 'Tall pagoda rising above trees in Kyoto',
      location: 'Kyoto, Japan',
      tags: ['japan', 'kyoto', 'architecture'],
      w: 1200,
      h: 1800,
      c1: '#1b1734',
      c2: '#c85a32',
      pub: true,
    },
    {
      wallpaper: 'peach-blossom-1',
      title: 'Spring peach blossoms',
      alt: 'Soft pink peach blossoms blooming against a blue sky',
      location: 'Melbourne, Australia',
      tags: ['spring', 'flowers', 'nature'],
      w: 1600,
      h: 900,
      c1: '#4a2535',
      c2: '#e8a5b8',
      pub: true,
    },
    {
      wallpaper: 'fumushi-inari-1',
      title: 'Fushimi Inari at golden hour',
      alt: 'Vermilion torii gate bathed in warm sunset light',
      location: 'Kyoto, Japan',
      tags: ['japan', 'kyoto', 'sunset'],
      w: 1600,
      h: 900,
      c1: '#4a1c1a',
      c2: '#d96b38',
      pub: true,
    },
    {
      wallpaper: 'himeji-castle-1',
      title: 'Himeji Castle',
      alt: 'White hilltop keep of Himeji Castle under clear sky',
      location: 'Himeji, Hyogo',
      tags: ['japan', 'architecture'],
      w: 1600,
      h: 900,
      c1: '#283655',
      c2: '#a8b8d0',
      pub: true,
    },
    {
      wallpaper: 'deer-of-nara-1',
      title: 'Quiet afternoon in Nara Park',
      alt: 'Sika deer resting among trees in Nara',
      location: 'Nara, Japan',
      tags: ['japan', 'nature', 'animals'],
      w: 1600,
      h: 900,
      c1: '#17352a',
      c2: '#6b9e78',
      pub: true,
    },
    {
      wallpaper: 'cks-hall-taipei-1',
      file: 'cks-hall-taipei-1.png',
      title: 'Chiang Kai-shek Memorial Hall',
      alt: 'Memorial hall plaza in Taipei under dramatic clouds',
      location: 'Taipei, Taiwan',
      tags: ['taiwan', 'architecture'],
      w: 1600,
      h: 1067,
      c1: '#23395d',
      c2: '#d4e4f7',
      pub: true,
    },
    {
      wallpaper: 'hakone-ropeway-1',
      title: 'Above the valley on Hakone Ropeway',
      alt: 'Misty mountain ridge above Hakone valley',
      location: 'Hakone, Kanagawa',
      tags: ['japan', 'mountains', 'travel'],
      w: 1600,
      h: 900,
      c1: '#2b5876',
      c2: '#89a7b1',
      pub: true,
    },
    {
      wallpaper: 'great-wall-1',
      title: 'Great Wall ridge',
      alt: 'Stone ramparts winding along mountain crests',
      location: 'Beijing, China',
      tags: ['china', 'mountains', 'travel'],
      w: 1600,
      h: 900,
      c1: '#3a4f41',
      c2: '#c2b280',
      pub: true,
    },
    {
      title: 'Private dinner toast (link-only)',
      alt: 'Warm candlelight gradient placeholder',
      location: 'Melbourne, Australia',
      tags: ['family'],
      w: 1600,
      h: 1067,
      c1: '#3b1f2b',
      c2: '#d4a373',
      pub: false,
    },
    {
      title: 'Studio proof sheet (password-only)',
      alt: 'Deep charcoal and sage studio backdrop placeholder',
      location: 'Melbourne, Australia',
      tags: ['studio'],
      w: 1200,
      h: 1600,
      c1: '#232931',
      c2: '#4ecca3',
      pub: false,
    },
  ]

  const wallpaperDir = path.resolve(process.cwd(), 'public/downloads/wallpapers')
  const resolveWallpaperPreview = (sample) => {
    if (!sample.wallpaper || !existsSync(wallpaperDir)) return null
    const candidates = sample.file
      ? [sample.file, 'preview.webp', 'preview.jpg', 'preview.png']
      : ['preview.webp', 'preview.jpg', 'preview.png']
    for (const name of candidates) {
      const p = path.join(wallpaperDir, sample.wallpaper, name)
      if (existsSync(p)) return p
    }
    return null
  }
  const resolveWallpaperMetadataSource = (sample) => {
    if (!sample.wallpaper || !existsSync(wallpaperDir)) return null
    const candidates = [
      `${sample.wallpaper}.jpg`,
      `${sample.wallpaper}.jpeg`,
      `${sample.wallpaper}.png`,
      ...(sample.file ? [sample.file] : []),
    ]
    for (const name of candidates) {
      const p = path.join(wallpaperDir, sample.wallpaper, name)
      if (existsSync(p)) return p
    }
    return null
  }

  const ids = []
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    const id = generateId()
    const outDir = path.join(WORKING_MEDIA_DIR, id)
    let sourceSharp
    let width = s.w
    let height = s.h
    let extractedExif = {}
    let extractedDate = ''
    let extractedFileCreatedAt
    let extractedFileUpdatedAt
    let extractedEmbedExif = null

    const previewPath = resolveWallpaperPreview(s)
    if (previewPath) {
      const buf = readFileSync(previewPath)
      const metaSource = resolveWallpaperMetadataSource(s)
      if (metaSource) {
        const metaBuf = metaSource === previewPath ? buf : readFileSync(metaSource)
        const parsed = await extractSafeExif(metaBuf)
        extractedExif = parsed.exif
        extractedDate = parsed.capturedDate
        extractedFileCreatedAt = parsed.fileCreatedAt
        extractedFileUpdatedAt = parsed.fileUpdatedAt
        extractedEmbedExif = parsed.embedExif
      }
      const fsTimestamps = extractFilesystemTimestamps(statSync(metaSource || previewPath))
      if (!extractedFileCreatedAt) extractedFileCreatedAt = fsTimestamps.fileCreatedAt
      if (!extractedFileUpdatedAt) extractedFileUpdatedAt = fsTimestamps.fileUpdatedAt
      const meta = await sharp(buf).metadata()
      const rotated = (meta.orientation || 1) >= 5
      width = (rotated ? meta.height : meta.width) || s.w
      height = (rotated ? meta.width : meta.height) || s.h
      sourceSharp = sharp(buf).rotate()
    } else {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w}" height="${s.h}" viewBox="0 0 ${s.w} ${s.h}">
        <defs>
          <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${s.c1}"/>
            <stop offset="100%" stop-color="${s.c2}"/>
          </linearGradient>
          <radialGradient id="r" cx="72%" cy="28%" r="55%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#g)"/>
        <rect width="100%" height="100%" fill="url(#r)"/>
        <circle cx="${Math.round(s.w * 0.72)}" cy="${Math.round(s.h * 0.28)}" r="${Math.round(Math.min(s.w, s.h) * 0.1)}" fill="#ffffff" fill-opacity="0.18"/>
      </svg>`
      sourceSharp = sharp(Buffer.from(svg))
    }

    const { blurhash } = await generateImageVariants(
      sourceSharp,
      outDir,
      extractedEmbedExif
    )
    catalog.photos.push({
      id,
      filename: `demo-${i + 1}.jpg`,
      alt: s.alt,
      caption: s.title,
      location: s.location,
      tags: s.tags,
      published: s.pub,
      uploadedAt: new Date(Date.now() - (samples.length - i) * 3600_000).toISOString(),
      updatedAt: new Date(Date.now() - (samples.length - i) * 3600_000).toISOString(),
      ...(extractedFileCreatedAt ? { fileCreatedAt: extractedFileCreatedAt } : {}),
      ...(extractedFileUpdatedAt ? { fileUpdatedAt: extractedFileUpdatedAt } : {}),
      capturedDate: extractedDate,
      width,
      height,
      kind: 'image',
      exif: extractedExif,
      blurhash,
    })
    ids.push(id)
  }

  const linkToken = generateLinkToken()
  const demoPassword = 'demo-album-password'

  catalog.albums.push(
    {
      id: generateId(),
      title: 'Japan',
      slug: 'japan',
      description: 'Notes from Kyoto, Tokyo, Himeji, Nara, and Hakone.',
      published: true,
      access: 'public',
      photoIds: [ids[0], ids[1], ids[3], ids[4], ids[5], ids[7]],
      coverId: ids[1],
    },
    {
      id: generateId(),
      title: 'Across East Asia & Home',
      slug: 'across-east-asia-and-home',
      description: 'Taipei, Beijing, and spring blossoms in Melbourne.',
      published: true,
      access: 'public',
      photoIds: [ids[6], ids[8], ids[2]],
      coverId: ids[6],
    },
    {
      id: generateId(),
      title: 'Family Dinner',
      slug: 'family-dinner',
      description: 'Shared via private link only.',
      published: true,
      access: 'link',
      photoIds: [ids[9]],
      coverId: ids[9],
      linkToken,
      linkHash: sha256Hex(linkToken),
      accessVersion: generateId(),
    },
    {
      id: generateId(),
      title: 'Client Proofs',
      slug: 'client-proofs',
      description: 'Protected with a password.',
      published: true,
      access: 'password',
      photoIds: [ids[10], ids[1]],
      coverId: ids[10],
      passwordHash: hashPassword(demoPassword),
      passwordSet: true,
      accessVersion: generateId(),
    }
  )

  saveWorkingCatalog(catalog)
  await publishCatalog(catalog, { local: true })
  console.log(`\nDemo password for "Client Proofs": ${demoPassword}`)
  if (!process.env.ALBUM_SESSION_SECRET) {
    console.log(
      'Tip: set ALBUM_SESSION_SECRET (32+ bytes) in .env.local to test opening the private albums.'
    )
  }
}

function resolvePassword(flags) {
  if (flags['password-env']) {
    const val = process.env[flags['password-env']]
    if (typeof val !== 'string' || val.length === 0) {
      die(`Environment variable ${flags['password-env']} is empty or unset.`)
    }
    return val
  }
  if (typeof flags.password === 'string' && flags.password.length > 0) {
    return flags.password
  }
  die('Provide --password <value> or --password-env <VAR> for password-protected albums.')
}

function printHelp() {
  console.log(`Usage: npm run photos -- <command> [options]

Commands:
  ingest <files...> [--publish] [--downloadable] [--album <ref>] [--alt ...] [--caption ...]
                    [--location ...] [--coords lat,lng | --clear-coords]
                    [--tags "a,b"] [--date YYYY-MM-DD]
  list [--drafts] [--archived] [--albums]
  photo <id> [--alt ...] [--caption ...] [--location ... | --clear-location]
             [--coords lat,lng | --clear-coords] [--tags "a,b"] [--date YYYY-MM-DD] [--make ...] [--camera ...]
             [--lens ...] [--iso ...] [--shutter ...] [--aperture ...]
             [--focal-length ...] [--publish|--unpublish] [--downloadable|--no-download] [--archive|--restore] [--delete]
  album create <title> [--slug ...] [--description ...]
                       [--access public|link|password] [--password-env VAR | --password ...]
                       [--publish]
  album update <ref> [--title ...] [--slug ...] [--description ...] [--cover <id>]
                     [--add id1,id2] [--remove id1,id2] [--order id1,id2]
                     [--sort-date asc|desc] [--access public|link|password]
                     [--password-env VAR | --password ...] [--regenerate-link]
                     [--publish|--unpublish]
  album delete <ref>
  order <id1,id2,...> | --clear
  publish [--local] [--site-url https://ericjiang.dev]
  push-working
  pull-working
  hash-password [--password-env VAR | --password ...]
  seed-demo
`)
}

async function pushWorking() {
  const privateToken = process.env.PHOTOS_PRIVATE_BLOB_TOKEN?.trim()
  if (!privateToken) {
    die('PHOTOS_PRIVATE_BLOB_TOKEN is required for push-working.')
  }
  const catalog = loadWorkingCatalog()
  let uploaded = 0
  for (const photo of catalog.photos) {
    for (const file of variantFilesFor(photo)) {
      const src = path.join(WORKING_MEDIA_DIR, photo.id, file)
      if (!existsSync(src)) continue
      const key = `working/media/${photo.id}/${file}`
      if (await blobExists(key, privateToken)) continue
      await blobPut(key, readFileSync(src), {
        access: 'private',
        token: privateToken,
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: file.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg',
        cacheControlMaxAge: 0,
        multipart: file.endsWith('.mp4'),
      })
      uploaded += 1
      console.log(`  uploaded private/${key}`)
    }
  }
  await blobPut('working/catalog.json', `${JSON.stringify(catalog, null, 2)}\n`, {
    access: 'private',
    token: privateToken,
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json; charset=utf-8',
    cacheControlMaxAge: 0,
  })
  console.log(
    `Pushed working catalog (rev ${catalog.revision}, ${catalog.photos.length} photo(s), ${catalog.albums.length} album(s), ${uploaded} new derivative(s)) to private store.`
  )
}

async function pullWorking() {
  const privateToken = process.env.PHOTOS_PRIVATE_BLOB_TOKEN?.trim()
  if (!privateToken) {
    die('PHOTOS_PRIVATE_BLOB_TOKEN is required for pull-working.')
  }
  const res = await blobGet('working/catalog.json', {
    access: 'private',
    token: privateToken,
    useCache: false,
  })
  if (!res || res.statusCode !== 200) {
    die('No remote working/catalog.json found in the private Blob store.')
  }
  const text = await new Response(res.stream).text()
  const catalog = JSON.parse(text)
  let downloaded = 0
  for (const photo of catalog.photos || []) {
    const destDir = path.join(WORKING_MEDIA_DIR, photo.id)
    mkdirSync(destDir, { recursive: true })
    for (const file of variantFilesFor(photo)) {
      const dest = path.join(destDir, file)
      if (existsSync(dest)) continue
      const remote = await blobGet(`working/media/${photo.id}/${file}`, {
        access: 'private',
        token: privateToken,
        useCache: false,
      })
      if (!remote || remote.statusCode !== 200) continue
      const buf = Buffer.from(await new Response(remote.stream).arrayBuffer())
      writeFileSync(dest, buf)
      downloaded += 1
    }
  }
  writeJsonAtomic(WORKING_CATALOG_PATH, catalog)
  console.log(
    `Pulled working catalog (rev ${catalog.revision}, ${(catalog.photos || []).length} photo(s), ${(catalog.albums || []).length} album(s), ${downloaded} new derivative(s)) into ${WORKING_DIR}.`
  )
}

async function main() {
  const { positional, flags } = parseFlags(process.argv.slice(2))
  const [command, sub, ...rest] = positional
  if (!command || flags.help || command === 'help') {
    printHelp()
    return
  }

  if (command === 'seed-demo') {
    await seedDemo()
    return
  }

  if (command === 'hash-password') {
    let pw = ''
    if (flags['password-env'] || flags.password !== undefined) {
      pw = resolvePassword(flags)
    } else if (!process.stdin.isTTY) {
      pw = readFileSync(0, 'utf8').replace(/\r?\n$/, '')
    }
    if (!pw) {
      die(
        'Pass --password-env VAR (recommended), --password <value>, or pipe the password on stdin.'
      )
    }
    console.log(`PHOTOS_ADMIN_PASSWORD_HASH='${hashPassword(pw)}'`)
    return
  }

  if (command === 'push-working') {
    await pushWorking()
    return
  }

  if (command === 'pull-working') {
    await pullWorking()
    return
  }

  const catalog = loadWorkingCatalog()

  if (command === 'ingest') {
    const files = [sub, ...rest].filter(Boolean)
    if (files.length === 0) die('Provide one or more image/video file paths.')
    let targetAlbum = null
    if (flags.album) {
      targetAlbum = findAlbum(catalog, flags.album)
      if (!targetAlbum) die(`Album not found: ${flags.album}`)
    }
    for (const file of files) {
      const abs = path.resolve(file)
      if (!existsSync(abs)) {
        console.error(`Skipping missing file: ${file}`)
        continue
      }
      const ext = path.extname(abs).toLowerCase()
      let record
      if (['.jpg', '.jpeg', '.png'].includes(ext)) {
        record = await ingestImage(abs, flags)
      } else if (['.mp4', '.mov'].includes(ext)) {
        record = await ingestVideo(abs, flags)
      } else {
        console.error(`Skipping unsupported format (${ext}): ${file}`)
        continue
      }
      catalog.photos.push(record)
      if (targetAlbum && !targetAlbum.photoIds.includes(record.id)) {
        targetAlbum.photoIds.push(record.id)
      }
      console.log(
        `Ingested ${record.kind} ${record.id.slice(0, 10)} (${record.width}x${record.height}) — ${record.filename}`
      )
    }
    saveWorkingCatalog(catalog)
    console.log('Saved to working catalog. Run `npm run photos -- publish` when ready.')
    return
  }

  if (command === 'list') {
    if (flags.albums) {
      if (catalog.albums.length === 0) {
        console.log('No albums.')
        return
      }
      for (const a of catalog.albums) {
        const status = a.published ? a.access : 'draft'
        console.log(`${a.id.slice(0, 10)}  [${status.padEnd(8)}]  ${String(a.photoIds.length).padStart(3)}  ${a.slug}  — ${a.title}`)
      }
      return
    }
    const items = catalog.photos.filter((p) => {
      if (flags.archived) return Boolean(p.archived)
      if (p.archived) return false
      if (flags.drafts) return !p.published
      return true
    })
    if (items.length === 0) {
      console.log('No matching items.')
      return
    }
    for (const p of items) {
      const status = p.archived ? 'archived' : p.published ? 'public' : 'draft'
      console.log(
        `${p.id.slice(0, 10)}  [${status.padEnd(8)}]  ${(p.kind || 'image').padEnd(5)}  ${(p.capturedDate || 'undated').padEnd(10)}  ${p.caption || p.filename || ''}`
      )
    }
    return
  }

  if (command === 'photo') {
    if (!sub) die('Provide a photo ID or prefix.')
    const photo = findPhoto(catalog, sub)
    if (!photo) die(`Photo not found: ${sub}`)
    if (flags.delete) {
      catalog.photos = catalog.photos.filter((p) => p.id !== photo.id)
      for (const a of catalog.albums) {
        a.photoIds = a.photoIds.filter((id) => id !== photo.id)
        if (a.coverId === photo.id) a.coverId = ''
      }
      if (catalog.photostreamOrder) {
        catalog.photostreamOrder = catalog.photostreamOrder.filter((id) => id !== photo.id)
      }
      saveWorkingCatalog(catalog)
      console.log(`Removed ${photo.id} from working catalog. Run publish to update live manifests.`)
      return
    }
    if (flags.alt !== undefined) photo.alt = String(flags.alt)
    if (flags.caption !== undefined) photo.caption = String(flags.caption)
    if (flags['clear-location']) delete photo.location
    else if (flags.location !== undefined) {
      const loc = trimMeta(flags.location)
      if (loc) photo.location = loc
      else delete photo.location
    }
    if (flags['clear-coords']) delete photo.coordinates
    else if (flags.coords !== undefined) {
      const clean = parseCoordsFlag(flags.coords)
      if (!clean) die('Invalid --coords value. Use "lat,lng" (e.g. 35.68,139.65).')
      photo.coordinates = clean
    }
    if (flags.tags !== undefined) photo.tags = parseTags(flags.tags)
    if (flags.date !== undefined) photo.capturedDate = String(flags.date)
    const exifMap = {
      make: 'make',
      camera: 'camera',
      lens: 'lens',
      iso: 'iso',
      shutter: 'shutter',
      aperture: 'aperture',
      'focal-length': 'focalLength',
    }
    photo.exif = photo.exif || {}
    for (const [flag, key] of Object.entries(exifMap)) {
      if (flags[flag] === undefined) continue
      const val = trimMeta(flags[flag])
      if (val) photo.exif[key] = val
      else delete photo.exif[key]
    }
    if (flags.publish) photo.published = true
    if (flags.unpublish) photo.published = false
    if (flags.archive) photo.archived = true
    if (flags.restore) delete photo.archived
    if (flags.downloadable && flags['no-download']) {
      die('Cannot combine --downloadable and --no-download.')
    }
    if (flags.downloadable) photo.downloadable = true
    if (flags['no-download']) delete photo.downloadable
    photo.updatedAt = new Date().toISOString()
    saveWorkingCatalog(catalog)
    console.log(`Updated photo ${photo.id}.`)
    return
  }

  if (command === 'album') {
    if (sub === 'create') {
      const title = rest[0]
      if (!title) die('Provide an album title.')
      const slug = flags.slug ? String(flags.slug) : slugify(title)
      if (!SLUG_RE.test(slug)) die(`Invalid slug: ${slug}`)
      if (catalog.albums.some((a) => a.slug === slug)) die(`Slug already exists: ${slug}`)
      const access = flags.access || 'public'
      if (!['public', 'link', 'password'].includes(access)) {
        die('Access must be public, link, or password.')
      }
      const album = {
        id: generateId(),
        title,
        slug,
        description: flags.description ? String(flags.description) : '',
        published: Boolean(flags.publish),
        access,
        photoIds: [],
        coverId: '',
      }
      if (access === 'link') {
        const token = generateLinkToken()
        album.linkToken = token
        album.linkHash = sha256Hex(token)
        album.accessVersion = generateId()
      } else if (access === 'password') {
        album.passwordHash = hashPassword(resolvePassword(flags))
        album.passwordSet = true
        album.accessVersion = generateId()
      }
      catalog.albums.push(album)
      saveWorkingCatalog(catalog)
      console.log(`Created album ${album.id} (${album.slug}, ${album.access}).`)
      return
    }

    if (sub === 'update') {
      const ref = rest[0]
      if (!ref) die('Provide an album ID or slug.')
      const album = findAlbum(catalog, ref)
      if (!album) die(`Album not found: ${ref}`)
      if (flags.title !== undefined) album.title = String(flags.title)
      if (flags.slug !== undefined) {
        if (!SLUG_RE.test(flags.slug)) die(`Invalid slug: ${flags.slug}`)
        if (catalog.albums.some((a) => a.id !== album.id && a.slug === flags.slug)) {
          die(`Slug already exists: ${flags.slug}`)
        }
        album.slug = flags.slug
      }
      if (flags.description !== undefined) album.description = String(flags.description)
      if (flags.add) {
        for (const r of String(flags.add).split(',').filter(Boolean)) {
          const p = findPhoto(catalog, r.trim())
          if (!p) die(`Photo not found: ${r}`)
          if (!album.photoIds.includes(p.id)) album.photoIds.push(p.id)
        }
      }
      if (flags.remove) {
        const removeSet = new Set(
          String(flags.remove)
            .split(',')
            .filter(Boolean)
            .map((r) => findPhoto(catalog, r.trim())?.id || r.trim())
        )
        album.photoIds = album.photoIds.filter((id) => !removeSet.has(id))
        if (removeSet.has(album.coverId)) album.coverId = ''
      }
      if (flags.order) {
        const explicit = String(flags.order)
          .split(',')
          .filter(Boolean)
          .map((r) => findPhoto(catalog, r.trim())?.id)
          .filter((id) => id && album.photoIds.includes(id))
        const remaining = album.photoIds.filter((id) => !explicit.includes(id))
        album.photoIds = [...new Set([...explicit, ...remaining])]
      }
      if (flags['sort-date']) {
        const dir = flags['sort-date'] === 'desc' ? -1 : 1
        const byId = new Map(catalog.photos.map((p) => [p.id, p]))
        const indexed = album.photoIds.map((id, idx) => ({ id, idx, date: byId.get(id)?.capturedDate || '' }))
        indexed.sort((a, b) => {
          if (!a.date && !b.date) return a.idx - b.idx
          if (!a.date) return 1
          if (!b.date) return -1
          const cmp = a.date.localeCompare(b.date)
          return cmp !== 0 ? cmp * dir : a.idx - b.idx
        })
        album.photoIds = indexed.map((x) => x.id)
      }
      if (flags.cover !== undefined) {
        const p = findPhoto(catalog, flags.cover)
        if (!p || !album.photoIds.includes(p.id)) {
          die('Cover photo must belong to the album.')
        }
        album.coverId = p.id
      }
      if (flags.access) {
        if (!['public', 'link', 'password'].includes(flags.access)) {
          die('Access must be public, link, or password.')
        }
        if (flags.access !== album.access) {
          album.access = flags.access
          album.accessVersion = generateId()
          if (flags.access === 'public') {
            delete album.linkToken
            delete album.linkHash
            delete album.passwordHash
            delete album.passwordSet
          } else if (flags.access === 'link') {
            delete album.passwordHash
            delete album.passwordSet
            if (!album.linkToken) {
              const token = generateLinkToken()
              album.linkToken = token
              album.linkHash = sha256Hex(token)
            }
          } else if (flags.access === 'password') {
            delete album.linkToken
            delete album.linkHash
            album.passwordHash = hashPassword(resolvePassword(flags))
            album.passwordSet = true
          }
        }
      }
      if (flags['regenerate-link']) {
        if (album.access !== 'link') die('Album is not in share-link mode.')
        const token = generateLinkToken()
        album.linkToken = token
        album.linkHash = sha256Hex(token)
        album.accessVersion = generateId()
      }
      if ((flags.password || flags['password-env']) && album.access === 'password') {
        album.passwordHash = hashPassword(resolvePassword(flags))
        album.passwordSet = true
        album.accessVersion = generateId()
      }
      if (flags.publish) {
        if (!album.published && album.access !== 'public') {
          album.accessVersion = generateId()
        }
        album.published = true
      }
      if (flags.unpublish) {
        album.published = false
        if (album.access !== 'public') album.accessVersion = generateId()
      }
      saveWorkingCatalog(catalog)
      console.log(`Updated album ${album.id} (${album.slug}).`)
      return
    }

    if (sub === 'delete') {
      const ref = rest[0]
      const album = findAlbum(catalog, ref)
      if (!album) die(`Album not found: ${ref}`)
      catalog.albums = catalog.albums.filter((a) => a.id !== album.id)
      saveWorkingCatalog(catalog)
      console.log(`Removed album "${album.title}" (photos were kept).`)
      return
    }

    die('Unknown album subcommand. Use create, update, or delete.')
  }

  if (command === 'order') {
    if (flags.clear) {
      delete catalog.photostreamOrder
      saveWorkingCatalog(catalog)
      console.log('Cleared manual photostream order.')
      return
    }
    if (!sub) die('Provide comma-separated photo IDs or --clear.')
    const ids = String(sub)
      .split(',')
      .filter(Boolean)
      .map((r) => {
        const p = findPhoto(catalog, r.trim())
        if (!p) die(`Photo not found: ${r}`)
        return p.id
      })
    catalog.photostreamOrder = [...new Set(ids)]
    saveWorkingCatalog(catalog)
    console.log(`Saved manual photostream order (${catalog.photostreamOrder.length} items).`)
    return
  }

  if (command === 'publish') {
    await publishCatalog(catalog, flags)
    return
  }

  die(`Unknown command: ${command}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
