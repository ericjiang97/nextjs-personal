'use client'

import React from 'react'
import Link from 'next/link'
import {
  ArrowLeftIcon,
  Squares2X2Icon,
  ViewColumnsIcon,
} from '@heroicons/react/24/outline'
import type { GridDensity } from './PhotoMasonry'

export type GalleryView = 'stream' | 'albums' | 'album'

interface FloatingGalleryNavProps {
  view: GalleryView
  photoCount: number
  albumCount: number
  density: GridDensity
  privateMode?: boolean
  onSelectStream: () => void
  onSelectAlbums: () => void
  onToggleDensity: () => void
}

export default function FloatingGalleryNav({
  view,
  photoCount,
  albumCount,
  density,
  privateMode = false,
  onSelectStream,
  onSelectAlbums,
  onToggleDensity,
}: FloatingGalleryNavProps) {
  const showDensityToggle = view !== 'albums' && photoCount > 1

  if (privateMode && !showDensityToggle) return null

  return (
    <nav
      aria-label="Gallery navigation"
      className="pointer-events-none sticky bottom-[max(20px,env(safe-area-inset-bottom))] z-40 mt-10 flex w-full justify-center px-4"
    >
      <div className="photowall-nav-dock pointer-events-auto inline-flex items-center gap-1 rounded-full p-1.5">
        <div className="pointer-events-none absolute inset-x-8 -top-px h-px bg-gradient-to-r from-transparent via-sky-500/45 to-transparent" />
        {!privateMode && (
          <>
            {view === 'album' && (
              <button
                type="button"
                onClick={onSelectAlbums}
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-sky-500 dark:text-neutral-300 dark:hover:bg-white/[0.06] dark:hover:text-white"
              >
                <ArrowLeftIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Albums</span>
              </button>
            )}
            <Link
              href="/photos"
              aria-current={view === 'stream' ? 'page' : undefined}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                  return
                }
                e.preventDefault()
                onSelectStream()
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-sky-500 ${
                view === 'stream'
                  ? 'border border-sky-500/30 bg-gradient-to-r from-sky-500/15 via-indigo-500/15 to-purple-500/15 text-neutral-950 dark:border-sky-400/30 dark:from-sky-400/20 dark:via-indigo-400/20 dark:to-purple-400/20 dark:text-white'
                  : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-100'
              }`}
            >
              <span>Photostream</span>
              {photoCount > 0 && (
                <span
                  className={`text-xs tabular-nums ${
                    view === 'stream'
                      ? 'text-sky-600 dark:text-sky-300'
                      : 'text-neutral-400 dark:text-neutral-500'
                  }`}
                >
                  {photoCount}
                </span>
              )}
            </Link>
            {albumCount > 0 && (
              <Link
                href="/photos#albums"
                aria-current={view === 'albums' || view === 'album' ? 'page' : undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                    return
                  }
                  e.preventDefault()
                  onSelectAlbums()
                }}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-sky-500 ${
                  view === 'albums' || view === 'album'
                    ? 'border border-sky-500/30 bg-gradient-to-r from-sky-500/15 via-indigo-500/15 to-purple-500/15 text-neutral-950 dark:border-sky-400/30 dark:from-sky-400/20 dark:via-indigo-400/20 dark:to-purple-400/20 dark:text-white'
                    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-100'
                }`}
              >
                <span>Albums</span>
                <span
                  className={`text-xs tabular-nums ${
                    view === 'albums' || view === 'album'
                      ? 'text-sky-600 dark:text-sky-300'
                      : 'text-neutral-400 dark:text-neutral-500'
                  }`}
                >
                  {albumCount}
                </span>
              </Link>
            )}
          </>
        )}

        {showDensityToggle && (
          <>
            {!privateMode && (
              <span
                aria-hidden="true"
                className="mx-0.5 h-5 w-px bg-neutral-200 dark:bg-white/10"
              />
            )}
            <button
              type="button"
              onClick={onToggleDensity}
              aria-label={
                density === 'comfortable'
                  ? 'Switch to compact grid'
                  : 'Switch to larger grid'
              }
              title={
                density === 'comfortable' ? 'Compact grid' : 'Larger grid'
              }
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-sky-500 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              {density === 'comfortable' ? (
                <Squares2X2Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              ) : (
                <ViewColumnsIcon className="h-[18px] w-[18px]" aria-hidden="true" />
              )}
            </button>
          </>
        )}
      </div>
    </nav>
  )
}
