'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import {
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowTopRightOnSquareIcon,
  CameraIcon,
  HeartIcon as HeartOutlineIcon,
  InformationCircleIcon as InformationCircleOutlineIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  MapPinIcon,
  ViewfinderCircleIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'
import {
  HeartIcon as HeartSolidIcon,
  InformationCircleIcon as InformationCircleSolidIcon,
} from '@heroicons/react/24/solid'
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
      className="mt-[10px] h-[156px] w-full animate-pulse rounded-[12px] border border-white/12 bg-white/[0.05]"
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

const MIN_ZOOM = 1
const MAX_ZOOM = 4
const DEFAULT_ZOOM_SCALE = 2.25
const ZOOM_STEP = 0.25
const ZOOM_SLIDER_STEP = 0.05

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100))
}

function LightboxMedia({
  photo,
  zoomScale,
  scrubbingZoom,
  normPan,
  onPanChange,
  onToggleZoom,
  onSwipe,
  onContextMenu,
}: {
  photo: PublishedPhoto
  zoomScale: number
  scrubbingZoom: boolean
  normPan: { x: number; y: number }
  onPanChange: (next: { x: number; y: number }) => void
  onToggleZoom: () => void
  onSwipe: (dir: -1 | 1) => void
  onContextMenu: (x: number, y: number) => void
}) {
  const isVideo = photo.kind === 'video'
  const isDownloadable = Boolean(photo.downloadable)
  const zoomed = !isVideo && zoomScale > MIN_ZOOM
  const [panning, setPanning] = useState(false)
  const [videoError, setVideoError] = useState(false)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originNormX: number
    originNormY: number
    moved: boolean
  } | null>(null)
  const swipeRef = useRef<{ x: number; y: number } | null>(null)

  const blurUrl = useBlurhash(photo.blurhash, !isVideo)

  const scaleDelta = Math.max(0, zoomScale - MIN_ZOOM)
  const activePan = zoomed
    ? { x: normPan.x * scaleDelta, y: normPan.y * scaleDelta }
    : { x: 0, y: 0 }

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
        sizes={zoomed ? `${Math.round(zoomScale * 100)}vw` : '100vw'}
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
            ? `translate3d(${activePan.x}px, ${activePan.y}px, 0) scale(${zoomScale})`
            : 'translate3d(0, 0, 0) scale(1)',
          transition:
            panning || scrubbingZoom
              ? 'none'
              : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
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
            originNormX: normPan.x,
            originNormY: normPan.y,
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
          const divisor = Math.max(0.05, zoomScale - MIN_ZOOM)
          onPanChange({
            x: drag.originNormX + dx / divisor,
            y: drag.originNormY + dy / divisor,
          })
        }}
        onPointerUp={(e) => {
          const drag = dragRef.current
          if (!drag || drag.pointerId !== e.pointerId) return
          dragRef.current = null
          setPanning(false)
          if (!drag.moved) {
            onToggleZoom()
          }
        }}
        onPointerCancel={() => {
          dragRef.current = null
          setPanning(false)
        }}
        onClick={() => {
          if (!zoomed) {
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
  const [zoomScale, setZoomScale] = useState(MIN_ZOOM)
  const [scrubbingZoom, setScrubbingZoom] = useState(false)
  const [normPan, setNormPan] = useState({ x: 0, y: 0 })
  const [contextMenu, setContextMenu] = useState<{
    photoId: string
    x: number
    y: number
  } | null>(null)
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)
  const infoBtnRef = useRef<HTMLButtonElement | null>(null)
  const closeContextMenu = useCallback(() => setContextMenu(null), [])

  const total = photos.length
  const hasPrev = index > 0
  const hasNext = index < total - 1
  const isVideo = photo?.kind === 'video'
  const isDownloadable = Boolean(photo?.downloadable)
  const zoomed = !isVideo && zoomScale > MIN_ZOOM
  const zoomPercent = Math.round(zoomScale * 100)
  const zoomProgress = ((zoomScale - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)) * 100

  const formattedDate = formatCaptureDate(photo?.capturedDate)
  const coordsLabel = formatCoordinates(photo?.coordinates)
  const createdLabel = formatPhotoTimestamp(photo?.fileCreatedAt)
  const updatedLabel = formatPhotoTimestamp(photo?.fileUpdatedAt)
  const uploadedLabel = formatPhotoTimestamp(photo?.uploadedAt)
  const hasDateInfo = Boolean(
    formattedDate || createdLabel || updatedLabel || uploadedLabel
  )
  const cameraName = photo ? formatCameraName(photo.exif) : ''
  const lensName = photo?.exif.lens || ''

  const detailFields: Array<{ label: string; value: string }> = []
  if (photo?.exif.focalLength) {
    detailFields.push({ label: 'Focal length', value: photo.exif.focalLength })
  }
  if (photo?.exif.aperture) {
    detailFields.push({ label: 'Aperture', value: photo.exif.aperture })
  }
  if (photo?.exif.shutter) {
    detailFields.push({ label: 'Shutter', value: photo.exif.shutter })
  }
  if (photo?.exif.iso) {
    detailFields.push({ label: 'ISO', value: photo.exif.iso })
  }
  if (isVideo && photo?.duration) {
    detailFields.push({ label: 'Duration', value: formatDuration(photo.duration) })
  }

  const hasPrimaryMeta = Boolean(cameraName || lensName || photo?.location)
  const hasCoords = Boolean(photo?.coordinates && coordsLabel)
  const hasDetails = Boolean(
    photo &&
      (hasPrimaryMeta ||
        detailFields.length > 0 ||
        hasCoords ||
        hasDateInfo ||
        photo.tags.length > 0)
  )

  const updateZoom = useCallback((next: number) => {
    const clamped = clampZoom(next)
    setZoomScale(clamped)
    if (clamped <= MIN_ZOOM) {
      setNormPan({ x: 0, y: 0 })
    }
  }, [])

  const toggleZoom = useCallback(() => {
    setContextMenu(null)
    setNormPan({ x: 0, y: 0 })
    setZoomScale((z) => (z > MIN_ZOOM ? MIN_ZOOM : DEFAULT_ZOOM_SCALE))
  }, [])

  const goPrev = useCallback(() => {
    if (index > 0) {
      setZoomScale(MIN_ZOOM)
      setNormPan({ x: 0, y: 0 })
      setScrubbingZoom(false)
      setContextMenu(null)
      onChangeIndex(index - 1)
    }
  }, [index, onChangeIndex])

  const goNext = useCallback(() => {
    if (index < photos.length - 1) {
      setZoomScale(MIN_ZOOM)
      setNormPan({ x: 0, y: 0 })
      setScrubbingZoom(false)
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
        return
      }
      if (e.target instanceof HTMLElement && e.target.tagName === 'INPUT') {
        return
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        goPrev()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        goNext()
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault()
        setContextMenu(null)
        if (hasDetails) setInfoOpen((open) => !open)
      } else if ((e.key === '+' || e.key === '=') && !isVideo) {
        e.preventDefault()
        setContextMenu(null)
        setZoomScale((z) => clampZoom(z + ZOOM_STEP))
      } else if ((e.key === '-' || e.key === '_') && !isVideo) {
        e.preventDefault()
        setContextMenu(null)
        setZoomScale((z) => {
          const next = clampZoom(z - ZOOM_STEP)
          if (next <= MIN_ZOOM) setNormPan({ x: 0, y: 0 })
          return next
        })
      } else if ((e.key === 'z' || e.key === 'Z') && !isVideo) {
        e.preventDefault()
        toggleZoom()
      } else if (e.key === '0' && !isVideo) {
        e.preventDefault()
        setContextMenu(null)
        updateZoom(MIN_ZOOM)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [goNext, goPrev, hasDetails, isVideo, onClose, toggleZoom, updateZoom])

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

  const closeInfoPanel = () => {
    setInfoOpen(false)
    infoBtnRef.current?.focus({ preventScroll: true })
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isVideo ? 'Video viewer' : 'Photograph viewer'}
      className="photowall-lightbox-backdrop fixed inset-0 z-[100] flex h-[100dvh] w-full overflow-hidden bg-black font-sans text-neutral-100 antialiased"
    >
      {/* Main media viewport (shrinks alongside docked sidebar on lg+ screens) */}
      <div className="relative h-full min-w-0 flex-1 overflow-hidden">
        {/* Top toolbar */}
        <div className="pointer-events-none absolute top-[max(16px,env(safe-area-inset-top))] right-[12px] left-[12px] z-20 flex items-center justify-between gap-[6px] select-none sm:top-[20px] sm:right-[24px] sm:left-[24px] sm:gap-[8px]">
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close viewer"
            title="Close (Esc)"
            className="photowall-glass-pill pointer-events-auto inline-flex h-[38px] w-[38px] items-center justify-center rounded-full transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white sm:h-[42px] sm:w-[42px]"
          >
            <XMarkIcon className="h-[19px] w-[19px] sm:h-[20px] sm:w-[20px]" aria-hidden="true" />
          </button>

          <div className="pointer-events-auto flex items-center gap-[6px] sm:gap-[8px]">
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
                className={`photowall-glass-pill inline-flex h-[38px] items-center gap-[6px] rounded-full px-[12px] text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-white sm:h-[42px] sm:px-[14px] ${
                  liked
                    ? 'border-rose-400/70 bg-rose-500/25 text-rose-100'
                    : 'hover:bg-white/20'
                }`}
              >
                {liked ? (
                  <HeartSolidIcon
                    className="h-[16px] w-[16px] text-rose-400 sm:h-[17px] sm:w-[17px]"
                    aria-hidden="true"
                  />
                ) : (
                  <HeartOutlineIcon
                    className="h-[16px] w-[16px] sm:h-[17px] sm:w-[17px]"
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
                className="photowall-glass-pill inline-flex h-[38px] w-[38px] items-center justify-center rounded-full transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white sm:h-[42px] sm:w-[42px]"
              >
                <ArrowDownTrayIcon
                  className="h-[18px] w-[18px] sm:h-[19px] sm:w-[19px]"
                  aria-hidden="true"
                />
              </a>
            )}

            {hasDetails && (
              <button
                ref={infoBtnRef}
                type="button"
                onClick={() => setInfoOpen((open) => !open)}
                aria-expanded={infoOpen}
                aria-controls="photowall-exif-panel"
                aria-label={
                  infoOpen
                    ? isVideo
                      ? 'Hide video info'
                      : 'Hide photo info'
                    : isVideo
                      ? 'Video info'
                      : 'Photo info'
                }
                title={
                  infoOpen
                    ? 'Hide info (I)'
                    : isVideo
                      ? 'Video info (I)'
                      : 'Photo info (I)'
                }
                className={`photowall-glass-pill inline-flex h-[38px] w-[38px] items-center justify-center rounded-full transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white sm:h-[42px] sm:w-[42px] ${
                  infoOpen ? 'border-white/75 bg-white/25 text-white' : ''
                }`}
              >
                {infoOpen ? (
                  <InformationCircleSolidIcon
                    className="h-[19px] w-[19px] sm:h-[20px] sm:w-[20px]"
                    aria-hidden="true"
                  />
                ) : (
                  <InformationCircleOutlineIcon
                    className="h-[19px] w-[19px] sm:h-[20px] sm:w-[20px]"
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
                  className="photowall-glass-pill inline-flex h-[38px] w-[38px] items-center justify-center rounded-full transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-35 disabled:hover:bg-[rgba(18,18,20,0.56)] sm:h-[42px] sm:w-[42px]"
                >
                  <ArrowLeftIcon className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  disabled={!hasNext}
                  aria-label="Next item"
                  title="Next (→)"
                  className="photowall-glass-pill inline-flex h-[38px] w-[38px] items-center justify-center rounded-full transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-35 disabled:hover:bg-[rgba(18,18,20,0.56)] sm:h-[42px] sm:w-[42px]"
                >
                  <ArrowRightIcon className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Main media stage */}
        <LightboxMedia
          key={photo.id}
          photo={photo}
          zoomScale={isVideo ? MIN_ZOOM : zoomScale}
          scrubbingZoom={scrubbingZoom}
          normPan={normPan}
          onPanChange={setNormPan}
          onToggleZoom={() => {
            if (!isVideo) toggleZoom()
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

        {/* Bottom caption and image zoom slider */}
        {isVideo ? (
          photo.caption && (
            <div
              className={`pointer-events-none absolute right-0 bottom-[68px] left-0 z-10 px-[20px] transition-opacity duration-150 sm:px-[28px] ${
                infoOpen ? 'max-lg:opacity-0' : ''
              }`}
            >
              <p className="pointer-events-auto mx-auto max-h-[72px] max-w-[780px] overflow-y-auto text-center text-[15px] leading-relaxed font-medium tracking-tight text-neutral-100 drop-shadow">
                {photo.caption}
              </p>
            </div>
          )
        ) : (
          <div
            className={`pointer-events-none absolute right-0 bottom-0 left-0 z-20 flex flex-col items-center gap-[10px] px-[16px] pb-[max(16px,env(safe-area-inset-bottom))] transition-opacity duration-150 sm:px-[28px] sm:pb-[20px] ${
              photo.caption
                ? 'bg-gradient-to-t from-black/80 via-black/35 to-transparent pt-[36px]'
                : ''
            } ${infoOpen ? 'max-lg:opacity-0' : ''}`}
          >
            {photo.caption && (
              <p className="pointer-events-auto mx-auto max-h-[72px] max-w-[780px] overflow-y-auto text-center text-[15px] leading-relaxed font-medium tracking-tight text-neutral-100 drop-shadow">
                {photo.caption}
              </p>
            )}
            <div
              role="group"
              aria-label="Zoom controls"
              className="photowall-glass-pill pointer-events-auto inline-flex h-[36px] items-center gap-[4px] rounded-full px-[8px] select-none sm:h-[38px] sm:gap-[6px] sm:px-[10px]"
            >
              <button
                type="button"
                onClick={() => updateZoom(zoomScale - ZOOM_STEP)}
                disabled={zoomScale <= MIN_ZOOM}
                aria-label="Zoom out"
                title="Zoom out (-)"
                className="inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full text-neutral-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
              >
                <MagnifyingGlassMinusIcon
                  className="h-[15px] w-[15px]"
                  aria-hidden="true"
                />
              </button>
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={ZOOM_SLIDER_STEP}
                value={zoomScale}
                aria-label="Zoom level"
                aria-valuetext={`${zoomPercent}%`}
                style={
                  {
                    '--zoom-progress': `${zoomProgress}%`,
                  } as React.CSSProperties
                }
                onPointerDown={() => setScrubbingZoom(true)}
                onPointerUp={() => setScrubbingZoom(false)}
                onPointerCancel={() => setScrubbingZoom(false)}
                onBlur={() => setScrubbingZoom(false)}
                onChange={(e) => updateZoom(Number(e.target.value))}
                className="photowall-zoom-slider h-[20px] w-[108px] sm:w-[132px]"
              />
              <button
                type="button"
                onClick={() => updateZoom(zoomScale + ZOOM_STEP)}
                disabled={zoomScale >= MAX_ZOOM}
                aria-label="Zoom in"
                title="Zoom in (+)"
                className="inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full text-neutral-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
              >
                <MagnifyingGlassPlusIcon
                  className="h-[15px] w-[15px]"
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                onClick={() => updateZoom(MIN_ZOOM)}
                disabled={!zoomed}
                aria-label={
                  zoomed ? `Reset zoom (${zoomPercent}%)` : `Zoom ${zoomPercent}%`
                }
                title={zoomed ? 'Reset zoom (0)' : 'Fit to screen'}
                className="min-w-[40px] rounded-full px-[5px] py-[2px] text-center text-[11px] font-semibold tracking-tight text-neutral-100 tabular-nums transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default disabled:text-neutral-300 disabled:hover:bg-transparent"
              >
                {zoomPercent}%
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Responsive EXIF & metadata panel: bottom glass popup on < lg, docked right sidebar on lg+ */}
      {hasDetails && infoOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={closeInfoPanel}
            className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          />
          <aside
            id="photowall-exif-panel"
            aria-label="Camera and photograph details"
            className="photowall-info-sidebar fixed inset-x-[12px] bottom-[max(12px,env(safe-area-inset-bottom))] z-40 mx-auto flex max-h-[min(70dvh,540px)] w-auto max-w-[420px] flex-col overflow-hidden font-sans text-xs leading-relaxed lg:static lg:inset-auto lg:z-20 lg:mx-0 lg:h-full lg:max-h-none lg:w-[348px] lg:max-w-none lg:shrink-0 xl:w-[376px]"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/15 px-[18px] py-[12px] lg:border-white/10 lg:px-[20px] lg:pt-[20px] lg:pb-[14px]">
              <div className="min-w-0">
                <h2 className="truncate text-[14px] font-semibold tracking-tight text-neutral-100">
                  {isVideo ? 'Video info' : 'Photo info'}
                </h2>
                {photo.width > 0 && photo.height > 0 && (
                  <p className="mt-0.5 text-[11px] font-medium text-neutral-400 tabular-nums">
                    {photo.width} × {photo.height} px
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closeInfoPanel}
                aria-label="Close info"
                title="Hide info (I)"
                className="inline-flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-neutral-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white lg:h-[34px] lg:w-[34px] lg:border-white/12 lg:bg-white/[0.05] lg:text-neutral-300"
              >
                <XMarkIcon className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-[18px] py-[14px] lg:px-[20px] lg:py-[18px] lg:pb-[max(24px,env(safe-area-inset-bottom))]">
              {hasPrimaryMeta && (
                <dl className="space-y-[10px] lg:space-y-[12px]">
                  {cameraName && (
                    <div className="flex items-start gap-[10px] lg:gap-[12px]">
                      <div
                        className="mt-0.5 flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-[8px] border border-white/12 bg-white/[0.05] text-neutral-300 lg:h-[30px] lg:w-[30px] lg:border-white/10 lg:bg-white/[0.04]"
                        aria-hidden="true"
                      >
                        <CameraIcon className="h-[14px] w-[14px] lg:h-[15px] lg:w-[15px]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <dt className="text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">
                          Camera
                        </dt>
                        <dd className="mt-0.5 break-words text-[13px] font-medium text-neutral-100">
                          {cameraName}
                        </dd>
                      </div>
                    </div>
                  )}
                  {lensName && (
                    <div className="flex items-start gap-[10px] lg:gap-[12px]">
                      <div
                        className="mt-0.5 flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-[8px] border border-white/12 bg-white/[0.05] text-neutral-300 lg:h-[30px] lg:w-[30px] lg:border-white/10 lg:bg-white/[0.04]"
                        aria-hidden="true"
                      >
                        <ViewfinderCircleIcon className="h-[14px] w-[14px] lg:h-[15px] lg:w-[15px]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <dt className="text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">
                          Lens
                        </dt>
                        <dd className="mt-0.5 break-words text-[13px] font-medium text-neutral-100">
                          {lensName}
                        </dd>
                      </div>
                    </div>
                  )}
                  {photo.location && (
                    <div className="flex items-start gap-[10px] lg:gap-[12px]">
                      <div
                        className="mt-0.5 flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-[8px] border border-white/12 bg-white/[0.05] text-neutral-300 lg:h-[30px] lg:w-[30px] lg:border-white/10 lg:bg-white/[0.04]"
                        aria-hidden="true"
                      >
                        <MapPinIcon className="h-[14px] w-[14px] lg:h-[15px] lg:w-[15px]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <dt className="text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">
                          Location
                        </dt>
                        <dd className="mt-0.5 break-words text-[13px] font-medium text-neutral-100">
                          {photo.location}
                        </dd>
                      </div>
                    </div>
                  )}
                </dl>
              )}

              {detailFields.length > 0 && (
                <dl
                  className={`grid grid-cols-2 gap-[8px] lg:gap-[10px] ${
                    hasPrimaryMeta
                      ? 'mt-[14px] border-t border-white/15 pt-[14px] lg:mt-[18px] lg:border-white/10 lg:pt-[18px]'
                      : ''
                  }`}
                >
                  {detailFields.map((field) => (
                    <div
                      key={field.label}
                      className="min-w-0 rounded-[10px] border border-white/[0.1] bg-white/[0.04] px-[11px] py-[8px] lg:border-white/[0.08] lg:bg-white/[0.03] lg:px-[12px] lg:py-[10px]"
                    >
                      <dt className="text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">
                        {field.label}
                      </dt>
                      <dd className="mt-0.5 truncate text-[13px] font-semibold text-neutral-100 tabular-nums lg:mt-1 lg:text-[14px]">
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
                      ? 'mt-[14px] border-t border-white/15 pt-[14px] lg:mt-[18px] lg:border-white/10 lg:pt-[18px]'
                      : ''
                  }
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="shrink-0 text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">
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
                  className={`space-y-[8px] lg:space-y-[10px] ${
                    hasPrimaryMeta || detailFields.length > 0 || hasCoords
                      ? 'mt-[14px] border-t border-white/15 pt-[14px] lg:mt-[18px] lg:border-white/10 lg:pt-[18px]'
                      : ''
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="shrink-0 text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">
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
                      <dt className="shrink-0 text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">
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
                      <dt className="shrink-0 text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">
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
                      <dt className="shrink-0 text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">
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
                  className={
                    hasPrimaryMeta ||
                    detailFields.length > 0 ||
                    hasCoords ||
                    hasDateInfo
                      ? 'mt-[14px] border-t border-white/15 pt-[14px] lg:mt-[18px] lg:border-white/10 lg:pt-[18px]'
                      : ''
                  }
                >
                  <p className="mb-[8px] text-[10px] font-semibold tracking-wider text-neutral-400 uppercase lg:mb-[10px]">
                    Tags
                  </p>
                  <div className="flex flex-wrap gap-[6px]" aria-label="Tags">
                    {photo.tags.map((tag) =>
                      onSelectTag ? (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            setInfoOpen(false)
                            onSelectTag(tag)
                          }}
                          className="rounded-full border border-white/20 bg-white/[0.06] px-[10px] py-[3px] font-sans text-[11px] font-medium text-neutral-100 transition-colors hover:border-sky-400/50 hover:bg-sky-400/15 focus-visible:outline-2 focus-visible:outline-white lg:border-white/15 lg:bg-white/[0.05] lg:px-[11px] lg:py-[4px] lg:text-[12px]"
                        >
                          #{tag}
                        </button>
                      ) : (
                        <span
                          key={tag}
                          className="rounded-full border border-white/20 bg-white/[0.06] px-[10px] py-[3px] font-sans text-[11px] font-medium text-neutral-200 lg:border-white/15 lg:bg-white/[0.05] lg:px-[11px] lg:py-[4px] lg:text-[12px]"
                        >
                          #{tag}
                        </span>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </>
      )}

      {contextMenu && contextMenu.photoId === photo.id && isDownloadable && (
        <PhotoContextMenu
          key={`${photo.id}:${contextMenu.x}:${contextMenu.y}`}
          photo={photo}
          x={contextMenu.x}
          y={contextMenu.y}
          surface="lightbox"
          sharePath={photoSharePath ? photoSharePath(photo) : undefined}
          zoomed={zoomed}
          onToggleZoom={!isVideo ? toggleZoom : undefined}
          infoOpen={infoOpen}
          onToggleInfo={hasDetails ? () => setInfoOpen((open) => !open) : undefined}
          onClose={closeContextMenu}
        />
      )}
    </div>
  )
}
