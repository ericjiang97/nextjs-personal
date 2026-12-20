import { readFileSync } from 'node:fs'
import path from 'node:path'
import exifr from 'exifr'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import {
  ImageValidationError,
  MAX_IMAGE_BYTES,
  parseExifCalendarDate,
  processImageUpload,
} from '../../../lib/photos/ingest'

describe('photos ingest', () => {
  it('parses EXIF calendar dates and rejects invalid ones', () => {
    expect(parseExifCalendarDate('2024:11:05 18:42:10')).toBe('2024-11-05')
    expect(parseExifCalendarDate('2024-03-09T12:00:00Z')).toBe('2024-03-09')
    expect(parseExifCalendarDate(new Date('2025-07-04T00:00:00Z'))).toBe('')
    expect(parseExifCalendarDate('2024:00:00 00:00:00')).toBe('')
    expect(parseExifCalendarDate('2024:13:45')).toBe('')
    expect(parseExifCalendarDate('not-a-date')).toBe('')
    expect(parseExifCalendarDate(null)).toBe('')
  })

  it('processes JPEG with EXIF & GPS: rounds GPS in catalog and strips GPS/Artist/serial from output', async () => {
    const input = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 40, g: 90, b: 140 } },
    })
      .withExif({
        IFD0: {
          Make: 'FUJIFILM',
          Model: 'X-E5',
          Artist: 'Secret Author',
          DateTime: '2025:04:20 18:15:00',
        },
        IFD2: {
          DateTimeOriginal: '2025:04:12 09:30:00',
          DateTimeDigitized: '2025:04:12 09:30:05',
          OffsetTimeOriginal: '+09:00',
          OffsetTimeDigitized: '+09:00',
          OffsetTime: '+08:00',
          LensModel: 'XF23mmF2.8',
          ISOSpeedRatings: '200',
          BodySerialNumber: 'SN-999999',
        },
        IFD3: {
          GPSLatitudeRef: 'N',
          GPSLatitude: '35/1 40/1 56/1', // ~35.6822
          GPSLongitudeRef: 'E',
          GPSLongitude: '139/1 46/1 1/1', // ~139.7669
        },
      })
      .jpeg({ quality: 90 })
      .toBuffer()

    const result = await processImageUpload(input, {
      fileCreatedAt: '2026-01-01T00:00:00.000Z',
      fileUpdatedAt: '2026-01-02T00:00:00.000Z',
    })
    expect(result.width).toBe(800)
    expect(result.height).toBe(600)
    expect(result.capturedDate).toBe('2025-04-12')
    expect(result.fileCreatedAt).toBe('2025-04-12T09:30:05+09:00')
    expect(result.fileUpdatedAt).toBe('2025-04-20T18:15:00+08:00')
    expect(result.exif.make).toBe('FUJIFILM')
    expect(result.exif.camera).toBe('X-E5')
    expect(result.exif.lens).toBe('XF23mmF2.8')
    expect(result.coordinates).toEqual({ lat: 35.68, lng: 139.77 })
    expect(result.blurhash).toBeTruthy()

    // Output 2560.jpg must not upscale an 800px image
    const meta2560 = await sharp(result.variants['2560.jpg']).metadata()
    expect(meta2560.width).toBe(800)
    const meta640 = await sharp(result.variants['640.jpg']).metadata()
    expect(meta640.width).toBe(640)

    // Sensitive tags & GPS must be stripped from output JPEG
    const outExif = await exifr.parse(result.variants['2560.jpg'], {
      gps: true,
      tiff: true,
      exif: true,
    })
    expect(outExif?.latitude).toBeUndefined()
    expect(outExif?.longitude).toBeUndefined()
    expect(outExif?.Artist).toBeUndefined()
    expect(outExif?.BodySerialNumber).toBeUndefined()
    expect(outExif?.Model).toBe('X-E5')
  })

  it('flattens PNG alpha onto white, supports overrideDate, and falls back to caller file timestamps', async () => {
    const png = await sharp({
      create: { width: 100, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer()

    const result = await processImageUpload(png, {
      overrideDate: '2023-08-19',
      fileCreatedAt: '2023-08-19T10:00:00.000Z',
      fileUpdatedAt: '2023-09-01T14:30:00.000Z',
    })
    expect(result.capturedDate).toBe('2023-08-19')
    expect(result.fileCreatedAt).toBe('2023-08-19T10:00:00.000Z')
    expect(result.fileUpdatedAt).toBe('2023-09-01T14:30:00.000Z')
    const stats = await sharp(result.variants['640.jpg']).stats()
    expect(stats.channels[0].mean).toBeGreaterThan(240)
    expect(stats.channels[1].mean).toBeGreaterThan(240)
    expect(stats.channels[2].mean).toBeGreaterThan(240)
  })

  it('extracts fileCreatedAt and fileUpdatedAt from XMP metadata when EXIF IFD is absent', async () => {
    const sample = readFileSync(
      path.resolve(process.cwd(), 'public/downloads/wallpapers/kiyomizudera-1/kiyomizudera-1.jpg')
    )
    const result = await processImageUpload(sample)
    expect(result.capturedDate).toBe('2024-11-05')
    expect(result.fileCreatedAt).toBe('2024-11-05T16:18:05+09:00')
    expect(result.fileUpdatedAt).toBe('2024-12-07T13:56:31+08:00')
  })

  it('rejects unsupported formats and oversized buffers', async () => {
    await expect(processImageUpload(Buffer.from('not an image'))).rejects.toSatisfy(
      (err: unknown) => err instanceof ImageValidationError && err.status === 400
    )

    const fakeHuge = { byteLength: MAX_IMAGE_BYTES + 1 } as Buffer
    await expect(processImageUpload(fakeHuge)).rejects.toBeInstanceOf(ImageValidationError)
  })
})
