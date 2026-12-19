'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  ArrowsUpDownIcon,
  CheckIcon,
  Squares2X2Icon,
  ViewColumnsIcon,
} from '@heroicons/react/24/outline'
import type { GridDensity } from './PhotoMasonry'

export type GalleryView = 'stream' | 'albums' | 'album'
export type PhotoSort = 'date-desc' | 'date-asc' | 'name-asc' | 'name-desc'

const SORT_OPTIONS: ReadonlyArray<{
  value: PhotoSort
  label: string
  shortLabel: string
  direction: 'asc' | 'desc'
}> = [
  { value: 'date-desc', label: 'Date (Newest first)', shortLabel: 'Date', direction: 'desc' },
  { value: 'date-asc', label: 'Date (Oldest first)', shortLabel: 'Date', direction: 'asc' },
  { value: 'name-asc', label: 'Name (A → Z)', shortLabel: 'Name', direction: 'asc' },
  { value: 'name-desc', label: 'Name (Z → A)', shortLabel: 'Name', direction: 'desc' },
]

interface FloatingGalleryNavProps {
  view: GalleryView
  photoCount: number
  visiblePhotoCount: number
  albumCount: number
  density: GridDensity
  sort: PhotoSort
  privateMode?: boolean
  onSelectStream: () => void
  onSelectAlbums: () => void
  onToggleDensity: () => void
  onChangeSort: (sort: PhotoSort) => void
}

export default function FloatingGalleryNav({
  view,
  photoCount,
  visiblePhotoCount,
  albumCount,
  density,
  sort,
  privateMode = false,
  onSelectStream,
  onSelectAlbums,
  onToggleDensity,
  onChangeSort,
}: FloatingGalleryNavProps) {
  const [sortOpen, setSortOpen] = useState(false)
  const sortMenuRef = useRef<HTMLDivElement | null>(null)

  const showPhotoControls = view !== 'albums' && visiblePhotoCount > 1
  const activeSort = SORT_OPTIONS.find((opt) => opt.value === sort) ?? SORT_OPTIONS[0]

  useEffect(() => {
    if (!sortOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setSortOpen(false)
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [sortOpen])

  if (privateMode && !showPhotoControls) return null

  return (
    <nav
      aria-label="Gallery navigation"
      className="pointer-events-none sticky bottom-[max(18px,env(safe-area-inset-bottom))] z-40 my-6 flex w-full justify-center px-4"
    >
      <div className="photowall-nav-dock pointer-events-auto inline-flex items-center gap-1 rounded-full p-1">
        {!privateMode && (
          <>
            {view === 'album' && (
              <button
                type="button"
                onClick={onSelectAlbums}
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-200/70 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-neutral-900 dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white dark:focus-visible:outline-white"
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
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white ${
                view === 'stream'
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                  : 'text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white'
              }`}
            >
              <span>Photowall</span>
              {photoCount > 0 && (
                <span
                  className={`text-xs tabular-nums ${
                    view === 'stream'
                      ? 'text-neutral-300 dark:text-neutral-600'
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
                className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white ${
                  view === 'albums' || view === 'album'
                    ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                    : 'text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white'
                }`}
              >
                <span>Albums</span>
                <span
                  className={`text-xs tabular-nums ${
                    view === 'albums' || view === 'album'
                      ? 'text-neutral-300 dark:text-neutral-600'
                      : 'text-neutral-400 dark:text-neutral-500'
                  }`}
                >
                  {albumCount}
                </span>
              </Link>
            )}
          </>
        )}

        {showPhotoControls && (
          <>
            {!privateMode && (
              <span
                aria-hidden="true"
                className="mx-0.5 h-5 w-px bg-neutral-300/80 dark:bg-white/15"
              />
            )}
            <div ref={sortMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={sortOpen}
                aria-label={`Sort photos: ${activeSort.label}`}
                title={`Sort: ${activeSort.label}`}
                onClick={() => setSortOpen((open) => !open)}
                className={`inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-neutral-900 sm:px-3 dark:focus-visible:outline-white ${
                  sortOpen
                    ? 'bg-neutral-200/80 text-neutral-950 dark:bg-white/15 dark:text-white'
                    : 'text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white'
                }`}
              >
                <ArrowsUpDownIcon className="h-4 w-4 sm:hidden" aria-hidden="true" />
                <span className="hidden sm:inline">{activeSort.shortLabel}</span>
                {activeSort.direction === 'desc' ? (
                  <ArrowDownIcon className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ArrowUpIcon className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              {sortOpen && (
                <div
                  role="menu"
                  aria-label="Sort photos"
                  className="photowall-nav-dock absolute right-0 bottom-full mb-2.5 w-48 rounded-2xl p-1"
                >
                  {SORT_OPTIONS.map((option) => {
                    const selected = option.value === sort
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        onClick={() => {
                          onChangeSort(option.value)
                          setSortOpen(false)
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white ${
                          selected
                            ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                            : 'text-neutral-700 hover:bg-neutral-200/70 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white'
                        }`}
                      >
                        <span>{option.label}</span>
                        {selected && (
                          <CheckIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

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
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-200/70 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-neutral-900 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white dark:focus-visible:outline-white"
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
