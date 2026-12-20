'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import {
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowTopRightOnSquareIcon,
  CameraIcon,
  ChevronDownIcon,
  HeartIcon as HeartOutlineIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  MapPinIcon,
  ViewfinderCircleIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'
import { HeartIcon as HeartSolidIcon } from '@heroicons/react/24/solid'
import {
  buildDownloadFilename,
  buildImageSrcSet,
  formatCameraName,
  formatCaptureDate,
  formatCoordinates,
  formatDuration,
  formatPhotoTimestamp,
  getDownloadUrl,
  getMapUrl,
  getMediumUrl,
} from '../../lib/photos/format'
import type { PublishedPhoto } from '../../lib/photos/types'
import PhotoContextMenu from './PhotoContextMenu'
import { useBlurhash } from './useBlurhash'

const PhotoMiniMap = dynamic(() => import('./PhotoMiniMap'), {
  ssr: false,
  loading: () => (
    <div
      className="mt-[10px] h-[132px] w-full animate-pulse rounded-[12px] border border-white/15 bg-white/[0.05]"
      aria-hidden="true"
    />
  ),
})

interface PhotoLightboxProps {
  photos: PublishedPhoto[]
  index: number
  onChangeIndex: (nextIndex: number) => void
  onClose: () => void
  likesEnabled?: boolean
  likeCount?: number
  liked?: boolean
  liking?: boolean
  onLike?: (photoId: string) => void
  onSelectTag?: (tag: string) => void
  /** Relative link path for copying a public photo URL (omitted in private albums). */
  photoSharePath?: (photo: PublishedPhoto) => string
}

const ZOOM_SCALE = 2.25

