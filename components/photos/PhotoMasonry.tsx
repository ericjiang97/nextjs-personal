'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { buildImageSrcSet, formatDuration } from '../../lib/photos/format'
import type { PublishedPhoto } from '../../lib/photos/types'
import { useBlurhash } from './useBlurhash'

export type GridDensity = 'comfortable' | 'compact'

interface PhotoMasonryProps {
  photos: PublishedPhoto[]
  density: GridDensity
  onOpen: (index: number, trigger: HTMLElement | null) => void
  onContextMenu?: (photo: PublishedPhoto, index: number, x: number, y: number) => void
  /** Base href builder for progressive enhancement / middle-click / copy link. */
  photoHref?: (photo: PublishedPhoto) => string
}

interface PhotoTileProps {
  photo: PublishedPhoto
  index: number
  href?: string
  onOpen: (index: number, trigger: HTMLElement | null) => void
  onContextMenu?: (photo: PublishedPhoto, index: number, x: number, y: number) => void
}

// Varied landscape display ratios (length 7, coprime with 2/3/4 columns) so
// uniform-ratio sets still form a staggered masonry wall via CSS object-cover,
// while the lightbox preview and downloads always keep the full uncropped frame.
const LANDSCAPE_RATIOS = [1.0, 1.6, 1.3, 0.85, 1.5, 1.15, 1.35]

function getMasonryTileRatio(
  naturalRatio: number,
  index: number,
  isVideo: boolean
): number {
  if (isVideo) {
    return Math.max(0.75, Math.min(1.78, naturalRatio))
  }
  if (naturalRatio < 0.85) {
    // Keep portrait shots portrait (gentle clamp for ultra-tall frames).
    return Math.max(0.72, Math.min(0.85, naturalRatio))
  }
  if (naturalRatio <= 1.15) {
    return naturalRatio
  }
  if (naturalRatio > 2.2) {
    // Keep wide panoramas clearly wide.
    return Math.min(2.2, Math.max(1.6, naturalRatio * 0.85))
  }
  const target = LANDSCAPE_RATIOS[index % LANDSCAPE_RATIOS.length]
  return Math.min(naturalRatio, target)
}

