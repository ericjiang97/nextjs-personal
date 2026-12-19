'use client'

import React, { useEffect, useRef, useState } from 'react'
import { PhotoIcon } from '@heroicons/react/24/outline'
import { buildImageSrcSet, formatAlbumDateRange } from '../../lib/photos/format'
import type { PublishedAlbum, PublishedPhoto } from '../../lib/photos/types'
import { useBlurhash } from './useBlurhash'

interface AlbumsGridProps {
  albums: PublishedAlbum[]
  photosById: Map<string, PublishedPhoto>
  onOpenAlbum: (album: PublishedAlbum) => void
  onCoverContextMenu?: (
    album: PublishedAlbum,
    cover: PublishedPhoto,
    x: number,
    y: number
  ) => void
}

function AlbumCard({
  album,
  photos,
  cover,
  onOpen,
  onCoverContextMenu,
}: {
  album: PublishedAlbum
  photos: PublishedPhoto[]
  cover: PublishedPhoto | undefined
  onOpen: () => void
  onCoverContextMenu?: (
    album: PublishedAlbum,
    cover: PublishedPhoto,
    x: number,
    y: number
  ) => void
}) {
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [loaded, setLoaded] = useState(false)
  const placeholder = useBlurhash(cover?.blurhash, !loaded)

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const img = imgRef.current
      if (img && img.complete && img.naturalWidth > 0) setLoaded(true)
    })
    return () => cancelAnimationFrame(frame)
  }, [cover?.thumbnail])

  const videoCount = photos.filter((p) => p.kind === 'video').length
  const photoCount = photos.length - videoCount
  const countParts: string[] = []
  if (photoCount > 0) countParts.push(`${photoCount} photo${photoCount === 1 ? '' : 's'}`)
  if (videoCount > 0) countParts.push(`${videoCount} video${videoCount === 1 ? '' : 's'}`)
  const countLabel = countParts.length > 0 ? countParts.join(', ') : 'Empty album'
  const dateRange = formatAlbumDateRange(photos)

  return (
    <a
      href={`/photos/${encodeURIComponent(album.slug)}`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
          return
        }
        e.preventDefault()
        onOpen()
      }}
      className="group block min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 dark:focus-visible:ring-white"
    >
      <div
        className="relative aspect-[4/3] w-full overflow-hidden bg-neutral-200 bg-cover bg-center dark:bg-neutral-900"
        style={{
          backgroundImage: placeholder && !loaded ? `url("${placeholder}")` : undefined,
        }}
        onContextMenu={
          cover
            ? (e) => {
                e.preventDefault()
                e.stopPropagation()
                if (cover.downloadable) {
                  onCoverContextMenu?.(album, cover, e.clientX, e.clientY)
                }
              }
            : undefined
        }
        onDragStart={
          cover && !cover.downloadable ? (e) => e.preventDefault() : undefined
        }
      >
        {cover ? (
          // Uses pre-generated 640/1280/2560 srcSet derivatives directly.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={imgRef}
            src={cover.thumbnail}
            srcSet={buildImageSrcSet(cover)}
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            alt={cover.alt || album.title}
            loading="lazy"
            decoding="async"
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(true)}
            className={`h-full w-full object-cover transition-all duration-500 ease-out group-hover:scale-[1.025]${
              cover.downloadable ? '' : ' photowall-protected-media'
            }`}
            style={{ opacity: loaded ? 1 : 0 }}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-neutral-400 dark:text-neutral-600">
            <PhotoIcon className="h-[36px] w-[36px]" aria-hidden="true" />
          </div>
        )}
      </div>
      <div className="pt-2.5">
        <h2 className="truncate text-[15px] leading-snug font-semibold tracking-tight text-neutral-950 transition-colors group-hover:text-neutral-600 dark:text-neutral-100 dark:group-hover:text-neutral-300">
          {album.title}
        </h2>
        <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
          {countLabel}
          {dateRange ? ` · ${dateRange}` : ''}
        </p>
        {album.description && (
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {album.description}
          </p>
        )}
      </div>
    </a>
  )
}

export default function AlbumsGrid({
  albums,
  photosById,
  onOpenAlbum,
  onCoverContextMenu,
}: AlbumsGridProps) {
  if (albums.length === 0) {
    return (
      <div className="py-[72px] text-center text-[15px] text-neutral-500 dark:text-neutral-400">
        No albums published yet.
      </div>
    )
  }

  return (
    <div className="photowall-albums-grid" aria-label="Albums">
      {albums.map((album) => {
        const albumPhotos = album.photoIds
          .map((id) => photosById.get(id))
          .filter((p): p is PublishedPhoto => Boolean(p))
        const cover =
          (album.coverId ? photosById.get(album.coverId) : undefined) ||
          albumPhotos[0]
        return (
          <AlbumCard
            key={album.id}
            album={album}
            photos={albumPhotos}
            cover={cover}
            onOpen={() => onOpenAlbum(album)}
            onCoverContextMenu={onCoverContextMenu}
          />
        )
      })}
    </div>
  )
}
