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
import MainLayout from '../../containers/MainLayout'
import SmallHeroBanner from '../SmallHeroBanner'
import AlbumsGrid from './AlbumsGrid'
import FloatingGalleryNav, { type GalleryView } from './FloatingGalleryNav'
import PhotoLightbox from './PhotoLightbox'
import PhotoMasonry, { type GridDensity } from './PhotoMasonry'
import './photos.css'

const LIKED_STORAGE_KEY = 'ericj_liked_photos_v1'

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

  const lastTriggerRef = useRef<HTMLElement | null>(null)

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
      return base.filter((p) => p.tags.some((t) => t.toLowerCase() === target))
    }
    return base
  }, [activeAlbum, activeTag, catalog.photos, photosById, view])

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
    setOpenPhotoId(null)
    setActiveAlbumSlug(null)
    setActiveTag(null)
    setView('stream')
    pushUrl('/photos')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [pushUrl])

  const handleSelectAlbums = useCallback(() => {
    setOpenPhotoId(null)
    setActiveAlbumSlug(null)
    setActiveTag(null)
    setView('albums')
    pushUrl('/photos#albums')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [pushUrl])

  const handleOpenAlbum = useCallback(
    (album: PublishedAlbum) => {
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
        : 'Photos'

  const subtitle = useMemo(() => {
    if (view === 'album' && activeAlbum) {
      return activeAlbum.description || formatAlbumDateRange(displayedPhotos)
    }
    if (view === 'albums') {
      return catalog.albums.length > 0
        ? `${catalog.albums.length} curated collection${catalog.albums.length === 1 ? '' : 's'}`
        : 'Curated photo collections'
    }
    return 'Photographs from travels and everyday moments.'
  }, [activeAlbum, catalog.albums.length, displayedPhotos, view])

  const badge = privateMode
    ? 'Private Album'
    : view === 'album'
      ? 'Album'
      : view === 'albums'
        ? 'Collections'
        : 'Photowall'

  const openPhoto = openIndex >= 0 ? displayedPhotos[openIndex] : null

  return (
    <>
      <MainLayout
        pageTitle={heading}
        pageMeta={{
          description: subtitle || 'Photographs and albums by Eric Jiang.',
          endpoint: '/photos',
        }}
        customHero={
          <SmallHeroBanner
            badge={badge}
            title={heading}
            description={subtitle}
          />
        }
      >
        <section className="photowall-root w-full" aria-label={heading}>
          {(activeTag || (privateMode && onLockAlbum)) && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                {activeTag && (
                  <button
                    type="button"
                    onClick={() => setActiveTag(null)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/15 px-3.5 py-1.5 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-500/25 dark:border-sky-400/30 dark:text-sky-200"
                  >
                    <span>#{activeTag}</span>
                    <XMarkIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only">Clear tag filter</span>
                  </button>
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
                  className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200/80 bg-white/80 px-4 py-1.5 text-xs font-semibold text-neutral-700 backdrop-blur-md transition-colors hover:border-sky-500/40 hover:text-neutral-950 disabled:opacity-50 dark:border-white/10 dark:bg-neutral-900/70 dark:text-neutral-200 dark:hover:text-white"
                >
                  <LockClosedIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{locking ? 'Locking…' : 'Lock album'}</span>
                </button>
              )}
            </div>
          )}

          {loadError ? (
            <div
              role="status"
              className="mx-auto my-20 max-w-md rounded-2xl border border-neutral-200/70 bg-white/70 p-8 text-center backdrop-blur-md dark:border-white/[0.08] dark:bg-neutral-900/60"
            >
              <p className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                The photographs could not be loaded right now.
              </p>
              <p className="mt-1.5 text-sm text-neutral-500 dark:text-neutral-400">
                Please refresh the page in a moment.
              </p>
            </div>
          ) : view === 'albums' && !privateMode ? (
            <AlbumsGrid
              albums={catalog.albums}
              photosById={photosById}
              onOpenAlbum={handleOpenAlbum}
            />
          ) : displayedPhotos.length === 0 ? (
            <div
              role="status"
              className="mx-auto my-20 flex max-w-md flex-col items-center rounded-2xl border border-neutral-200/70 bg-white/70 p-10 text-center backdrop-blur-md dark:border-white/[0.08] dark:bg-neutral-900/60"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400">
                <PhotoIcon className="h-6 w-6" aria-hidden="true" />
              </div>
              <p className="mt-4 text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {activeTag
                  ? `No photographs tagged #${activeTag}.`
                  : 'No photographs published yet.'}
              </p>
              {activeTag && (
                <button
                  type="button"
                  onClick={() => setActiveTag(null)}
                  className="mt-3 rounded-full bg-sky-500 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-600"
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
              photoHref={
                privateMode ? undefined : (photo) => `/photos/${photo.id}`
              }
            />
          )}

          <FloatingGalleryNav
            view={view}
            photoCount={
              privateMode ? displayedPhotos.length : catalog.photos.length
            }
            albumCount={privateMode ? 0 : catalog.albums.length}
            density={density}
            privateMode={privateMode}
            onSelectStream={handleSelectStream}
            onSelectAlbums={handleSelectAlbums}
            onToggleDensity={() =>
              setDensity((d) =>
                d === 'comfortable' ? 'compact' : 'comfortable'
              )
            }
          />
        </section>
      </MainLayout>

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
        />
      )}
    </>
  )
}
