'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  LockClosedIcon,
  PhotoIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'
import { formatAlbumDateRange } from '../../lib/photos/format'
import type {
  LikesResponse,
  PublicCatalog,
  PublishedAlbum,
  PublishedPhoto,
} from '../../lib/photos/types'
import AlbumsGrid from './AlbumsGrid'
import FloatingGalleryNav, {
  type GalleryView,
  type PhotoSort,
} from './FloatingGalleryNav'
import PhotoContextMenu from './PhotoContextMenu'
import PhotoLightbox from './PhotoLightbox'
import PhotoMasonry, { type GridDensity } from './PhotoMasonry'
import './photos.css'

const LIKED_STORAGE_KEY = 'ericj_liked_photos_v1'
const NAME_COLLATOR = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base',
})

function compareUploadDesc(a: PublishedPhoto, b: PublishedPhoto): number {
  const ta = Date.parse(a.uploadedAt) || 0
  const tb = Date.parse(b.uploadedAt) || 0
  if (tb !== ta) return tb - ta
  return b.id.localeCompare(a.id)
}

function compareByDate(a: PublishedPhoto, b: PublishedPhoto, dir: 1 | -1): number {
  const da = a.capturedDate || ''
  const db = b.capturedDate || ''
  if (da && db) {
    const cmp = da.localeCompare(db)
    if (cmp !== 0) return cmp * dir
  } else if (da || db) {
    // Keep undated photos after dated ones regardless of direction.
    return da ? -1 : 1
  }
  const ta = Date.parse(a.uploadedAt) || 0
  const tb = Date.parse(b.uploadedAt) || 0
  if (ta !== tb) return (ta - tb) * dir
  return a.id.localeCompare(b.id) * dir
}

function photoSortName(photo: PublishedPhoto): string {
  return (photo.caption || photo.alt || '').trim()
}

function compareByName(a: PublishedPhoto, b: PublishedPhoto, dir: 1 | -1): number {
  const na = photoSortName(a)
  const nb = photoSortName(b)
  if (na && nb) {
    const cmp = NAME_COLLATOR.compare(na, nb)
    if (cmp !== 0) return cmp * dir
  } else if (na || nb) {
    // Keep unnamed photos after named ones regardless of direction.
    return na ? -1 : 1
  }
  const da = a.capturedDate || ''
  const db = b.capturedDate || ''
  if (da !== db) return db.localeCompare(da)
  return compareUploadDesc(a, b)
}

interface PhotoGalleryProps {
  catalog: PublicCatalog
  initialView?: GalleryView
  initialAlbumSlug?: string
  initialPhotoId?: string
  /** True when loaded inside `/photos/private/<id>`. */
  privateMode?: boolean
  likesEnabled?: boolean
  loadError?: boolean
  onLockAlbum?: () => void | Promise<void>
}

function readStoredLikes(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(LIKED_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === 'string'))
    }
  } catch {
    // Ignore storage errors (private browsing, quota).
  }
  return new Set()
}

function writeStoredLikes(set: Set<string>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LIKED_STORAGE_KEY, JSON.stringify([...set]))
  } catch {
    // Ignore storage errors.
  }
}

