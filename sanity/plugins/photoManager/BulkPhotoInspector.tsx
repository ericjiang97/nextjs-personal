'use client'

import React, { useMemo, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Globe,
  Link2,
  Lock,
  Minus,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { adminMediaUrl } from './api'
import type {
  AdminAlbum,
  BulkExifPatch,
  BulkPhotoPatch,
  PhotoExif,
  PhotoRecord,
} from './types'

type FieldAction = 'keep' | 'set' | 'clear'
type DownloadAction = 'keep' | 'allow' | 'disallow'
type TagAction = 'keep' | 'add' | 'remove' | 'replace' | 'clear'
type AlbumAction = 'add' | 'remove'

const EXIF_FIELDS: ReadonlyArray<readonly [keyof PhotoExif, string, string]> = [
  ['make', 'Make', 'Sony'],
  ['camera', 'Camera', 'ILCE-7C'],
  ['lens', 'Lens', 'FE 20-70mm F4 G'],
  ['focalLength', 'Focal length', '35mm'],
  ['aperture', 'Aperture', 'f/2.8'],
  ['shutter', 'Shutter', '1/250s'],
  ['iso', 'ISO', '400'],
]

export interface BulkPhotoInspectorProps {
  photos: PhotoRecord[]
  albums: AdminAlbum[]
  busy: boolean
  onClose: () => void
  onApply: (patch: BulkPhotoPatch) => Promise<void>
  onDelete?: () => Promise<void>
}

function summarizeTextValues(values: string[]): string {
  const unique = Array.from(new Set(values))
  if (unique.length === 1) {
    return unique[0] ? `All: ${unique[0]}` : 'All empty'
  }
  return 'Mixed'
}

export default function BulkPhotoInspector({
  photos,
  albums,
  busy,
  onClose,
  onApply,
  onDelete,
}: BulkPhotoInspectorProps) {
  const [downloadAction, setDownloadAction] = useState<DownloadAction>('keep')
  const [albumActions, setAlbumActions] = useState<Record<string, AlbumAction>>({})

  const [tagAction, setTagAction] = useState<TagAction>('keep')
  const [tagsText, setTagsText] = useState('')

  const [locationAction, setLocationAction] = useState<FieldAction>('keep')
  const [locationValue, setLocationValue] = useState('')

  const [dateAction, setDateAction] = useState<FieldAction>('keep')
  const [dateValue, setDateValue] = useState('')

  const [coordsAction, setCoordsAction] = useState<FieldAction>('keep')
  const [latText, setLatText] = useState('')
  const [lngText, setLngText] = useState('')

  const [captionAction, setCaptionAction] = useState<FieldAction>('keep')
  const [captionValue, setCaptionValue] = useState('')

  const [altAction, setAltAction] = useState<FieldAction>('keep')
  const [altValue, setAltValue] = useState('')

  const [exifOpen, setExifOpen] = useState(false)
  const [exifValues, setExifValues] = useState<Partial<Record<keyof PhotoExif, string>>>({})
  const [exifClear, setExifClear] = useState<Partial<Record<keyof PhotoExif, boolean>>>({})

  const [validationError, setValidationError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saving, setSaving] = useState(false)

  const count = photos.length
  const selectedIdSet = useMemo(() => new Set(photos.map((p) => p.id)), [photos])

  const stats = useMemo(() => {
    let published = 0
    let draft = 0
    let archived = 0
    let downloadable = 0
    const tagSet = new Map<string, string>()
    for (const p of photos) {
      if (p.archived) archived += 1
      else if (p.published) published += 1
      else draft += 1
      if (p.downloadable) downloadable += 1
      for (const t of p.tags) {
        const key = t.toLowerCase()
        if (!tagSet.has(key)) tagSet.set(key, t)
      }
    }
    return {
      published,
      draft,
      archived,
      downloadable,
      existingTags: Array.from(tagSet.values()),
    }
  }, [photos])

  const albumMemberCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const album of albums) {
      let n = 0
      for (const pid of album.photoIds) {
        if (selectedIdSet.has(pid)) n += 1
      }
      map.set(album.id, n)
    }
    return map
  }, [albums, selectedIdSet])

  const sharedExifPlaceholders = useMemo(() => {
    const out: Partial<Record<keyof PhotoExif, string>> = {}
    for (const [key, , fallback] of EXIF_FIELDS) {
      const vals = Array.from(new Set(photos.map((p) => p.exif[key] || '')))
      if (vals.length === 1 && vals[0]) out[key] = vals[0]
      else if (vals.length > 1) out[key] = 'Mixed values'
      else out[key] = fallback
    }
    return out
  }, [photos])

  const parsedTags = useMemo(
    () =>
      tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    [tagsText]
  )

  const effectiveAlbumChanges = useMemo(() => {
    const addAlbumIds: string[] = []
    const removeAlbumIds: string[] = []
    for (const album of albums) {
      const action = albumActions[album.id]
      const memberCount = albumMemberCounts.get(album.id) || 0
      if (action === 'add' && memberCount < count) addAlbumIds.push(album.id)
      else if (action === 'remove' && memberCount > 0) removeAlbumIds.push(album.id)
    }
    return { addAlbumIds, removeAlbumIds }
  }, [albumActions, albumMemberCounts, albums, count])

  const stagedExifPatch = useMemo(() => {
    const patch: BulkExifPatch = {}
    let hasAny = false
    for (const [key] of EXIF_FIELDS) {
      if (exifClear[key]) {
        patch[key] = null
        hasAny = true
      } else {
        const trimmed = (exifValues[key] || '').trim()
        if (trimmed) {
          patch[key] = trimmed
          hasAny = true
        }
      }
    }
    return hasAny ? patch : null
  }, [exifClear, exifValues])

  const hasStagedChanges = useMemo(() => {
    if (downloadAction !== 'keep') return true
    if (
      effectiveAlbumChanges.addAlbumIds.length > 0 ||
      effectiveAlbumChanges.removeAlbumIds.length > 0
    ) {
      return true
    }
    if (tagAction === 'clear' || tagAction === 'replace') return true
    if ((tagAction === 'add' || tagAction === 'remove') && parsedTags.length > 0) {
      return true
    }
    if (locationAction !== 'keep') return true
    if (dateAction !== 'keep') return true
    if (coordsAction !== 'keep') return true
    if (captionAction !== 'keep') return true
    if (altAction !== 'keep') return true
    if (stagedExifPatch !== null) return true
    return false
  }, [
    altAction,
    captionAction,
    coordsAction,
    dateAction,
    downloadAction,
    effectiveAlbumChanges,
    locationAction,
    parsedTags.length,
    stagedExifPatch,
    tagAction,
  ])

  const toggleAlbumAction = (albumId: string, action: AlbumAction) => {
    setAlbumActions((prev) => {
      const next = { ...prev }
      if (next[albumId] === action) delete next[albumId]
      else next[albumId] = action
      return next
    })
  }

  const runQuickAction = async (patch: BulkPhotoPatch) => {
    if (busy || saving) return
    setSaving(true)
    try {
      await onApply(patch)
    } finally {
      setSaving(false)
    }
  }

  const handleApply = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!hasStagedChanges || busy || saving) return

    const patch: BulkPhotoPatch = {}

    if (downloadAction === 'allow') patch.downloadable = true
    else if (downloadAction === 'disallow') patch.downloadable = false

    if (effectiveAlbumChanges.addAlbumIds.length > 0) {
      patch.addAlbumIds = effectiveAlbumChanges.addAlbumIds
    }
    if (effectiveAlbumChanges.removeAlbumIds.length > 0) {
      patch.removeAlbumIds = effectiveAlbumChanges.removeAlbumIds
    }

    if (tagAction === 'add') {
      if (parsedTags.length === 0) {
        setValidationError('Enter at least one tag to add.')
        return
      }
      patch.addTags = parsedTags
    } else if (tagAction === 'remove') {
      if (parsedTags.length === 0) {
        setValidationError('Enter at least one tag to remove.')
        return
      }
      patch.removeTags = parsedTags
    } else if (tagAction === 'replace') {
      patch.tags = parsedTags
    } else if (tagAction === 'clear') {
      patch.tags = []
    }

    if (locationAction === 'clear') {
      patch.location = null
    } else if (locationAction === 'set') {
      const trimmed = locationValue.trim()
      if (!trimmed) {
        setValidationError('Enter a location value, or choose Clear.')
        return
      }
      patch.location = trimmed
    }

    if (dateAction === 'clear') {
      patch.capturedDate = null
    } else if (dateAction === 'set') {
      const trimmed = dateValue.trim()
      if (!trimmed) {
        setValidationError('Choose a captured date, or choose Clear.')
        return
      }
      patch.capturedDate = trimmed
    }

    if (coordsAction === 'clear') {
      patch.coordinates = null
    } else if (coordsAction === 'set') {
      const latTrim = latText.trim()
      const lngTrim = lngText.trim()
      if (!latTrim || !lngTrim) {
        setValidationError('Enter both latitude and longitude, or choose Clear.')
        return
      }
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
        setValidationError('Enter valid lat (-90 to 90) and lng (-180 to 180).')
        return
      }
      patch.coordinates = { lat, lng }
    }

    if (captionAction === 'clear') {
      patch.caption = null
    } else if (captionAction === 'set') {
      patch.caption = captionValue.trim()
    }

    if (altAction === 'clear') {
      patch.alt = null
    } else if (altAction === 'set') {
      patch.alt = altValue.trim()
    }

    if (stagedExifPatch) {
      patch.exif = stagedExifPatch
    }

    setValidationError(null)
    setSaving(true)
    try {
      await onApply(patch)
    } finally {
      setSaving(false)
    }
  }

  const downloadSummary =
    stats.downloadable === count
      ? 'All allowed'
      : stats.downloadable === 0
        ? 'All off'
        : `Mixed (${stats.downloadable} on, ${count - stats.downloadable} off)`

  const appendTagForRemoval = (tag: string) => {
    const existing = parsedTags.map((t) => t.toLowerCase())
    if (existing.includes(tag.toLowerCase())) return
    setTagsText(parsedTags.length > 0 ? `${parsedTags.join(', ')}, ${tag}` : tag)
  }

  return (
    <aside className="pm-inspector" aria-label="Bulk edit photos">
      <div className="pm-inspector-head">
        <div className="pm-row" style={{ minWidth: 0 }}>
          <strong>Bulk edit</strong>
          <span className="pm-pill" data-tone="accent">
            {count} selected
          </span>
        </div>
        <button
          type="button"
          className="pm-btn"
          data-size="icon"
          onClick={onClose}
          aria-label="Exit bulk selection"
        >
          <X size={14} />
        </button>
      </div>

      <form className="pm-inspector-body" onSubmit={handleApply}>
        <div className="pm-bulk-thumbs" aria-label="Selected photos preview">
          {photos.slice(0, 5).map((p) => (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              key={p.id}
              src={adminMediaUrl(p.id, '640.jpg')}
              alt={p.alt || p.caption || p.filename || 'Selected photo'}
              className="pm-bulk-thumb"
            />
          ))}
          {count > 5 && <span className="pm-bulk-thumb-more">+{count - 5}</span>}
        </div>

        <div className="pm-muted" style={{ fontSize: 11.5 }}>
          {[
            stats.published > 0 ? `${stats.published} public` : null,
            stats.draft > 0 ? `${stats.draft} draft` : null,
            stats.archived > 0 ? `${stats.archived} archived` : null,
          ]
            .filter(Boolean)
            .join(' · ')}{' '}
          · Only fields you change below will be updated.
        </div>

        <div className="pm-row" style={{ flexWrap: 'wrap' }}>
          {stats.draft > 0 && (
            <button
              type="button"
              className="pm-btn"
              data-size="sm"
              data-tone="positive"
              disabled={busy || saving}
              onClick={() => void runQuickAction({ published: true })}
            >
              <Eye size={13} /> Publish all
            </button>
          )}
          {stats.published > 0 && (
            <button
              type="button"
              className="pm-btn"
              data-size="sm"
              disabled={busy || saving}
              onClick={() => void runQuickAction({ published: false })}
            >
              <EyeOff size={13} /> Unpublish all
            </button>
          )}
          {stats.archived < count && (
            <button
              type="button"
              className="pm-btn"
              data-size="sm"
              disabled={busy || saving}
              onClick={() => void runQuickAction({ archived: true })}
            >
              <Archive size={13} /> Archive all
            </button>
          )}
          {stats.archived > 0 && (
            <button
              type="button"
              className="pm-btn"
              data-size="sm"
              disabled={busy || saving}
              onClick={() => void runQuickAction({ archived: false })}
            >
              <ArchiveRestore size={13} /> Restore all
            </button>
          )}
        </div>

        {/* Downloads */}
        <label className="pm-field">
          <div className="pm-row-between">
            <span className="pm-label">Downloads</span>
            <span className="pm-muted" style={{ fontSize: 11 }}>
              {downloadSummary}
            </span>
          </div>
          <select
            className="pm-select"
            aria-label="Bulk downloads"
            value={downloadAction}
            disabled={busy || saving}
            onChange={(e) => setDownloadAction(e.target.value as DownloadAction)}
          >
            <option value="keep">Keep existing</option>
            <option value="allow">Allow download</option>
            <option value="disallow">Disable download</option>
          </select>
        </label>

        {/* Albums */}
        <div className="pm-section">
          <span className="pm-label">Albums</span>
          {albums.length === 0 ? (
            <span className="pm-muted">No albums yet.</span>
          ) : (
            <div className="pm-check-list" style={{ maxHeight: 180 }}>
              {albums.map((album) => {
                const memberCount = albumMemberCounts.get(album.id) || 0
                const action = albumActions[album.id]
                const allIn = memberCount === count
                const noneIn = memberCount === 0
                const countLabel = allIn ? 'In all' : noneIn ? '' : `${memberCount}/${count}`
                return (
                  <div
                    key={album.id}
                    className="pm-bulk-album-row"
                    data-action={action || undefined}
                  >
                    <div className="pm-row" style={{ minWidth: 0, flex: 1 }}>
                      {album.access === 'public' ? (
                        <Globe size={12} style={{ flexShrink: 0 }} />
                      ) : album.access === 'link' ? (
                        <Link2 size={12} style={{ flexShrink: 0 }} />
                      ) : (
                        <Lock size={12} style={{ flexShrink: 0 }} />
                      )}
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={album.title}
                      >
                        {album.title}
                      </span>
                      {countLabel && (
                        <span className="pm-muted" style={{ fontSize: 10.5, flexShrink: 0 }}>
                          {countLabel}
                        </span>
                      )}
                    </div>
                    <div className="pm-row" style={{ gap: 4, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="pm-btn"
                        data-size="sm"
                        data-active={action === 'add' ? 'true' : undefined}
                        disabled={busy || saving || allIn}
                        aria-pressed={action === 'add'}
                        aria-label={`Add selected photos to ${album.title}`}
                        style={{ padding: '2px 6px', fontSize: 11 }}
                        onClick={() => toggleAlbumAction(album.id, 'add')}
                      >
                        <Plus size={11} /> Add
                      </button>
                      <button
                        type="button"
                        className="pm-btn"
                        data-size="sm"
                        data-tone={action === 'remove' ? 'danger' : undefined}
                        disabled={busy || saving || noneIn}
                        aria-pressed={action === 'remove'}
                        aria-label={`Remove selected photos from ${album.title}`}
                        style={{ padding: '2px 6px', fontSize: 11 }}
                        onClick={() => toggleAlbumAction(album.id, 'remove')}
                      >
                        <Minus size={11} /> Remove
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Tags */}
        <div className="pm-section">
          <label className="pm-field">
            <span className="pm-label">Tags</span>
            <select
              className="pm-select"
              aria-label="Bulk tags action"
              value={tagAction}
              disabled={busy || saving}
              onChange={(e) => {
                setTagAction(e.target.value as TagAction)
                setValidationError(null)
              }}
            >
              <option value="keep">Keep existing</option>
              <option value="add">Add tags</option>
              <option value="remove">Remove tags</option>
              <option value="replace">Replace all tags</option>
              <option value="clear">Clear all tags</option>
            </select>
          </label>
          {(tagAction === 'add' || tagAction === 'remove' || tagAction === 'replace') && (
            <input
              type="text"
              className="pm-input"
              aria-label="Bulk tags"
              value={tagsText}
              disabled={busy || saving}
              onChange={(e) => {
                setTagsText(e.target.value)
                setValidationError(null)
              }}
              placeholder={
                tagAction === 'remove'
                  ? 'Tags to remove (comma-separated)'
                  : 'japan, travel, film'
              }
            />
          )}
          {tagAction === 'remove' && stats.existingTags.length > 0 && (
            <div className="pm-row" style={{ flexWrap: 'wrap', gap: 4 }}>
              {stats.existingTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className="pm-btn"
                  data-size="sm"
                  style={{ padding: '1px 6px', fontSize: 11 }}
                  onClick={() => appendTagForRemoval(tag)}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Set / Clear metadata fields */}
        <div className="pm-section">
          <div className="pm-field">
            <div className="pm-row-between">
              <span className="pm-label">Location</span>
              <span className="pm-muted" style={{ fontSize: 11 }}>
                {summarizeTextValues(photos.map((p) => p.location || ''))}
              </span>
            </div>
            <select
              className="pm-select"
              aria-label="Bulk location action"
              value={locationAction}
              disabled={busy || saving}
              onChange={(e) => {
                setLocationAction(e.target.value as FieldAction)
                setValidationError(null)
              }}
            >
              <option value="keep">Keep existing</option>
              <option value="set">Set value</option>
              <option value="clear">Clear location</option>
            </select>
            {locationAction === 'set' && (
              <input
                type="text"
                className="pm-input"
                aria-label="Bulk location"
                value={locationValue}
                disabled={busy || saving}
                onChange={(e) => {
                  setLocationValue(e.target.value)
                  setValidationError(null)
                }}
                placeholder="City, Country"
              />
            )}
          </div>

          <div className="pm-field">
            <div className="pm-row-between">
              <span className="pm-label">Captured date</span>
              <span className="pm-muted" style={{ fontSize: 11 }}>
                {summarizeTextValues(photos.map((p) => p.capturedDate || ''))}
              </span>
            </div>
            <select
              className="pm-select"
              aria-label="Bulk captured date action"
              value={dateAction}
              disabled={busy || saving}
              onChange={(e) => {
                setDateAction(e.target.value as FieldAction)
                setValidationError(null)
              }}
            >
              <option value="keep">Keep existing</option>
              <option value="set">Set value</option>
              <option value="clear">Clear captured date</option>
            </select>
            {dateAction === 'set' && (
              <input
                type="date"
                className="pm-input"
                aria-label="Bulk captured date"
                value={dateValue}
                disabled={busy || saving}
                onChange={(e) => {
                  setDateValue(e.target.value)
                  setValidationError(null)
                }}
              />
            )}
          </div>

          <div className="pm-field">
            <span className="pm-label">Coordinates (approx. ~1 km)</span>
            <select
              className="pm-select"
              aria-label="Bulk coordinates action"
              value={coordsAction}
              disabled={busy || saving}
              onChange={(e) => {
                setCoordsAction(e.target.value as FieldAction)
                setValidationError(null)
              }}
            >
              <option value="keep">Keep existing</option>
              <option value="set">Set coordinates</option>
              <option value="clear">Clear coordinates</option>
            </select>
            {coordsAction === 'set' && (
              <div className="pm-grid-2">
                <input
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  className="pm-input"
                  aria-label="Bulk latitude"
                  value={latText}
                  disabled={busy || saving}
                  onChange={(e) => {
                    setLatText(e.target.value)
                    setValidationError(null)
                  }}
                  placeholder="Latitude"
                />
                <input
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  className="pm-input"
                  aria-label="Bulk longitude"
                  value={lngText}
                  disabled={busy || saving}
                  onChange={(e) => {
                    setLngText(e.target.value)
                    setValidationError(null)
                  }}
                  placeholder="Longitude"
                />
              </div>
            )}
          </div>

          <div className="pm-field">
            <span className="pm-label">Caption</span>
            <select
              className="pm-select"
              aria-label="Bulk caption action"
              value={captionAction}
              disabled={busy || saving}
              onChange={(e) => {
                setCaptionAction(e.target.value as FieldAction)
                setValidationError(null)
              }}
            >
              <option value="keep">Keep existing</option>
              <option value="set">Set value</option>
              <option value="clear">Clear caption</option>
            </select>
            {captionAction === 'set' && (
              <textarea
                className="pm-textarea"
                aria-label="Bulk caption"
                value={captionValue}
                disabled={busy || saving}
                onChange={(e) => setCaptionValue(e.target.value)}
                placeholder="Caption applied to all selected photos"
              />
            )}
          </div>

          <div className="pm-field">
            <span className="pm-label">Alt text</span>
            <select
              className="pm-select"
              aria-label="Bulk alt text action"
              value={altAction}
              disabled={busy || saving}
              onChange={(e) => {
                setAltAction(e.target.value as FieldAction)
                setValidationError(null)
              }}
            >
              <option value="keep">Keep existing</option>
              <option value="set">Set value</option>
              <option value="clear">Clear alt text</option>
            </select>
            {altAction === 'set' && (
              <input
                type="text"
                className="pm-input"
                aria-label="Bulk alt text"
                value={altValue}
                disabled={busy || saving}
                onChange={(e) => setAltValue(e.target.value)}
                placeholder="Alt text applied to all selected photos"
              />
            )}
          </div>
        </div>

        {/* Camera / EXIF metadata */}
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
            <>
              <span className="pm-muted" style={{ fontSize: 11 }}>
                Leave blank to keep each photo&apos;s existing value, type to set, or toggle Clear.
              </span>
              <div className="pm-grid-2">
                {EXIF_FIELDS.map(([key, label]) => {
                  const clearing = Boolean(exifClear[key])
                  return (
                    <div
                      key={key}
                      className="pm-field"
                      style={key === 'lens' ? { gridColumn: '1 / -1' } : undefined}
                    >
                      <div className="pm-row-between">
                        <label htmlFor={`bulk-exif-${key}`} className="pm-label">
                          {label}
                        </label>
                        <button
                          type="button"
                          className="pm-btn"
                          data-size="sm"
                          data-tone={clearing ? 'danger' : undefined}
                          aria-pressed={clearing}
                          style={{ padding: '1px 5px', fontSize: 10 }}
                          onClick={() => {
                            setExifClear((prev) => ({ ...prev, [key]: !prev[key] }))
                            if (!clearing) {
                              setExifValues((prev) => ({ ...prev, [key]: '' }))
                            }
                          }}
                        >
                          Clear
                        </button>
                      </div>
                      <input
                        id={`bulk-exif-${key}`}
                        type="text"
                        className="pm-input"
                        disabled={busy || saving || clearing}
                        value={clearing ? '' : exifValues[key] || ''}
                        placeholder={clearing ? 'Will be cleared' : sharedExifPlaceholders[key]}
                        onChange={(e) =>
                          setExifValues((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                      />
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>

        {validationError && (
          <div className="pm-pill" data-tone="danger" role="alert">
            {validationError}
          </div>
        )}
      </form>

      <div className="pm-inspector-foot">
        {onDelete ? (
          confirmDelete ? (
            <div className="pm-row">
              <button
                type="button"
                className="pm-btn"
                data-size="sm"
                data-tone="danger"
                disabled={busy || saving}
                onClick={async () => {
                  setSaving(true)
                  try {
                    await onDelete()
                  } finally {
                    setSaving(false)
                    setConfirmDelete(false)
                  }
                }}
              >
                Confirm delete ({count})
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
              <Trash2 size={13} /> Delete ({count})
            </button>
          )
        ) : (
          <span />
        )}

        <button
          type="button"
          className="pm-btn"
          data-tone="primary"
          disabled={!hasStagedChanges || busy || saving}
          onClick={() => void handleApply()}
        >
          <Save size={13} />{' '}
          {saving ? 'Applying…' : `Apply to ${count} photo${count === 1 ? '' : 's'}`}
        </button>
      </div>
    </aside>
  )
}
