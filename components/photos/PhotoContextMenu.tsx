'use client'

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDownTrayIcon,
  ArrowsPointingOutIcon,
  CheckIcon,
  InformationCircleIcon,
  LinkIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
} from '@heroicons/react/24/outline'
import { buildDownloadFilename, getDownloadUrl } from '../../lib/photos/format'
import type { PublishedPhoto } from '../../lib/photos/types'

export interface PhotoContextMenuProps {
  photo: PublishedPhoto
  x: number
  y: number
  surface: 'gallery' | 'lightbox'
  /** Optional relative path to copy (omitted in private albums). */
  sharePath?: string
  /** Provided when invoked from the masonry grid or an album cover. */
  onOpen?: () => void
  openLabel?: string
  /** Provided when invoked from the lightbox for zoomable images. */
  zoomed?: boolean
  onToggleZoom?: () => void
  /** Provided when invoked from the lightbox when metadata details exist. */
  infoOpen?: boolean
  onToggleInfo?: () => void
  onClose: () => void
}

export default function PhotoContextMenu({
  photo,
  x,
  y,
  surface,
  sharePath,
  onOpen,
  openLabel,
  zoomed = false,
  onToggleZoom,
  infoOpen = false,
  onToggleInfo,
  onClose,
}: PhotoContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<number | null>(null)
  const [copied, setCopied] = useState(false)

  const isVideo = photo.kind === 'video'
  const isLightSurface = surface === 'gallery'

  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const pad = 8
    const rect = el.getBoundingClientRect()
    const left =
      x + rect.width + pad <= window.innerWidth
        ? Math.max(pad, x)
        : x - rect.width >= pad
          ? x - rect.width
          : Math.max(pad, window.innerWidth - rect.width - pad)
    const top =
      y + rect.height + pad <= window.innerHeight
        ? Math.max(pad, y)
        : y - rect.height >= pad
          ? y - rect.height
          : Math.max(pad, window.innerHeight - rect.height - pad)
    el.style.left = `${left}px`
    el.style.top = `${top}px`
  }, [x, y])

  useEffect(() => {
    const el = menuRef.current
    const getItems = () =>
      el
        ? Array.from(el.querySelectorAll<HTMLElement>('[role="menuitem"]'))
        : []

    getItems()[0]?.focus({ preventScroll: true })

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key === 'Tab') {
        onClose()
        return
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      const items = getItems()
      if (items.length === 0) return
      const current = items.indexOf(document.activeElement as HTMLElement)
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        e.stopPropagation()
        items[(current + 1) % items.length]?.focus()
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        items[(current - 1 + items.length) % items.length]?.focus()
      } else if (e.key === 'Home') {
        e.preventDefault()
        e.stopPropagation()
        items[0]?.focus()
      } else if (e.key === 'End') {
        e.preventDefault()
        e.stopPropagation()
        items[items.length - 1]?.focus()
      }
    }

    const dismiss = () => onClose()

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', dismiss, { capture: true, passive: true })
    window.addEventListener('resize', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('blur', dismiss)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [onClose])

  if (!photo.downloadable) return null

  const itemClass = isLightSurface
    ? 'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium text-neutral-800 transition-colors hover:bg-neutral-200/75 hover:text-neutral-950 focus-visible:bg-neutral-200/75 focus-visible:outline-none dark:text-neutral-200 dark:hover:bg-white/10 dark:hover:text-white dark:focus-visible:bg-white/10'
    : 'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium text-neutral-100 transition-colors hover:bg-white/12 hover:text-white focus-visible:bg-white/12 focus-visible:outline-none'

  const mutedClass = isLightSurface
    ? 'text-[10px] font-semibold tracking-wider text-neutral-400 uppercase dark:text-neutral-500'
    : 'text-[10px] font-semibold tracking-wider text-neutral-400 uppercase'

  const dividerClass = isLightSurface
    ? 'my-1 h-px bg-neutral-200/80 dark:bg-white/10'
    : 'my-1 h-px bg-white/12'

  const handleCopyLink = async () => {
    if (!sharePath) return
    try {
      const url = new URL(sharePath, window.location.origin).toString()
      await navigator.clipboard.writeText(url)
      setCopied(true)
      timerRef.current = window.setTimeout(onClose, 550)
    } catch {
      onClose()
    }
  }

  return (
    <>
      <div
        aria-hidden="true"
        className="fixed inset-0 z-[119]"
        onClick={(e) => {
          e.stopPropagation()
          onClose()
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          onClose()
        }}
      />
      <div
        ref={menuRef}
        role="menu"
        aria-label={isVideo ? 'Video actions' : 'Photograph actions'}
        style={{ left: 0, top: 0 }}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
        className={`photowall-context-menu fixed z-[120] w-[224px] rounded-2xl p-1 font-sans antialiased ${
          isLightSurface ? 'photowall-nav-dock' : 'photowall-context-menu-dark'
        }`}
      >
        {photo.caption && (
          <>
            <div
              className={`truncate px-3 py-1.5 text-[11px] font-medium ${
                isLightSurface
                  ? 'text-neutral-500 dark:text-neutral-400'
                  : 'text-neutral-400'
              }`}
              title={photo.caption}
            >
              {photo.caption}
            </div>
            <div className={dividerClass} role="separator" />
          </>
        )}

        <a
          role="menuitem"
          href={getDownloadUrl(photo)}
          download={buildDownloadFilename(photo)}
          onClick={() => {
            // Defer unmount so browsers complete the native download navigation.
            timerRef.current = window.setTimeout(onClose, 0)
          }}
          className={itemClass}
        >
          <span className="inline-flex min-w-0 items-center gap-2.5">
            <ArrowDownTrayIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {isVideo ? 'Download video' : 'Download photo'}
            </span>
          </span>
          <span className={mutedClass}>{isVideo ? 'MP4' : 'JPEG'}</span>
        </a>

        {onOpen && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose()
              onOpen()
            }}
            className={itemClass}
          >
            <span className="inline-flex min-w-0 items-center gap-2.5">
              <ArrowsPointingOutIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {openLabel ?? (isVideo ? 'Play video' : 'View full size')}
              </span>
            </span>
          </button>
        )}

        {onToggleZoom && !isVideo && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose()
              onToggleZoom()
            }}
            className={itemClass}
          >
            <span className="inline-flex min-w-0 items-center gap-2.5">
              {zoomed ? (
                <MagnifyingGlassMinusIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <MagnifyingGlassPlusIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{zoomed ? 'Zoom out' : 'Zoom in'}</span>
            </span>
          </button>
        )}

        {onToggleInfo && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose()
              onToggleInfo()
            }}
            className={itemClass}
          >
            <span className="inline-flex min-w-0 items-center gap-2.5">
              <InformationCircleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {infoOpen ? 'Hide info' : 'Photo info'}
              </span>
            </span>
          </button>
        )}

        {sharePath && (
          <>
            <div className={dividerClass} role="separator" />
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleCopyLink()}
              className={itemClass}
            >
              <span className="inline-flex min-w-0 items-center gap-2.5">
                {copied ? (
                  <CheckIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <LinkIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{copied ? 'Copied link' : 'Copy link'}</span>
              </span>
            </button>
          </>
        )}
      </div>
    </>
  )
}
