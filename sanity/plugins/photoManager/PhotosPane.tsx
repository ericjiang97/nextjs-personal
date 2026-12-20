'use client'

import React, { useMemo, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Film,
  Globe,
  Link2,
  Lock,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { orderPhotostream } from '../../../lib/photos/publication'
import BulkPhotoInspector from './BulkPhotoInspector'
import { adminMediaUrl } from './api'
import type {
  AdminAlbum,
  AdminCatalog,
  BulkPhotoPatch,
  PhotoCoordinates,
  PhotoExif,
  PhotoRecord,
  UploadQueueItem,
} from './types'

type PhotoFilter = 'all' | 'public' | 'drafts' | 'archived'

interface PhotosPaneProps {
  catalog: AdminCatalog
  selectedId: string | null
  onSelect: (id: string | null) => void
  onUploadFiles: (files: FileList | File[]) => void
  uploadQueue: UploadQueueItem[]
  onClearQueue: () => void
  onUpdatePhoto: (
    id: string,
    patch: {
      caption?: string
      alt?: string
      location?: string
      coordinates?: PhotoCoordinates | null
      tags?: string[]
      capturedDate?: string
      exif?: PhotoExif
      published?: boolean
      archived?: boolean
      downloadable?: boolean
      albumIds?: string[]
    }
  ) => Promise<void>
  onDeletePhoto: (id: string) => Promise<void>
  onBulkUpdatePhotos?: (ids: string[], patch: BulkPhotoPatch) => Promise<void>
  onBulkDeletePhotos?: (ids: string[]) => Promise<void>
  onSaveOrder: (photoIds: string[]) => Promise<void>
  onOpenAlbum: (albumId: string) => void
  busy: boolean
}

function getEffectivePublicAlbumPhotoIds(albums: AdminAlbum[]): Set<string> {
  const ids = new Set<string>()
  for (const album of albums) {
    if (album.published && album.access === 'public') {
      for (const pid of album.photoIds) ids.add(pid)
    }
  }
  return ids
}

export default function PhotosPane({
  catalog,
  selectedId,
  onSelect,
  onUploadFiles,
  uploadQueue,
  onClearQueue,
  onUpdatePhoto,
  onDeletePhoto,
  onBulkUpdatePhotos,
  onBulkDeletePhotos,
  onSaveOrder,
  onOpenAlbum,
  busy,
}: PhotosPaneProps) {
  const [filter, setFilter] = useState<PhotoFilter>('all')
  const [query, setQuery] = useState('')
  const [reorderMode, setReorderMode] = useState(false)
  const [draftOrder, setDraftOrder] = useState<string[]>([])
  const [dragActive, setDragActive] = useState(false)
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null)

  const publicAlbumIds = useMemo(
    () => getEffectivePublicAlbumPhotoIds(catalog.albums),
    [catalog.albums]
  )

  const counts = useMemo(() => {
    let all = 0
    let pub = 0
    let drafts = 0
    let archived = 0
    for (const p of catalog.photos) {
      if (p.archived) {
        archived += 1
        continue
      }
      all += 1
      if (p.published || publicAlbumIds.has(p.id)) pub += 1
      else drafts += 1
    }
    return { all, pub, drafts, archived }
  }, [catalog.photos, publicAlbumIds])

  const publicOrdered = useMemo(() => {
    const pub = catalog.photos.filter(
      (p) => !p.archived && (p.published || publicAlbumIds.has(p.id))
    )
    return orderPhotostream(pub, catalog.photostreamOrder)
  }, [catalog.photos, catalog.photostreamOrder, publicAlbumIds])

  const visiblePhotos = useMemo(() => {
    if (reorderMode) {
      const byId = new Map(publicOrdered.map((p) => [p.id, p]))
      const list = draftOrder
        .map((id) => byId.get(id))
        .filter((p): p is PhotoRecord => Boolean(p))
      const seen = new Set(list.map((p) => p.id))
      for (const p of publicOrdered) {
        if (!seen.has(p.id)) list.push(p)
      }
      return list
    }

    const q = query.trim().toLowerCase()
    const filtered = catalog.photos.filter((p) => {
      const isArchived = Boolean(p.archived)
      const isPublic = !isArchived && (p.published || publicAlbumIds.has(p.id))
      if (filter === 'archived') {
        if (!isArchived) return false
      } else {
        if (isArchived) return false
        if (filter === 'public' && !isPublic) return false
        if (filter === 'drafts' && isPublic) return false
      }
      if (!q) return true
      const haystack = [
        p.caption,
        p.alt,
        p.filename || '',
        p.location || '',
        p.capturedDate,
        p.tags.join(' '),
        p.exif.make || '',
        p.exif.camera || '',
        p.exif.lens || '',
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })

    return [...filtered].sort((a, b) => {
      const ta = Date.parse(a.uploadedAt) || 0
      const tb = Date.parse(b.uploadedAt) || 0
      if (tb !== ta) return tb - ta
      return b.id.localeCompare(a.id)
    })
  }, [catalog.photos, draftOrder, filter, publicAlbumIds, publicOrdered, query, reorderMode])

  const photosById = useMemo(
    () => new Map(catalog.photos.map((p) => [p.id, p])),
    [catalog.photos]
  )

  const selectedPhoto = useMemo(
    () => (selectedId ? photosById.get(selectedId) || null : null),
    [photosById, selectedId]
  )

  const effectiveSelectedIds = useMemo(
    () => selectedIds.filter((id) => photosById.has(id)),
    [photosById, selectedIds]
  )

  const selectedIdSet = useMemo(
    () => new Set(effectiveSelectedIds),
    [effectiveSelectedIds]
  )

  const selectedPhotos = useMemo(
    () =>
      effectiveSelectedIds
        .map((id) => photosById.get(id))
        .filter((p): p is PhotoRecord => Boolean(p)),
    [effectiveSelectedIds, photosById]
  )

  const bulkEnabled = Boolean(onBulkUpdatePhotos)
  const isMultiSelectActive = bulkEnabled && !reorderMode && (selectMode || selectedPhotos.length > 0)

  const allVisibleSelected =
    visiblePhotos.length > 0 && visiblePhotos.every((p) => selectedIdSet.has(p.id))

  const clearMultiSelect = () => {
    setSelectMode(false)
    setSelectedIds([])
    setLastSelectedId(null)
  }

  const toggleSelectMode = () => {
    if (isMultiSelectActive) {
      clearMultiSelect()
    } else {
      setReorderMode(false)
      onSelect(null)
      setSelectMode(true)
    }
  }

  const togglePhotoSelection = (id: string, shiftKey = false) => {
    if (!bulkEnabled || reorderMode) return
    onSelect(null)
    if (shiftKey && lastSelectedId) {
      const anchorIdx = visiblePhotos.findIndex((p) => p.id === lastSelectedId)
      const targetIdx = visiblePhotos.findIndex((p) => p.id === id)
      if (anchorIdx !== -1 && targetIdx !== -1) {
        const [start, end] = anchorIdx < targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx]
        const rangeIds = visiblePhotos.slice(start, end + 1).map((p) => p.id)
        setSelectedIds((prev) => Array.from(new Set([...prev, ...rangeIds])))
        setLastSelectedId(id)
        return
      }
    }
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
    setLastSelectedId(id)
  }

  const handleCardClick = (id: string, e: React.MouseEvent) => {
    if (bulkEnabled && !reorderMode && (isMultiSelectActive || e.shiftKey || e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      togglePhotoSelection(id, e.shiftKey)
      return
    }
    onSelect(id)
  }

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(visiblePhotos.map((p) => p.id))
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)))
    } else {
      const visibleIds = visiblePhotos.map((p) => p.id)
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])))
      if (visibleIds.length > 0) setLastSelectedId(visibleIds[visibleIds.length - 1])
    }
  }

  const enterReorder = () => {
    clearMultiSelect()
    setDraftOrder(publicOrdered.map((p) => p.id))
    setReorderMode(true)
  }

  const moveOrder = (index: number, delta: number) => {
    setDraftOrder((prev) => {
      const base = prev.length ? [...prev] : publicOrdered.map((p) => p.id)
      const nextIdx = index + delta
      if (nextIdx < 0 || nextIdx >= base.length) return base
      const [item] = base.splice(index, 1)
      base.splice(nextIdx, 0, item)
      return base
    })
  }

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!dragActive) setDragActive(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
    setDragActive(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragActive(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files)
    }
  }

  const hasFinishedQueue =
    uploadQueue.length > 0 &&
    uploadQueue.every((item) => item.status === 'done' || item.status === 'error')

  return (
    <div className="pm-body">
      <div
        className="pm-main"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {dragActive && (
          <div className="pm-drop-overlay">
            <Upload size={28} />
            <span>Drop JPEG, PNG, or WebP images to upload as drafts</span>
          </div>
        )}

        <div className="pm-toolbar">
          {reorderMode ? (
            <>
              <div className="pm-row">
                <span className="pm-pill" data-tone="accent">
                  <ArrowUpDown size={12} /> Reordering photostream ({visiblePhotos.length})
                </span>
                <span className="pm-muted">Newer unlisted uploads appear first.</span>
              </div>
              <div className="pm-row">
                <button
                  type="button"
                  className="pm-btn"
                  data-size="sm"
                  disabled={busy || catalog.photostreamOrder.length === 0}
                  onClick={async () => {
                    await onSaveOrder([])
                    setReorderMode(false)
                  }}
                >
                  <RotateCcw size={13} /> Reset to upload date
                </button>
                <button
                  type="button"
                  className="pm-btn"
                  data-size="sm"
                  onClick={() => setReorderMode(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="pm-btn"
                  data-size="sm"
                  data-tone="primary"
                  disabled={busy}
                  onClick={async () => {
                    await onSaveOrder(visiblePhotos.map((p) => p.id))
                    setReorderMode(false)
                  }}
                >
                  <Save size={13} /> Save order
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="pm-filters" role="group" aria-label="Filter photos">
                {(
                  [
                    ['all', `All (${counts.all})`],
                    ['public', `Public (${counts.pub})`],
                    ['drafts', `Drafts (${counts.drafts})`],
                    ['archived', `Archived (${counts.archived})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className="pm-btn"
                    data-size="sm"
                    data-active={filter === key}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="pm-row">
                <div className="pm-search-wrap">
                  <Search size={13} />
                  <input
                    type="search"
                    className="pm-input"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search caption, tag, camera…"
                    aria-label="Search photos"
                  />
                </div>
                {bulkEnabled && (
                  <button
                    type="button"
                    className="pm-btn"
                    data-size="sm"
                    data-active={isMultiSelectActive || undefined}
                    disabled={catalog.photos.length === 0}
                    onClick={toggleSelectMode}
                    title="Select multiple photos for bulk editing"
                  >
                    <CheckSquare size={13} /> Select
                  </button>
                )}
                <button
                  type="button"
                  className="pm-btn"
                  data-size="sm"
                  disabled={publicOrdered.length < 2}
                  onClick={enterReorder}
                  title="Arrange public photostream order"
                >
                  <ArrowUpDown size={13} /> Reorder
                </button>
              </div>
            </>
          )}
        </div>

        {isMultiSelectActive && (
          <div className="pm-bulk-bar" role="region" aria-label="Bulk selection">
            <div className="pm-row">
              <span className="pm-pill" data-tone="accent">
                {selectedPhotos.length} selected
              </span>
              <span className="pm-muted">
                {selectedPhotos.length === 0
                  ? 'Click photos to select (Shift+click for a range).'
                  : 'Use the Bulk edit panel to update selected photos.'}
              </span>
            </div>
            <div className="pm-row">
              <button
                type="button"
                className="pm-btn"
                data-size="sm"
                disabled={visiblePhotos.length === 0}
                onClick={toggleSelectAllVisible}
              >
                {allVisibleSelected
                  ? 'Deselect visible'
                  : `Select all (${visiblePhotos.length})`}
              </button>
              {selectedPhotos.length > 0 && (
                <button
                  type="button"
                  className="pm-btn"
                  data-size="sm"
                  onClick={() => {
                    setSelectedIds([])
                    setLastSelectedId(null)
                  }}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                className="pm-btn"
                data-size="sm"
                onClick={clearMultiSelect}
              >
                Done
              </button>
            </div>
          </div>
        )}

        {uploadQueue.length > 0 && (
          <div className="pm-queue" aria-live="polite">
            <div className="pm-row-between">
              <strong style={{ fontSize: 12 }}>Uploads ({uploadQueue.length})</strong>
              {hasFinishedQueue && (
                <button
                  type="button"
                  className="pm-btn"
                  data-size="sm"
                  onClick={onClearQueue}
                >
                  Dismiss
                </button>
              )}
            </div>
            {uploadQueue.map((item) => (
              <div key={item.key} className="pm-queue-row">
                <span className="pm-queue-name">{item.filename}</span>
                {item.status === 'queued' && <span className="pm-muted">Queued</span>}
                {item.status === 'uploading' && (
                  <span className="pm-muted">
                    Uploading{item.progress !== undefined ? ` ${item.progress}%` : '…'}
                  </span>
                )}
                {item.status === 'processing' && (
                  <span className="pm-muted">Generating sizes &amp; EXIF…</span>
                )}
                {item.status === 'done' && (
                  <span className="pm-pill" data-tone="success">
                    Added as draft
                  </span>
                )}
                {item.status === 'error' && (
                  <span className="pm-pill" data-tone="danger" title={item.error}>
                    {item.error || 'Failed'}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="pm-scroll">
          {visiblePhotos.length === 0 ? (
            <div className="pm-empty">
              <Upload size={22} />
              <div>
                {catalog.photos.length === 0
                  ? 'No photos in the working catalog yet.'
                  : 'No photos match this filter.'}
              </div>
              <div className="pm-muted">
                Drop JPEG, PNG, or WebP files here (up to 30 MiB). Videos can be ingested via{' '}
                <code>npm run photos -- ingest</code>.
              </div>
            </div>
          ) : (
            <div
              className="pm-grid"
              data-selecting={isMultiSelectActive || undefined}
            >
              {visiblePhotos.map((photo, idx) => {
                const viaAlbum =
                  !photo.archived && !photo.published && publicAlbumIds.has(photo.id)
                const isMultiSelected = selectedIdSet.has(photo.id)
                const isSelected = isMultiSelectActive
                  ? isMultiSelected
                  : photo.id === selectedId
                const label = photo.caption || photo.filename || photo.id.slice(0, 8)
                return (
                  <div
                    key={photo.id}
                    className="pm-card"
                    data-selected={isSelected}
                  >
                    {bulkEnabled && !reorderMode && (
                      <label
                        className="pm-card-select"
                        data-checked={isMultiSelected || undefined}
                        title={isMultiSelected ? 'Deselect photo' : 'Select photo'}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="pm-checkbox">
                          <input
                            type="checkbox"
                            checked={isMultiSelected}
                            aria-label={`Select ${label}`}
                            onChange={(e) =>
                              togglePhotoSelection(
                                photo.id,
                                Boolean((e.nativeEvent as MouseEvent).shiftKey)
                              )
                            }
                          />
                          <span className="pm-checkbox-box" aria-hidden="true">
                            <Check size={12} strokeWidth={3} />
                          </span>
                        </span>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleCardClick(photo.id, e)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        textAlign: 'left',
                        color: 'inherit',
                        cursor: 'pointer',
                        width: '100%',
                      }}
                    >
                      <div className="pm-card-thumb">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={adminMediaUrl(photo.id, '640.jpg')}
                          alt={photo.alt || photo.caption || photo.filename || 'Photo'}
                          loading="lazy"
                        />
                        <div className="pm-card-badges">
                          {photo.archived ? (
                            <span className="pm-badge-chip" data-tone="archived">
                              Archived
                            </span>
                          ) : photo.published ? (
                            <span className="pm-badge-chip" data-tone="public">
                              Public
                            </span>
                          ) : viaAlbum ? (
                            <span className="pm-badge-chip" data-tone="album">
                              Via album
                            </span>
                          ) : (
                            <span className="pm-badge-chip" data-tone="draft">
                              Draft
                            </span>
                          )}
                          {photo.kind === 'video' && (
                            <span className="pm-badge-chip">
                              <Film size={10} /> Video
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="pm-card-meta">
                        <div className="pm-card-title">{label}</div>
                        <div className="pm-card-sub">
                          <span>{photo.capturedDate || 'Undated'}</span>
                          <span>
                            {photo.width}×{photo.height}
                          </span>
                        </div>
                      </div>
                    </button>
                    {reorderMode && (
                      <div className="pm-card-reorder">
                        <span>#{idx + 1}</span>
                        <div className="pm-row" style={{ gap: 2 }}>
                          <button
                            type="button"
                            className="pm-btn"
                            data-size="icon"
                            disabled={idx === 0}
                            onClick={() => moveOrder(idx, -1)}
                            aria-label="Move earlier"
                          >
                            <ArrowLeft size={12} />
                          </button>
                          <button
                            type="button"
                            className="pm-btn"
                            data-size="icon"
                            disabled={idx === visiblePhotos.length - 1}
                            onClick={() => moveOrder(idx, 1)}
                            aria-label="Move later"
                          >
                            <ArrowRight size={12} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {isMultiSelectActive && selectedPhotos.length > 0 && onBulkUpdatePhotos ? (
        <BulkPhotoInspector
          key={`bulk:${catalog.revision}`}
          photos={selectedPhotos}
          albums={catalog.albums}
          busy={busy}
          onClose={clearMultiSelect}
          onApply={(patch) => onBulkUpdatePhotos(effectiveSelectedIds, patch)}
          onDelete={
            onBulkDeletePhotos
              ? async () => {
                  await onBulkDeletePhotos(effectiveSelectedIds)
                  clearMultiSelect()
                }
              : undefined
          }
        />
      ) : (
        !isMultiSelectActive &&
        selectedPhoto && (
          <PhotoInspector
            key={`${selectedPhoto.id}:${catalog.revision}`}
            photo={selectedPhoto}
            albums={catalog.albums}
            viaPublicAlbum={
              !selectedPhoto.archived &&
              !selectedPhoto.published &&
              publicAlbumIds.has(selectedPhoto.id)
            }
            busy={busy}
            onClose={() => onSelect(null)}
            onSave={(patch) => onUpdatePhoto(selectedPhoto.id, patch)}
            onDelete={() => onDeletePhoto(selectedPhoto.id)}
            onOpenAlbum={onOpenAlbum}
          />
        )
      )}
    </div>
  )
}

interface PhotoInspectorProps {
  photo: PhotoRecord
  albums: AdminAlbum[]
  viaPublicAlbum: boolean
  busy: boolean
  onClose: () => void
  onSave: (patch: {
    caption?: string
    alt?: string
    location?: string
    coordinates?: PhotoCoordinates | null
    tags?: string[]
    capturedDate?: string
    exif?: PhotoExif
    published?: boolean
    archived?: boolean
    downloadable?: boolean
    albumIds?: string[]
  }) => Promise<void>
  onDelete: () => Promise<void>
  onOpenAlbum: (albumId: string) => void
}

function PhotoInspector({
  photo,
  albums,
  viaPublicAlbum,
  busy,
  onClose,
  onSave,
  onDelete,
  onOpenAlbum,
}: PhotoInspectorProps) {
  const initialAlbumIds = useMemo(
    () => albums.filter((a) => a.photoIds.includes(photo.id)).map((a) => a.id),
    [albums, photo.id]
  )

  const [caption, setCaption] = useState(photo.caption)
  const [alt, setAlt] = useState(photo.alt)
  const [location, setLocation] = useState(photo.location || '')
  const [latText, setLatText] = useState(
    photo.coordinates ? String(photo.coordinates.lat) : ''
  )
  const [lngText, setLngText] = useState(
    photo.coordinates ? String(photo.coordinates.lng) : ''
  )
  const [coordsError, setCoordsError] = useState<string | null>(null)
  const [capturedDate, setCapturedDate] = useState(photo.capturedDate || '')
  const [tagsText, setTagsText] = useState(photo.tags.join(', '))
  const [downloadable, setDownloadable] = useState(Boolean(photo.downloadable))
  const [albumIds, setAlbumIds] = useState<string[]>(initialAlbumIds)
  const [exifOpen, setExifOpen] = useState(false)
  const [exif, setExif] = useState<PhotoExif>({ ...photo.exif })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saving, setSaving] = useState(false)

  const parsedTags = useMemo(
    () =>
      tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    [tagsText]
  )

  const initialLat = photo.coordinates ? String(photo.coordinates.lat) : ''
  const initialLng = photo.coordinates ? String(photo.coordinates.lng) : ''

  const isDirty = useMemo(() => {
    if (caption.trim() !== photo.caption) return true
    if (alt.trim() !== photo.alt) return true
    if (location.trim() !== (photo.location || '')) return true
    if (latText.trim() !== initialLat) return true
    if (lngText.trim() !== initialLng) return true
    if (capturedDate.trim() !== (photo.capturedDate || '')) return true
    if (parsedTags.join('|') !== photo.tags.join('|')) return true
    if (downloadable !== Boolean(photo.downloadable)) return true
    if ([...albumIds].sort().join('|') !== [...initialAlbumIds].sort().join('|')) {
      return true
    }
    const keys: Array<keyof PhotoExif> = [
      'make',
      'camera',
      'lens',
      'iso',
      'shutter',
      'aperture',
      'focalLength',
    ]
    return keys.some((k) => (exif[k] || '').trim() !== (photo.exif[k] || ''))
  }, [
    albumIds,
    alt,
    caption,
    capturedDate,
    downloadable,
    exif,
    initialAlbumIds,
    initialLat,
    initialLng,
    latText,
    lngText,
    location,
    parsedTags,
    photo,
  ])

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!isDirty || saving) return
    const latTrim = latText.trim()
    const lngTrim = lngText.trim()
    let coordinatesPatch: PhotoCoordinates | null | undefined
    if (latTrim !== initialLat || lngTrim !== initialLng) {
      if (!latTrim && !lngTrim) {
        coordinatesPatch = null
      } else if (!latTrim || !lngTrim) {
        setCoordsError('Enter both latitude and longitude, or clear both.')
        return
      } else {
        const lat = Number(latTrim)
        const lng = Number(lngTrim)
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          lat < -90 ||
          lat > 90 ||
          lng < -180 ||
          lng > 180 ||
          (lat === 0 && lng === 0)
        ) {
          setCoordsError('Enter valid lat (-90 to 90) and lng (-180 to 180).')
          return
        }
        coordinatesPatch = { lat, lng }
      }
    }
    setCoordsError(null)
    setSaving(true)
    try {
      await onSave({
        caption: caption.trim(),
        alt: alt.trim(),
        location: location.trim(),
        ...(coordinatesPatch !== undefined ? { coordinates: coordinatesPatch } : {}),
        capturedDate: capturedDate.trim(),
        tags: parsedTags,
        exif,
        downloadable,
        albumIds,
      })
    } finally {
      setSaving(false)
    }
  }

  const toggleAlbum = (id: string) => {
    setAlbumIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  return (
    <aside className="pm-inspector" aria-label="Photo details">
      <div className="pm-inspector-head">
        <div className="pm-row" style={{ minWidth: 0 }}>
          <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Details
          </strong>
          {photo.archived ? (
            <span className="pm-pill" data-tone="muted">
              Archived
            </span>
          ) : photo.published ? (
            <span className="pm-pill" data-tone="success">
              Public
            </span>
          ) : viaPublicAlbum ? (
            <span className="pm-pill" data-tone="accent">
              Public via album
            </span>
          ) : (
            <span className="pm-pill" data-tone="warn">
              Draft
            </span>
          )}
        </div>
        <button
          type="button"
          className="pm-btn"
          data-size="icon"
          onClick={onClose}
          aria-label="Close details"
        >
          <X size={14} />
        </button>
      </div>

      <form className="pm-inspector-body" onSubmit={handleSave}>
        <div className="pm-preview-box">
          {photo.kind === 'video' ? (
            <video
              controls
              preload="metadata"
              poster={adminMediaUrl(photo.id, '1280.jpg')}
              src={adminMediaUrl(photo.id, 'video.mp4')}
            />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={adminMediaUrl(photo.id, '1280.jpg')}
              alt={photo.alt || photo.caption || photo.filename || 'Selected photo'}
            />
          )}
        </div>

        <div className="pm-row" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="pm-btn"
            data-size="sm"
            data-tone={photo.published ? undefined : 'positive'}
            disabled={busy || saving || Boolean(photo.archived)}
            onClick={() => onSave({ published: !photo.published })}
          >
            {photo.published ? (
              <>
                <EyeOff size={13} /> Unpublish
              </>
            ) : (
              <>
                <Eye size={13} /> Publish in stream
              </>
            )}
          </button>
          <button
            type="button"
            className="pm-btn"
            data-size="sm"
            disabled={busy || saving}
            onClick={() => onSave({ archived: !photo.archived })}
          >
            {photo.archived ? (
              <>
                <ArchiveRestore size={13} /> Restore
              </>
            ) : (
              <>
                <Archive size={13} /> Archive
              </>
            )}
          </button>
        </div>

        {viaPublicAlbum && (
          <div className="pm-muted">
            Visible publicly because it belongs to a published public album.
          </div>
        )}

        <div className="pm-field">
          <span className="pm-label">Downloads</span>
          <label
            className="pm-check-item"
            data-checked={downloadable}
            data-disabled={busy || saving || undefined}
            style={{ justifyContent: 'flex-start' }}
          >
            <span className="pm-checkbox">
              <input
                type="checkbox"
                checked={downloadable}
                disabled={busy || saving}
                onChange={(e) => setDownloadable(e.target.checked)}
              />
              <span className="pm-checkbox-box" aria-hidden="true">
                <Check size={12} strokeWidth={3} />
              </span>
            </span>
            <span>Allow download</span>
          </label>
          <span className="pm-muted" style={{ fontSize: 11 }}>
            Off by default. Shows the download button and right-click menu when enabled.
          </span>
        </div>

        <label className="pm-field">
          <span className="pm-label">Caption</span>
          <textarea
            className="pm-textarea"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Short caption shown in lightbox and feeds"
          />
        </label>

        <label className="pm-field">
          <span className="pm-label">Alt text</span>
          <input
            type="text"
            className="pm-input"
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
            placeholder="Describe the image for screen readers"
          />
        </label>

        <div className="pm-grid-2">
          <label className="pm-field">
            <span className="pm-label">Captured date</span>
            <input
              type="date"
              className="pm-input"
              value={capturedDate}
              onChange={(e) => setCapturedDate(e.target.value)}
            />
          </label>
          <label className="pm-field">
            <span className="pm-label">Location</span>
            <input
              type="text"
              className="pm-input"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="City, Country"
            />
          </label>
        </div>

        <div className="pm-field">
          <div className="pm-row-between">
            <span className="pm-label">Coordinates (approx. ~1 km)</span>
            {(latText || lngText) && (
              <button
                type="button"
                className="pm-btn"
                data-size="sm"
                style={{ padding: '1px 6px', fontSize: 11 }}
                onClick={() => {
                  setLatText('')
                  setLngText('')
                  setCoordsError(null)
                }}
              >
                Clear
              </button>
            )}
          </div>
          <div className="pm-grid-2">
            <input
              type="number"
              step="any"
              min={-90}
              max={90}
              className="pm-input"
              value={latText}
              onChange={(e) => {
                setLatText(e.target.value)
                if (coordsError) setCoordsError(null)
              }}
              placeholder="Latitude"
              aria-label="Latitude"
            />
            <input
              type="number"
              step="any"
              min={-180}
              max={180}
              className="pm-input"
              value={lngText}
              onChange={(e) => {
                setLngText(e.target.value)
                if (coordsError) setCoordsError(null)
              }}
              placeholder="Longitude"
              aria-label="Longitude"
            />
          </div>
          {coordsError ? (
            <span className="pm-muted" style={{ color: 'var(--pm-danger)', fontSize: 11 }}>
              {coordsError}
            </span>
          ) : (
            <span className="pm-muted" style={{ fontSize: 11 }}>
              Rounded to 2 decimals on save; never embedded in downloaded JPEGs.
            </span>
          )}
        </div>

        <label className="pm-field">
          <span className="pm-label">Tags (comma-separated)</span>
          <input
            type="text"
            className="pm-input"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="japan, travel, film"
          />
        </label>

        <div className="pm-section">
          <span className="pm-label">Albums</span>
          {albums.length === 0 ? (
            <span className="pm-muted">No albums yet.</span>
          ) : (
            <div className="pm-check-list">
              {albums.map((album) => {
                const checked = albumIds.includes(album.id)
                return (
                  <label
                    key={album.id}
                    className="pm-check-item"
                    data-checked={checked}
                    data-disabled={busy || saving || undefined}
                  >
                    <span className="pm-row" style={{ minWidth: 0 }}>
                      <span className="pm-checkbox">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy || saving}
                          onChange={() => toggleAlbum(album.id)}
                        />
                        <span className="pm-checkbox-box" aria-hidden="true">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      </span>
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {album.title}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="pm-btn"
                      data-size="sm"
                      style={{ padding: '2px 5px', border: 'none' }}
                      onClick={(e) => {
                        e.preventDefault()
                        onOpenAlbum(album.id)
                      }}
                      title={`Open ${album.title}`}
                    >
                      {album.access === 'public' ? (
                        <Globe size={12} />
                      ) : album.access === 'link' ? (
                        <Link2 size={12} />
                      ) : (
                        <Lock size={12} />
                      )}
                    </button>
                  </label>
                )
              })}
            </div>
          )}
        </div>

        <div className="pm-section">
          <button
            type="button"
            className="pm-row-between"
            style={{
              border: 'none',
              background: 'transparent',
              padding: 0,
              color: 'inherit',
              cursor: 'pointer',
              width: '100%',
            }}
            onClick={() => setExifOpen((v) => !v)}
          >
            <span className="pm-label">Camera / EXIF metadata</span>
            {exifOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {exifOpen && (
            <div className="pm-grid-2">
              {(
                [
                  ['make', 'Make', 'Sony'],
                  ['camera', 'Camera', 'ILCE-7C'],
                  ['lens', 'Lens', 'FE 20-70mm F4 G'],
                  ['focalLength', 'Focal length', '35mm'],
                  ['aperture', 'Aperture', 'f/2.8'],
                  ['shutter', 'Shutter', '1/250s'],
                  ['iso', 'ISO', '400'],
                ] as const
              ).map(([key, label, placeholder]) => (
                <label
                  key={key}
                  className="pm-field"
                  style={key === 'lens' ? { gridColumn: '1 / -1' } : undefined}
                >
                  <span className="pm-label">{label}</span>
                  <input
                    type="text"
                    className="pm-input"
                    value={exif[key] || ''}
                    placeholder={placeholder}
                    onChange={(e) => setExif((prev) => ({ ...prev, [key]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="pm-section">
          <div className="pm-muted">
            <div>
              {photo.filename || photo.id} · {photo.width}×{photo.height}
            </div>
            <div className="pm-mono" style={{ fontSize: 10.5 }}>
              ID: {photo.id}
            </div>
          </div>
        </div>
      </form>

      <div className="pm-inspector-foot">
        {confirmDelete ? (
          <div className="pm-row">
            <button
              type="button"
              className="pm-btn"
              data-size="sm"
              data-tone="danger"
              disabled={busy || saving}
              onClick={onDelete}
            >
              Confirm delete
            </button>
            <button
              type="button"
              className="pm-btn"
              data-size="sm"
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="pm-btn"
            data-size="sm"
            data-tone="ghost-danger"
            disabled={busy || saving}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 size={13} /> Delete
          </button>
        )}

        <button
          type="button"
          className="pm-btn"
          data-tone="primary"
          disabled={!isDirty || busy || saving}
          onClick={() => handleSave()}
        >
          <Save size={13} /> {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </aside>
  )
}