export default function PhotoGallery({
  catalog,
  initialView = 'stream',
  initialAlbumSlug,
  initialPhotoId,
  privateMode = false,
  likesEnabled: initialLikesEnabled = false,
  loadError = false,
  onLockAlbum,
}: PhotoGalleryProps) {
  const photosById = useMemo(
    () => new Map(catalog.photos.map((p) => [p.id, p])),
    [catalog.photos]
  )

  const initialAlbum = useMemo(() => {
    if (privateMode) return catalog.albums[0] ?? null
    if (!initialAlbumSlug) return null
    return (
      catalog.albums.find(
        (a) => a.slug === initialAlbumSlug || a.id === initialAlbumSlug
      ) ?? null
    )
  }, [catalog.albums, initialAlbumSlug, privateMode])

  const [view, setView] = useState<GalleryView>(
    privateMode ? 'album' : initialAlbum ? 'album' : initialView
  )
  const [activeAlbumSlug, setActiveAlbumSlug] = useState<string | null>(
    initialAlbum?.slug ?? null
  )
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [density, setDensity] = useState<GridDensity>('comfortable')
  const [sort, setSort] = useState<PhotoSort>('date-desc')
  const [openPhotoId, setOpenPhotoId] = useState<string | null>(
    initialPhotoId && photosById.has(initialPhotoId) ? initialPhotoId : null
  )
  const [likesEnabled, setLikesEnabled] = useState(
    !privateMode && initialLikesEnabled
  )
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({})
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set())
  const [likingId, setLikingId] = useState<string | null>(null)
  const [locking, setLocking] = useState(false)
  const [contextMenu, setContextMenu] = useState<{
    photo: PublishedPhoto
    index?: number
    album?: PublishedAlbum
    x: number
    y: number
  } | null>(null)

  const lastTriggerRef = useRef<HTMLElement | null>(null)
  const closeContextMenu = useCallback(() => setContextMenu(null), [])
  const handleTileContextMenu = useCallback(
    (photo: PublishedPhoto, idx: number, x: number, y: number) => {
      if (photo.downloadable) {
        setContextMenu({ photo, index: idx, x, y })
      }
    },
    []
  )

  const activeAlbum: PublishedAlbum | null = useMemo(() => {
    if (privateMode) return catalog.albums[0] ?? null
    if (!activeAlbumSlug) return null
    return (
      catalog.albums.find(
        (a) => a.slug === activeAlbumSlug || a.id === activeAlbumSlug
      ) ?? null
    )
  }, [activeAlbumSlug, catalog.albums, privateMode])

  const displayedPhotos: PublishedPhoto[] = useMemo(() => {
    let base: PublishedPhoto[]
    if (view === 'album' && activeAlbum) {
      base = activeAlbum.photoIds
        .map((id) => photosById.get(id))
        .filter((p): p is PublishedPhoto => Boolean(p))
    } else {
      base = catalog.photos
    }
    if (activeTag) {
      const target = activeTag.toLowerCase()
      base = base.filter((p) => p.tags.some((t) => t.toLowerCase() === target))
    }
    const sorted = [...base]
    switch (sort) {
      case 'date-asc':
        sorted.sort((a, b) => compareByDate(a, b, 1))
        break
      case 'name-asc':
        sorted.sort((a, b) => compareByName(a, b, 1))
        break
      case 'name-desc':
        sorted.sort((a, b) => compareByName(a, b, -1))
        break
      case 'date-desc':
      default:
        sorted.sort((a, b) => compareByDate(a, b, -1))
        break
    }
    return sorted
  }, [activeAlbum, activeTag, catalog.photos, photosById, sort, view])

  const openIndex = useMemo(() => {
    if (!openPhotoId) return -1
    return displayedPhotos.findIndex((p) => p.id === openPhotoId)
  }, [displayedPhotos, openPhotoId])

  // Check `#albums` hash on mount for public gallery links.
  useEffect(() => {
    if (privateMode || initialAlbumSlug || initialPhotoId) return
    const syncHash = () => {
      if (window.location.hash === '#albums' && catalog.albums.length > 0) {
        setView('albums')
      }
    }
    const frame = requestAnimationFrame(syncHash)
    window.addEventListener('hashchange', syncHash)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('hashchange', syncHash)
    }
  }, [catalog.albums.length, initialAlbumSlug, initialPhotoId, privateMode])

  // Sync browser back/forward navigation.
  useEffect(() => {
    if (privateMode) return
    const onPopState = () => {
      setContextMenu(null)
      const pathname = window.location.pathname.replace(/\/+$/, '')
      const hash = window.location.hash
      if (pathname === '/photos') {
        setOpenPhotoId(null)
        setActiveAlbumSlug(null)
        setView(hash === '#albums' ? 'albums' : 'stream')
        return
      }
      const match = /^\/photos\/([^/]+)$/.exec(pathname)
      if (!match) return
      const segment = decodeURIComponent(match[1])
      if (photosById.has(segment)) {
        setOpenPhotoId(segment)
        return
      }
      const album = catalog.albums.find(
        (a) => a.slug === segment || a.id === segment
      )
      if (album) {
        setOpenPhotoId(null)
        setActiveAlbumSlug(album.slug)
        setView('album')
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [catalog.albums, photosById, privateMode])

  // Load all public like counts in a single request.
  useEffect(() => {
    if (privateMode || !initialLikesEnabled) return
    let cancelled = false
    fetch('/photos/likes', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null
        return (await res.json()) as LikesResponse
      })
      .then((data) => {
        if (cancelled || !data) return
        setLikedIds(readStoredLikes())
        setLikesEnabled(Boolean(data.enabled))
        if (data.counts && typeof data.counts === 'object') {
          setLikeCounts(data.counts)
        }
      })
      .catch(() => {
        // Likes are non-critical; leave hidden/unchanged on error.
      })
    return () => {
      cancelled = true
    }
  }, [initialLikesEnabled, privateMode])

  const pushUrl = useCallback(
    (nextUrl: string) => {
      if (privateMode || typeof window === 'undefined') return
      if (window.location.pathname + window.location.hash !== nextUrl) {
        window.history.pushState(null, '', nextUrl)
      }
    },
    [privateMode]
  )

  const handleSelectStream = useCallback(() => {
    setContextMenu(null)
    setOpenPhotoId(null)
    setActiveAlbumSlug(null)
    setActiveTag(null)
    setView('stream')
    pushUrl('/photos')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [pushUrl])

  const handleSelectAlbums = useCallback(() => {
    setContextMenu(null)
    setOpenPhotoId(null)
    setActiveAlbumSlug(null)
    setActiveTag(null)
    setView('albums')
    pushUrl('/photos#albums')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [pushUrl])

  const handleOpenAlbum = useCallback(
    (album: PublishedAlbum) => {
      setContextMenu(null)
      setOpenPhotoId(null)
      setActiveTag(null)
      setActiveAlbumSlug(album.slug)
      setView('album')
      pushUrl(`/photos/${encodeURIComponent(album.slug)}`)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    [pushUrl]
  )

  const handleOpenPhoto = useCallback(
    (idx: number, trigger: HTMLElement | null) => {
      const target = displayedPhotos[idx]
      if (!target) return
      setContextMenu(null)
      lastTriggerRef.current = trigger
      setOpenPhotoId(target.id)
      if (!privateMode) {
        pushUrl(`/photos/${target.id}`)
      }
    },
    [displayedPhotos, privateMode, pushUrl]
  )

  const handleCloseLightbox = useCallback(() => {
    setOpenPhotoId(null)
    if (!privateMode) {
      const baseUrl =
        view === 'album' && activeAlbum
          ? `/photos/${encodeURIComponent(activeAlbum.slug)}`
          : view === 'albums'
            ? '/photos#albums'
            : '/photos'
      window.history.replaceState(null, '', baseUrl)
    }
    requestAnimationFrame(() => {
      lastTriggerRef.current?.focus({ preventScroll: true })
    })
  }, [activeAlbum, privateMode, view])

  const handleChangeLightboxIndex = useCallback(
    (nextIndex: number) => {
      const target = displayedPhotos[nextIndex]
      if (!target) return
      setOpenPhotoId(target.id)
      if (!privateMode) {
        window.history.replaceState(null, '', `/photos/${target.id}`)
      }
    },
    [displayedPhotos, privateMode]
  )

  const handleSelectTag = useCallback(
    (tag: string) => {
      setContextMenu(null)
      setOpenPhotoId(null)
      setActiveTag(tag)
      if (!privateMode && view === 'albums') {
        setView('stream')
      }
      if (!privateMode) {
        const baseUrl =
          view === 'album' && activeAlbum
            ? `/photos/${encodeURIComponent(activeAlbum.slug)}`
            : '/photos'
        window.history.replaceState(null, '', baseUrl)
      }
    },
    [activeAlbum, privateMode, view]
  )

  const handleLike = useCallback(
    async (photoId: string) => {
      if (privateMode || !likesEnabled || likedIds.has(photoId) || likingId === photoId) {
        return
      }
      setLikingId(photoId)
      const previousCount = likeCounts[photoId] ?? 0
      setLikeCounts((prev) => ({ ...prev, [photoId]: previousCount + 1 }))
      try {
        const res = await fetch(`/photos/likes/${photoId}`, {
          method: 'POST',
          credentials: 'same-origin',
        })
        if (!res.ok) throw new Error('Like failed')
        const data = (await res.json()) as { count?: number }
        if (typeof data.count === 'number') {
          setLikeCounts((prev) => ({ ...prev, [photoId]: data.count as number }))
        }
        setLikedIds((prev) => {
          const next = new Set(prev)
          next.add(photoId)
          writeStoredLikes(next)
          return next
        })
      } catch {
        setLikeCounts((prev) => ({ ...prev, [photoId]: previousCount }))
      } finally {
        setLikingId(null)
      }
    },
    [likeCounts, likedIds, likesEnabled, likingId, privateMode]
  )

  const heading =
    view === 'album' && activeAlbum
      ? activeAlbum.title
      : view === 'albums'
        ? 'Albums'
        : 'Photowall'

  const albumMeta = useMemo(() => {
    if (view !== 'album' || !activeAlbum) return ''
    const parts: string[] = []
    if (displayedPhotos.length > 0) {
      parts.push(
        `${displayedPhotos.length} item${displayedPhotos.length === 1 ? '' : 's'}`
      )
    }
    const range = formatAlbumDateRange(displayedPhotos)
    if (range) parts.push(range)
    return parts.join(' · ')
  }, [activeAlbum, displayedPhotos, view])

  const albumsMeta =
    catalog.albums.length > 0
      ? `${catalog.albums.length} collection${catalog.albums.length === 1 ? '' : 's'}`
      : 'Curated photo collections'

  const openPhoto = openIndex >= 0 ? displayedPhotos[openIndex] : null
  const isAlbumView = view === 'album' && Boolean(activeAlbum)

  return (
    <>
      <main
        className="photowall-root relative flex min-h-[calc(100vh-5rem)] w-full flex-1 flex-col bg-[#fafafa] pt-2 text-neutral-950 dark:bg-[#09090b] dark:text-neutral-100"
        aria-label={heading}
      >
        {view === 'stream' && !privateMode && (
          <h1 className="sr-only">Photowall</h1>
        )}

        {isAlbumView && activeAlbum && (
          <header className="flex flex-wrap items-end justify-between gap-4 px-4 pt-4 pb-3.5 sm:px-6 lg:px-8">
            <div className="min-w-0">
              {privateMode && (
                <p className="mb-1 text-[11px] font-semibold tracking-[0.12em] text-neutral-500 uppercase dark:text-neutral-400">
                  Private album
                </p>
              )}
              <h1 className="text-2xl leading-tight font-semibold tracking-tight text-neutral-950 sm:text-3xl dark:text-white">
                {activeAlbum.title}
              </h1>
              {(activeAlbum.description || albumMeta) && (
                <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
                  {activeAlbum.description}
                  {activeAlbum.description && albumMeta ? ' · ' : ''}
                  {albumMeta}
                </p>
              )}
            </div>

            {privateMode && onLockAlbum && (
              <button
                type="button"
                disabled={locking}
                onClick={async () => {
                  setLocking(true)
                  try {
                    await onLockAlbum()
                  } finally {
                    setLocking(false)
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:text-neutral-950 disabled:opacity-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:border-neutral-700 dark:hover:text-white"
              >
                <LockClosedIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{locking ? 'Locking…' : 'Lock album'}</span>
              </button>
            )}
          </header>
        )}

        {activeTag && (
          <div className="px-3 pt-1 pb-2.5 sm:px-4">
            <button
              type="button"
              onClick={() => setActiveTag(null)}
              className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 py-1 text-xs font-medium text-neutral-800 transition-colors hover:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:border-neutral-700"
            >
              <span>#{activeTag}</span>
              <XMarkIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">Clear tag filter</span>
            </button>
          </div>
        )}

        <div className="flex w-full flex-1 flex-col">
          {loadError ? (
            <div
              role="status"
              className="m-auto my-24 max-w-sm px-6 text-center"
            >
              <p className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                The photographs could not be loaded right now.
              </p>
              <p className="mt-1.5 text-sm text-neutral-500 dark:text-neutral-400">
                Please refresh the page in a moment.
              </p>
            </div>
          ) : view === 'albums' && !privateMode ? (
            <div className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-5 pb-6 sm:px-6 lg:px-8">
              <header className="mb-6 flex items-baseline gap-3">
                <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl dark:text-white">
                  Albums
                </h1>
                <span className="text-sm text-neutral-500 dark:text-neutral-400">
                  {albumsMeta}
                </span>
              </header>
              <AlbumsGrid
                albums={catalog.albums}
                photosById={photosById}
                onOpenAlbum={handleOpenAlbum}
                onCoverContextMenu={(album, cover, x, y) => {
                  if (cover.downloadable) {
                    setContextMenu({ photo: cover, album, x, y })
                  }
                }}
              />
            </div>
          ) : displayedPhotos.length === 0 ? (
            <div
              role="status"
              className="m-auto my-24 flex max-w-sm flex-col items-center px-6 text-center"
            >
              <PhotoIcon
                className="h-8 w-8 text-neutral-400 dark:text-neutral-600"
                aria-hidden="true"
              />
              <p className="mt-3 text-base font-medium text-neutral-900 dark:text-neutral-100">
                {activeTag
                  ? `No photographs tagged #${activeTag}.`
                  : 'No photographs published yet.'}
              </p>
              {activeTag && (
                <button
                  type="button"
                  onClick={() => setActiveTag(null)}
                  className="mt-3 rounded-full bg-neutral-900 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
                >
                  Show all photos
                </button>
              )}
            </div>
          ) : (
            <PhotoMasonry
              photos={displayedPhotos}
              density={density}
              onOpen={handleOpenPhoto}
              onContextMenu={handleTileContextMenu}
              photoHref={
                privateMode ? undefined : (photo) => `/photos/${photo.id}`
              }
            />
          )}
        </div>

        <FloatingGalleryNav
          view={view}
          photoCount={
            privateMode ? displayedPhotos.length : catalog.photos.length
          }
          visiblePhotoCount={displayedPhotos.length}
          albumCount={privateMode ? 0 : catalog.albums.length}
          density={density}
          sort={sort}
          privateMode={privateMode}
          onSelectStream={handleSelectStream}
          onSelectAlbums={handleSelectAlbums}
          onChangeSort={setSort}
          onToggleDensity={() =>
            setDensity((d) =>
              d === 'comfortable' ? 'compact' : 'comfortable'
            )
          }
        />
      </main>

      {openPhoto && (
        <PhotoLightbox
          photos={displayedPhotos}
          index={openIndex}
          onChangeIndex={handleChangeLightboxIndex}
          onClose={handleCloseLightbox}
          likesEnabled={likesEnabled && !privateMode}
          likeCount={likeCounts[openPhoto.id] ?? 0}
          liked={likedIds.has(openPhoto.id)}
          liking={likingId === openPhoto.id}
          onLike={handleLike}
          onSelectTag={handleSelectTag}
          photoSharePath={
            privateMode ? undefined : (photo) => `/photos/${photo.id}`
          }
        />
      )}

      {!openPhoto && contextMenu && contextMenu.photo.downloadable && (
        <PhotoContextMenu
          key={`${contextMenu.photo.id}:${contextMenu.x}:${contextMenu.y}`}
          photo={contextMenu.photo}
          x={contextMenu.x}
          y={contextMenu.y}
          surface="gallery"
          sharePath={
            privateMode
              ? undefined
              : `/photos/${contextMenu.photo.id}`
          }
          onOpen={
            contextMenu.index !== undefined
              ? () => handleOpenPhoto(contextMenu.index as number, null)
              : contextMenu.album
                ? () => handleOpenAlbum(contextMenu.album as PublishedAlbum)
                : undefined
          }
          openLabel={contextMenu.album ? 'Open album' : undefined}
          onClose={closeContextMenu}
        />
      )}
    </>
  )
}