const PhotoTile = React.memo(function PhotoTile({
  photo,
  index,
  href,
  onOpen,
  onContextMenu,
}: PhotoTileProps) {
  const tileRef = useRef<HTMLAnchorElement | HTMLButtonElement | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [nearViewport, setNearViewport] = useState(false)
  const placeholder = useBlurhash(photo.blurhash, nearViewport && !loaded)

  const isVideo = photo.kind === 'video'
  const isDownloadable = Boolean(photo.downloadable)
  const naturalRatio =
    photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 4 / 3
  const ratio = getMasonryTileRatio(naturalRatio, index, isVideo)
  const srcSet = buildImageSrcSet(photo)
  const durationLabel = isVideo ? formatDuration(photo.duration) : ''
  const ariaLabel = isVideo
    ? `Play video${photo.alt ? `: ${photo.alt}` : ''}, ${durationLabel}`
    : `Open photograph${photo.alt ? `: ${photo.alt}` : ''}`

  // Reveal images that already finished loading before React hydrated.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const img = imgRef.current
      if (img && img.complete && img.naturalWidth > 0) {
        setLoaded(true)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [photo.thumbnail])

  // Decode blurhash lazily near the viewport to keep initial paint fast.
  useEffect(() => {
    if (!photo.blurhash || loaded || nearViewport) return
    const node = tileRef.current
    if (!node) return
    if (typeof IntersectionObserver === 'undefined') {
      const frame = requestAnimationFrame(() => setNearViewport(true))
      return () => cancelAnimationFrame(frame)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNearViewport(true)
          observer.disconnect()
        }
      },
      { rootMargin: '300px' }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [photo.blurhash, loaded, nearViewport])

  const style: React.CSSProperties = {
    aspectRatio: String(ratio),
    backgroundImage: placeholder && !loaded ? `url("${placeholder}")` : undefined,
  }

  const content = (
    <>
      {/* Uses pre-generated derivatives & supports cookie-gated private media routes. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={photo.thumbnail}
        srcSet={srcSet}
        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
        width={photo.width}
        height={photo.height}
        alt={photo.alt || photo.caption || ''}
        loading={index < 8 ? 'eager' : 'lazy'}
        fetchPriority={index < 4 ? 'high' : 'auto'}
        decoding="async"
        draggable={false}
        className={isDownloadable ? undefined : 'photowall-protected-media'}
        data-loaded={loaded ? 'true' : 'false'}
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
      />
      {isVideo && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-[10px] bottom-[10px] z-10 inline-flex items-center gap-[5px] rounded-full border border-white/35 bg-black/70 px-[10px] py-[4px] text-[12px] leading-none font-medium text-white backdrop-blur-md"
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 12 12"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M2.5 1.5L10.5 6L2.5 10.5V1.5Z" />
          </svg>
          {durationLabel}
        </span>
      )}
      {!isVideo && (photo.caption || photo.location) && (
        <div
          aria-hidden="true"
          className="photowall-tile-caption pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-3.5 pt-8 pb-3 text-left"
        >
          {photo.caption && (
            <p className="truncate text-[13px] leading-snug font-medium text-white">
              {photo.caption}
            </p>
          )}
          {photo.location && (
            <p className="mt-0.5 truncate text-[11px] text-neutral-300">
              {photo.location}
            </p>
          )}
        </div>
      )}
    </>
  )

  const handleContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault()
    if (isDownloadable) {
      onContextMenu?.(photo, index, e.clientX, e.clientY)
    }
  }

  const handleDragStart = (e: React.DragEvent<HTMLElement>) => {
    if (!isDownloadable) e.preventDefault()
  }

  if (href) {
    return (
      <a
        ref={(el) => {
          tileRef.current = el
        }}
        href={href}
        className="photowall-tile"
        style={style}
        data-ratio={ratio}
        data-natural-ratio={naturalRatio}
        aria-label={ariaLabel}
        onContextMenu={handleContextMenu}
        onDragStart={handleDragStart}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
            return
          }
          e.preventDefault()
          onOpen(index, e.currentTarget)
        }}
      >
        {content}
      </a>
    )
  }

  return (
    <button
      ref={(el) => {
        tileRef.current = el
      }}
      type="button"
      className="photowall-tile"
      style={style}
      data-ratio={ratio}
      data-natural-ratio={naturalRatio}
      aria-label={ariaLabel}
      onContextMenu={handleContextMenu}
      onDragStart={handleDragStart}
      onClick={(e) => onOpen(index, e.currentTarget)}
    >
      {content}
    </button>
  )
})

export default function PhotoMasonry({
  photos,
  density,
  onOpen,
  onContextMenu,
  photoHref,
}: PhotoMasonryProps) {
  const gridRef = useRef<HTMLDivElement | null>(null)
  const lastWidthRef = useRef<number>(0)

  const layout = useCallback(() => {
    const grid = gridRef.current
    if (!grid) return
    const first = grid.firstElementChild as HTMLElement | null
    if (!first) return
    const colWidth = first.getBoundingClientRect().width
    if (colWidth <= 0) return
    const gap = Number.parseFloat(getComputedStyle(grid).columnGap) || 3
    const rowGap = Math.round(gap)
    const children = grid.children
    for (let i = 0; i < children.length; i++) {
      const tile = children[i] as HTMLElement
      const ratio = Number(tile.dataset.ratio) || 4 / 3
      const height = Math.max(1, Math.round(colWidth / ratio))
      const span = Math.max(1, height + rowGap)
      const nextSpan = `span ${span}`
      const nextHeight = `${height}px`
      if (tile.style.gridRowEnd !== nextSpan) tile.style.gridRowEnd = nextSpan
      if (tile.style.height !== nextHeight) tile.style.height = nextHeight
      const img = tile.querySelector('img[srcset]')
      const natural = Number(tile.dataset.naturalRatio) || ratio
      // Account for CSS object-cover horizontal crop so Retina screens pick crisp srcSet variants.
      const effectiveWidth = natural > ratio ? colWidth * (natural / ratio) : colWidth
      const nextSizes = `${Math.ceil(effectiveWidth)}px`
      if (img && img.getAttribute('sizes') !== nextSizes) {
        img.setAttribute('sizes', nextSizes)
      }
    }
  }, [])

  useEffect(() => {
    const grid = gridRef.current
    if (!grid) return
    lastWidthRef.current = grid.clientWidth
    let rafId = requestAnimationFrame(() => layout())
    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(rafId)
    }
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? grid.clientWidth
      // Ignore height-only changes triggered by our own gridRowEnd updates.
      if (Math.abs(width - lastWidthRef.current) < 0.5) return
      lastWidthRef.current = width
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => layout())
    })
    observer.observe(grid)
    return () => {
      cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [layout, photos, density])

  return (
    <div
      ref={gridRef}
      className="photowall-stream"
      data-density={density}
      aria-label="Photowall"
    >
      {photos.map((photo, index) => (
        <PhotoTile
          key={photo.id}
          photo={photo}
          index={index}
          href={photoHref ? photoHref(photo) : undefined}
          onOpen={onOpen}
          onContextMenu={onContextMenu}
        />
      ))}
    </div>
  )
}