function LightboxMedia({
  photo,
  zoomed,
  onToggleZoom,
  onSwipe,
  onContextMenu,
}: {
  photo: PublishedPhoto
  zoomed: boolean
  onToggleZoom: () => void
  onSwipe: (dir: -1 | 1) => void
  onContextMenu: (x: number, y: number) => void
}) {
  const isVideo = photo.kind === 'video'
  const isDownloadable = Boolean(photo.downloadable)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [panning, setPanning] = useState(false)
  const [videoError, setVideoError] = useState(false)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
    moved: boolean
  } | null>(null)
  const swipeRef = useRef<{ x: number; y: number } | null>(null)

  const blurUrl = useBlurhash(photo.blurhash, !isVideo)

  const activePan = zoomed ? pan : { x: 0, y: 0 }

  if (isVideo) {
    return (
      <div className="relative flex h-full w-full items-center justify-center p-[16px] pt-[80px] pb-[84px]">
        <video
          key={photo.id}
          src={photo.src}
          poster={photo.thumbnail}
          controls
          controlsList={isDownloadable ? undefined : 'nodownload'}
          playsInline
          preload="metadata"
          onContextMenu={(e) => {
            e.preventDefault()
            if (isDownloadable) onContextMenu(e.clientX, e.clientY)
          }}
          onError={() => setVideoError(true)}
          className={`max-h-full max-w-full rounded-[3px] bg-neutral-950 object-contain outline-none focus-visible:outline-2 focus-visible:outline-white/70${
            isDownloadable ? '' : ' photowall-protected-media'
          }`}
        />
        {videoError && (
          <p
            role="alert"
            className="absolute right-[24px] bottom-[96px] left-[24px] mx-auto max-w-[460px] rounded-[12px] border border-white/25 bg-neutral-900/95 px-[16px] py-[12px] text-center text-[14px] text-neutral-100"
          >
            This video could not be played. Try reopening it or checking your
            connection.
          </p>
        )}
      </div>
    )
  }

  return (
    <div
      className="relative flex h-full w-full items-center justify-center overflow-hidden select-none"
      onTouchStart={(e) => {
        if (zoomed || e.touches.length !== 1) return
        swipeRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        }
      }}
      onTouchEnd={(e) => {
        if (zoomed || !swipeRef.current || e.changedTouches.length !== 1) {
          swipeRef.current = null
          return
        }
        const dx = e.changedTouches[0].clientX - swipeRef.current.x
        const dy = e.changedTouches[0].clientY - swipeRef.current.y
        swipeRef.current = null
        if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          onSwipe(dx < 0 ? 1 : -1)
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && zoomed) {
          setPan({ x: 0, y: 0 })
          onToggleZoom()
        }
      }}
    >
      {/* Uses pre-generated derivatives & supports cookie-gated private media routes. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={photo.id}
        src={getMediumUrl(photo)}
        srcSet={buildImageSrcSet(photo)}
        sizes={zoomed ? `${Math.round(ZOOM_SCALE * 100)}vw` : '100vw'}
        width={photo.width}
        height={photo.height}
        alt={photo.alt || photo.caption || ''}
        draggable={false}
        style={{
          backgroundImage: blurUrl
            ? `url("${blurUrl}")`
            : `url("${photo.thumbnail}")`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          transform: zoomed
            ? `translate3d(${activePan.x}px, ${activePan.y}px, 0) scale(${ZOOM_SCALE})`
            : 'translate3d(0, 0, 0) scale(1)',
          transition: panning ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
          cursor: zoomed ? (panning ? 'grabbing' : 'grab') : 'zoom-in',
          touchAction: zoomed ? 'none' : 'pan-y',
        }}
        className={`max-h-full max-w-full rounded-[2px] object-contain${
          isDownloadable ? '' : ' photowall-protected-media'
        }`}
        onContextMenu={(e) => {
          e.preventDefault()
          if (isDownloadable) onContextMenu(e.clientX, e.clientY)
        }}
        onPointerDown={(e) => {
          if (!zoomed || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          dragRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            originX: pan.x,
            originY: pan.y,
            moved: false,
          }
          setPanning(true)
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current
          if (!drag || drag.pointerId !== e.pointerId) return
          const dx = e.clientX - drag.startX
          const dy = e.clientY - drag.startY
          if (Math.hypot(dx, dy) > 4) drag.moved = true
          setPan({ x: drag.originX + dx, y: drag.originY + dy })
        }}
        onPointerUp={(e) => {
          const drag = dragRef.current
          if (!drag || drag.pointerId !== e.pointerId) return
          dragRef.current = null
          setPanning(false)
          if (!drag.moved) {
            setPan({ x: 0, y: 0 })
            onToggleZoom()
          }
        }}
        onPointerCancel={() => {
          dragRef.current = null
          setPanning(false)
        }}
        onClick={() => {
          if (!zoomed) {
            setPan({ x: 0, y: 0 })
            onToggleZoom()
          }
        }}
      />
    </div>
  )
}

export default function PhotoLightbox({
  photos,
  index,
  onChangeIndex,
  onClose,
  likesEnabled = false,
  likeCount = 0,
  liked = false,
  liking = false,
  onLike,
  onSelectTag,
  photoSharePath,
}: PhotoLightboxProps) {
  const photo = photos[index]
  const [infoOpen, setInfoOpen] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const [contextMenu, setContextMenu] = useState<{
    photoId: string
    x: number
    y: number
  } | null>(null)
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)
  const closeContextMenu = useCallback(() => setContextMenu(null), [])

  const total = photos.length
  const hasPrev = index > 0
  const hasNext = index < total - 1
  const isVideo = photo?.kind === 'video'
  const isDownloadable = Boolean(photo?.downloadable)

  const goPrev = useCallback(() => {
    if (index > 0) {
      setZoomed(false)
      setContextMenu(null)
      onChangeIndex(index - 1)
    }
  }, [index, onChangeIndex])

  const goNext = useCallback(() => {
    if (index < photos.length - 1) {
      setZoomed(false)
      setContextMenu(null)
      onChangeIndex(index + 1)
    }
  }, [index, photos.length, onChangeIndex])

  // Lock page scroll & move focus into dialog on open.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeBtnRef.current?.focus({ preventScroll: true })
    return () => {
      document.body.style.overflow = prevOverflow
    }
  }, [])

  // Keyboard navigation.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        goPrev()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        goNext()
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault()
        setContextMenu(null)
        setInfoOpen((open) => !open)
      } else if ((e.key === '+' || e.key === '=' || e.key === 'z') && !isVideo) {
        e.preventDefault()
        setContextMenu(null)
        setZoomed((z) => !z)
      } else if (e.key === '0' && !isVideo) {
        e.preventDefault()
        setContextMenu(null)
        setZoomed(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [goNext, goPrev, isVideo, onClose])

  // Preload adjacent medium-size images for snappy stepping.
  useEffect(() => {
    const neighbors = [photos[index - 1], photos[index + 1]]
    const preloads: HTMLImageElement[] = []
    for (const neighbor of neighbors) {
      if (!neighbor || neighbor.kind === 'video') continue
      const img = new Image()
      img.src = getMediumUrl(neighbor)
      preloads.push(img)
    }
    return () => {
      preloads.length = 0
    }
  }, [index, photos])

  if (!photo) return null

  const formattedDate = formatCaptureDate(photo.capturedDate)
  const coordsLabel = formatCoordinates(photo.coordinates)
  const createdLabel = formatPhotoTimestamp(photo.fileCreatedAt)
  const updatedLabel = formatPhotoTimestamp(photo.fileUpdatedAt)
  const uploadedLabel = formatPhotoTimestamp(photo.uploadedAt)
  const hasDateInfo = Boolean(
    formattedDate || createdLabel || updatedLabel || uploadedLabel
  )
  const cameraName = formatCameraName(photo.exif)
  const lensName = photo.exif.lens || ''

  const detailFields: Array<{ label: string; value: string }> = []
  if (photo.exif.focalLength) {
    detailFields.push({ label: 'Focal length', value: photo.exif.focalLength })
  }
  if (photo.exif.aperture) {
    detailFields.push({ label: 'Aperture', value: photo.exif.aperture })
  }
  if (photo.exif.shutter) {
    detailFields.push({ label: 'Shutter', value: photo.exif.shutter })
  }
  if (photo.exif.iso) {
    detailFields.push({ label: 'ISO', value: photo.exif.iso })
  }
  if (isVideo && photo.duration) {
    detailFields.push({ label: 'Duration', value: formatDuration(photo.duration) })
  }

  const hasPrimaryMeta = Boolean(cameraName || lensName || photo.location)
  const hasCoords = Boolean(photo.coordinates && coordsLabel)
  const hasDetails =
    hasPrimaryMeta ||
    detailFields.length > 0 ||
    hasCoords ||
    hasDateInfo ||
    photo.tags.length > 0

  const pillLabel =
    formattedDate || (isVideo ? 'Video info' : 'Photo info')

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isVideo ? 'Video viewer' : 'Photograph viewer'}
      className="photowall-lightbox-backdrop fixed inset-0 z-[100] h-[100dvh] w-full overflow-hidden bg-black font-sans text-neutral-100 antialiased"
    >
      {/* Top toolbar */}
      <div className="pointer-events-none absolute top-[max(16px,env(safe-area-inset-top))] right-[16px] left-[16px] z-20 flex items-center justify-between gap-[8px] sm:top-[20px] sm:right-[24px] sm:left-[24px]">
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          aria-label="Close viewer"
          title="Close (Esc)"
          className="photowall-glass-pill pointer-events-auto inline-flex h-[42px] w-[42px] items-center justify-center rounded-full transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white"
        >
          <XMarkIcon className="h-[20px] w-[20px]" aria-hidden="true" />
        </button>

        <div className="pointer-events-auto flex items-center gap-[8px]">
          {likesEnabled && onLike && (
            <button
              type="button"
              onClick={() => onLike(photo.id)}
              disabled={liked || liking}
              aria-pressed={liked}
              aria-label={
                liked
                  ? `Liked (${likeCount})`
                  : `Like photograph${likeCount > 0 ? ` (${likeCount})` : ''}`
              }
              title={liked ? 'Liked' : 'Like'}
              className={`photowall-glass-pill inline-flex h-[42px] items-center gap-[6px] rounded-full px-[14px] text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-white ${
                liked
                  ? 'border-rose-400/70 bg-rose-500/25 text-rose-100'
                  : 'hover:bg-white/20'
              }`}
            >
              {liked ? (
                <HeartSolidIcon
                  className="h-[17px] w-[17px] text-rose-400"
                  aria-hidden="true"
                />
              ) : (
                <HeartOutlineIcon
                  className="h-[17px] w-[17px]"
                  aria-hidden="true"
                />
              )}
              {likeCount > 0 && (
                <span className="tabular-nums">{likeCount}</span>
              )}
            </button>
          )}

          {total > 1 && (
            <span
              aria-live="polite"
              className="hidden px-[6px] font-sans text-xs font-medium tracking-wide text-neutral-300 tabular-nums drop-shadow md:inline"
            >
              {index + 1} / {total}
            </span>
          )}

          {isDownloadable && (
            <a
              href={getDownloadUrl(photo)}
              download={buildDownloadFilename(photo)}
              aria-label={isVideo ? 'Download video' : 'Download photograph'}
              title={isVideo ? 'Download video' : 'Download'}
              className="photowall-glass-pill inline-flex h-[42px] w-[42px] items-center justify-center rounded-full transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white"
            >
              <ArrowDownTrayIcon
                className="h-[19px] w-[19px]"
                aria-hidden="true"
              />
            </a>
          )}

          {!isVideo && (
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              aria-pressed={zoomed}
              aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
              title={zoomed ? 'Zoom out' : 'Zoom in'}
              className={`photowall-glass-pill inline-flex h-[42px] w-[42px] items-center justify-center rounded-full transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white ${
                zoomed ? 'border-white/75 bg-white/25' : ''
              }`}
            >
              {zoomed ? (
                <MagnifyingGlassMinusIcon
                  className="h-[19px] w-[19px]"
                  aria-hidden="true"
                />
              ) : (
                <MagnifyingGlassPlusIcon
                  className="h-[19px] w-[19px]"
                  aria-hidden="true"
                />
              )}
            </button>
          )}

          {total > 1 && (
            <>
              <button
                type="button"
                onClick={goPrev}
                disabled={!hasPrev}
                aria-label="Previous item"
                title="Previous (←)"
                className="photowall-glass-pill inline-flex h-[42px] w-[42px] items-center justify-center rounded-full transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-35 disabled:hover:bg-[rgba(18,18,20,0.56)]"
              >
                <ArrowLeftIcon className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={goNext}
                disabled={!hasNext}
                aria-label="Next item"
                title="Next (→)"
                className="photowall-glass-pill inline-flex h-[42px] w-[42px] items-center justify-center rounded-full transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-35 disabled:hover:bg-[rgba(18,18,20,0.56)]"
              >
                <ArrowRightIcon className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Collapsible center metadata / EXIF pill */}
      {(formattedDate || hasDetails) && (
        <div className="photowall-info-card absolute top-[calc(max(16px,env(safe-area-inset-top))+52px)] left-1/2 z-30 w-[296px] max-w-[calc(100vw-32px)] -translate-x-1/2 overflow-hidden font-sans text-xs leading-relaxed lg:top-[20px]">
          {hasDetails ? (
            <button
              type="button"
              onClick={() => setInfoOpen((open) => !open)}
              aria-expanded={infoOpen}
              aria-controls="photowall-exif-panel"
              className="flex h-[42px] w-full items-center justify-center gap-[8px] px-[16px] text-[13px] font-semibold tracking-tight text-neutral-100 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
            >
              <span className="truncate">{pillLabel}</span>
              <ChevronDownIcon
                className={`h-[14px] w-[14px] shrink-0 opacity-80 transition-transform duration-200 ${
                  infoOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          ) : (
            <div className="flex h-[42px] w-full items-center justify-center px-[16px] text-[13px] font-semibold tracking-tight text-neutral-100">
              <span className="truncate">{pillLabel}</span>
            </div>
          )}

          {hasDetails && infoOpen && (
            <aside
              id="photowall-exif-panel"
              aria-label="Camera and photograph details"
              className="max-h-[calc(100dvh-160px)] overflow-y-auto overscroll-contain border-t border-white/15 px-[18px] py-[14px]"
            >
              {(cameraName || lensName || photo.location) && (
                <dl className="space-y-[8px]">
                  {cameraName && (
                    <div className="flex items-start gap-[10px]">
                      <dt className="shrink-0 pt-[2px] text-neutral-300" aria-label="Camera">
                        <CameraIcon className="h-[15px] w-[15px]" aria-hidden="true" />
                      </dt>
                      <dd className="min-w-0 break-words text-[13px] font-medium text-neutral-100">
                        {cameraName}
                      </dd>
                    </div>
                  )}
                  {lensName && (
                    <div className="flex items-start gap-[10px]">
                      <dt className="shrink-0 pt-[2px] text-neutral-300" aria-label="Lens">
                        <ViewfinderCircleIcon
                          className="h-[15px] w-[15px]"
                          aria-hidden="true"
                        />
                      </dt>
                      <dd className="min-w-0 break-words text-[13px] font-medium text-neutral-100">
                        {lensName}
                      </dd>
                    </div>
                  )}
                  {photo.location && (
                    <div className="flex items-start gap-[10px]">
                      <dt className="shrink-0 pt-[2px] text-neutral-300" aria-label="Location">
                        <MapPinIcon className="h-[15px] w-[15px]" aria-hidden="true" />
                      </dt>
                      <dd className="min-w-0 break-words text-[13px] font-medium text-neutral-100">
                        {photo.location}
                      </dd>
                    </div>
                  )}
                </dl>
              )}

              {detailFields.length > 0 && (
                <dl
                  className={`grid grid-cols-2 gap-x-[16px] gap-y-[10px] ${
                    cameraName || lensName || photo.location
                      ? 'mt-[12px] border-t border-white/15 pt-[12px]'
                      : ''
                  }`}
                >
                  {detailFields.map((field) => (
                    <div key={field.label} className="min-w-0">
                      <dt className="text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
                        {field.label}
                      </dt>
                      <dd className="mt-0.5 truncate text-[13px] font-semibold text-neutral-100 tabular-nums">
                        {field.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}

              {hasCoords && photo.coordinates && (
                <div
                  className={
                    hasPrimaryMeta || detailFields.length > 0
                      ? 'mt-[12px] border-t border-white/15 pt-[12px]'
                      : ''
                  }
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="shrink-0 text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
                      Coordinates
                    </span>
                    <a
                      href={getMapUrl(photo.coordinates)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Approximate location (~1 km) — open on OpenStreetMap"
                      className="inline-flex items-center gap-1 text-right text-[12px] font-medium whitespace-nowrap text-neutral-100 tabular-nums transition-colors hover:text-sky-300 focus-visible:outline-2 focus-visible:outline-white"
                    >
                      <span>~{coordsLabel}</span>
                      <ArrowTopRightOnSquareIcon
                        className="h-3 w-3 shrink-0 opacity-75"
                        aria-hidden="true"
                      />
                    </a>
                  </div>
                  <PhotoMiniMap
                    lat={photo.coordinates.lat}
                    lng={photo.coordinates.lng}
                    label={photo.location}
                  />
                </div>
              )}

              {hasDateInfo && (
                <dl
                  className={`space-y-[8px] ${
                    hasPrimaryMeta || detailFields.length > 0 || hasCoords
                      ? 'mt-[12px] border-t border-white/15 pt-[12px]'
                      : ''
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="shrink-0 text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
                      Taken
                    </dt>
                    <dd className="text-right text-[12px] font-medium tabular-nums">
                      {formattedDate ? (
                        <time
                          dateTime={photo.capturedDate}
                          className="text-neutral-100"
                        >
                          {formattedDate}
                        </time>
                      ) : (
                        <span className="text-neutral-400">Unknown</span>
                      )}
                    </dd>
                  </div>
                  {createdLabel && photo.fileCreatedAt && (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="shrink-0 text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
                        Created
                      </dt>
                      <dd className="text-right text-[12px] font-medium whitespace-nowrap text-neutral-200 tabular-nums">
                        <time
                          dateTime={photo.fileCreatedAt}
                          title={photo.fileCreatedAt}
                          suppressHydrationWarning
                        >
                          {createdLabel}
                        </time>
                      </dd>
                    </div>
                  )}
                  {updatedLabel && photo.fileUpdatedAt && (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="shrink-0 text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
                        Updated
                      </dt>
                      <dd className="text-right text-[12px] font-medium whitespace-nowrap text-neutral-200 tabular-nums">
                        <time
                          dateTime={photo.fileUpdatedAt}
                          title={photo.fileUpdatedAt}
                          suppressHydrationWarning
                        >
                          {updatedLabel}
                        </time>
                      </dd>
                    </div>
                  )}
                  {uploadedLabel && (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="shrink-0 text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
                        Uploaded
                      </dt>
                      <dd className="text-right text-[12px] font-medium whitespace-nowrap text-neutral-200 tabular-nums">
                        <time
                          dateTime={photo.uploadedAt}
                          title={photo.uploadedAt}
                          suppressHydrationWarning
                        >
                          {uploadedLabel}
                        </time>
                      </dd>
                    </div>
                  )}
                </dl>
              )}

              {photo.tags.length > 0 && (
                <div
                  className="mt-[14px] flex flex-wrap gap-[6px] border-t border-white/15 pt-[12px]"
                  aria-label="Tags"
                >
                  {photo.tags.map((tag) =>
                    onSelectTag ? (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setInfoOpen(false)
                          onSelectTag(tag)
                        }}
                        className="rounded-full border border-white/20 bg-white/[0.06] px-[10px] py-[2px] font-sans text-[11px] font-medium text-neutral-100 transition-colors hover:border-sky-400/50 hover:bg-sky-400/15"
                      >
                        #{tag}
                      </button>
                    ) : (
                      <span
                        key={tag}
                        className="rounded-full border border-white/20 bg-white/[0.06] px-[10px] py-[2px] font-sans text-[11px] font-medium text-neutral-200"
                      >
                        #{tag}
                      </span>
                    )
                  )}
                </div>
              )}
            </aside>
          )}
        </div>
      )}

      {/* Main media stage */}
      <LightboxMedia
        key={photo.id}
        photo={photo}
        zoomed={zoomed && !isVideo}
        onToggleZoom={() => {
          setContextMenu(null)
          if (!isVideo) setZoomed((z) => !z)
        }}
        onSwipe={(dir) => {
          setContextMenu(null)
          if (dir > 0) goNext()
          else goPrev()
        }}
        onContextMenu={(x, y) => {
          if (isDownloadable) setContextMenu({ photoId: photo.id, x, y })
        }}
      />

      {contextMenu && contextMenu.photoId === photo.id && isDownloadable && (
        <PhotoContextMenu
          key={`${photo.id}:${contextMenu.x}:${contextMenu.y}`}
          photo={photo}
          x={contextMenu.x}
          y={contextMenu.y}
          surface="lightbox"
          sharePath={photoSharePath ? photoSharePath(photo) : undefined}
          zoomed={zoomed && !isVideo}
          onToggleZoom={!isVideo ? () => setZoomed((z) => !z) : undefined}
          infoOpen={infoOpen}
          onToggleInfo={hasDetails ? () => setInfoOpen((open) => !open) : undefined}
          onClose={closeContextMenu}
        />
      )}

      {/* Bottom caption */}
      {photo.caption && (
        <div
          className={`pointer-events-none absolute right-0 left-0 z-10 px-[20px] sm:px-[28px] ${
            isVideo
              ? 'bottom-[68px]'
              : 'bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent pt-[36px] pb-[max(20px,env(safe-area-inset-bottom))]'
          }`}
        >
          <p className="pointer-events-auto mx-auto max-h-[72px] max-w-[780px] overflow-y-auto text-center text-[15px] leading-relaxed font-medium tracking-tight text-neutral-100 drop-shadow">
            {photo.caption}
          </p>
        </div>
      )}
    </div>
  )
}
