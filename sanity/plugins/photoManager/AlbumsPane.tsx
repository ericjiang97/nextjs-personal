'use client'

import React, { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Check,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { adminMediaUrl, slugifyTitle } from './api'
import type { AdminAlbum, AdminCatalog, AlbumAccess, PhotoRecord } from './types'

interface AlbumsPaneProps {
  catalog: AdminCatalog
  selectedId: string | null
  onSelect: (id: string | null) => void
  onCreateAlbum: (input: {
    title: string
    slug?: string
    description?: string
    access: AlbumAccess
    password?: string
  }) => Promise<AdminAlbum | null>
  onUpdateAlbum: (
    id: string,
    patch: {
      title?: string
      slug?: string
      description?: string
      published?: boolean
      access?: AlbumAccess
      password?: string
      regenerateLink?: boolean
      photoIds?: string[]
      coverId?: string
      sortByDate?: 'asc' | 'desc'
    }
  ) => Promise<void>
  onDeleteAlbum: (id: string) => Promise<void>
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void
  busy: boolean
}

function AccessIcon({ access }: { access: AlbumAccess }) {
  if (access === 'link') return <Link2 size={12} />
  if (access === 'password') return <Lock size={12} />
  return <Globe size={12} />
}

function accessLabel(access: AlbumAccess): string {
  if (access === 'link') return 'Share link'
  if (access === 'password') return 'Password'
  return 'Public'
}

export default function AlbumsPane({
  catalog,
  selectedId,
  onSelect,
  onCreateAlbum,
  onUpdateAlbum,
  onDeleteAlbum,
  onNotify,
  busy,
}: AlbumsPaneProps) {
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newSlug, setNewSlug] = useState('')
  const [newSlugEdited, setNewSlugEdited] = useState(false)
  const [newAccess, setNewAccess] = useState<AlbumAccess>('public')
  const [newPassword, setNewPassword] = useState('')
  const [submittingNew, setSubmittingNew] = useState(false)

  const photosById = useMemo(
    () => new Map(catalog.photos.map((p) => [p.id, p])),
    [catalog.photos]
  )

  const selectedAlbum = useMemo(
    () => catalog.albums.find((a) => a.id === selectedId) || catalog.albums[0] || null,
    [catalog.albums, selectedId]
  )

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTitle.trim() || submittingNew) return
    setSubmittingNew(true)
    try {
      const created = await onCreateAlbum({
        title: newTitle.trim(),
        slug: newSlug.trim() || undefined,
        access: newAccess,
        password: newAccess === 'password' ? newPassword : undefined,
      })
      if (created) {
        onSelect(created.id)
        setCreating(false)
        setNewTitle('')
        setNewSlug('')
        setNewSlugEdited(false)
        setNewAccess('public')
        setNewPassword('')
      }
    } finally {
      setSubmittingNew(false)
    }
  }

  return (
    <div className="pm-body">
      <aside className="pm-sidebar" aria-label="Albums list">
        <div className="pm-toolbar">
          <strong>Albums</strong>
          <button
            type="button"
            className="pm-btn"
            data-size="sm"
            data-tone="primary"
            onClick={() => setCreating((v) => !v)}
          >
            <Plus size={13} /> New
          </button>
        </div>

        <div className="pm-scroll" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {creating && (
            <form
              onSubmit={handleCreate}
              className="pm-share-box"
              style={{ marginBottom: 8 }}
            >
              <strong style={{ fontSize: 12.5 }}>Create album</strong>
              <label className="pm-field">
                <span className="pm-label">Title</span>
                <input
                  type="text"
                  className="pm-input"
                  value={newTitle}
                  autoFocus
                  required
                  placeholder="Tokyo 2026"
                  onChange={(e) => {
                    setNewTitle(e.target.value)
                    if (!newSlugEdited) setNewSlug(slugifyTitle(e.target.value))
                  }}
                />
              </label>
              <label className="pm-field">
                <span className="pm-label">Slug</span>
                <input
                  type="text"
                  className="pm-input pm-mono"
                  value={newSlug}
                  placeholder="tokyo-2026"
                  onChange={(e) => {
                    setNewSlug(e.target.value)
                    setNewSlugEdited(true)
                  }}
                />
              </label>
              <label className="pm-field">
                <span className="pm-label">Access</span>
                <select
                  className="pm-select"
                  value={newAccess}
                  onChange={(e) => setNewAccess(e.target.value as AlbumAccess)}
                >
                  <option value="public">Public</option>
                  <option value="link">Private share link (#key=)</option>
                  <option value="password">Password-protected</option>
                </select>
              </label>
              {newAccess === 'password' && (
                <label className="pm-field">
                  <span className="pm-label">Password</span>
                  <input
                    type="password"
                    className="pm-input"
                    value={newPassword}
                    required
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter album password"
                  />
                </label>
              )}
              <div className="pm-row" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="pm-btn"
                  data-size="sm"
                  onClick={() => setCreating(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="pm-btn"
                  data-size="sm"
                  data-tone="primary"
                  disabled={submittingNew || !newTitle.trim()}
                >
                  {submittingNew ? 'Creating…' : 'Create'}
                </button>
              </div>
            </form>
          )}

          {catalog.albums.length === 0 ? (
            <div className="pm-muted" style={{ padding: 12, textAlign: 'center' }}>
              No albums yet. Create one to group photos or share privately.
            </div>
          ) : (
            catalog.albums.map((album) => {
              const coverId = album.coverId || album.photoIds[0]
              const isSelected = selectedAlbum?.id === album.id
              return (
                <button
                  key={album.id}
                  type="button"
                  className="pm-album-item"
                  data-selected={isSelected}
                  onClick={() => onSelect(album.id)}
                >
                  <div className="pm-album-thumb">
                    {coverId ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={adminMediaUrl(coverId, '640.jpg')} alt="" loading="lazy" />
                    ) : (
                      <FolderOpen size={16} />
                    )}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontWeight: 600,
                        fontSize: 13,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {album.title}
                    </div>
                    <div className="pm-row pm-muted" style={{ fontSize: 11, gap: 6, marginTop: 2 }}>
                      <span className="pm-row" style={{ gap: 3 }}>
                        <AccessIcon access={album.access} /> {accessLabel(album.access)}
                      </span>
                      <span>·</span>
                      <span>{album.photoIds.length}</span>
                      {!album.published && (
                        <>
                          <span>·</span>
                          <span style={{ color: 'var(--pm-warn)', fontWeight: 600 }}>Draft</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              )
            })
          )}
        </div>
      </aside>

      <div className="pm-main">
        {selectedAlbum ? (
          <AlbumEditor
            key={`${selectedAlbum.id}:${catalog.revision}`}
            album={selectedAlbum}
            photos={catalog.photos}
            photosById={photosById}
            albumSessionConfigured={catalog.albumSessionConfigured}
            busy={busy}
            onSave={(patch) => onUpdateAlbum(selectedAlbum.id, patch)}
            onDelete={async () => {
              await onDeleteAlbum(selectedAlbum.id)
              onSelect(null)
            }}
            onNotify={onNotify}
          />
        ) : (
          <div className="pm-center">
            <div className="pm-empty" style={{ maxWidth: 360 }}>
              <FolderOpen size={22} />
              <div>Select an album or create a new one.</div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

interface AlbumEditorProps {
  album: AdminAlbum
  photos: PhotoRecord[]
  photosById: Map<string, PhotoRecord>
  albumSessionConfigured: boolean
  busy: boolean
  onSave: (patch: {
    title?: string
    slug?: string
    description?: string
    published?: boolean
    access?: AlbumAccess
    password?: string
    regenerateLink?: boolean
    photoIds?: string[]
    coverId?: string
    sortByDate?: 'asc' | 'desc'
  }) => Promise<void>
  onDelete: () => Promise<void>
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void
}

function AlbumEditor({
  album,
  photos,
  photosById,
  albumSessionConfigured,
  busy,
  onSave,
  onDelete,
  onNotify,
}: AlbumEditorProps) {
  const [title, setTitle] = useState(album.title)
  const [slug, setSlug] = useState(album.slug)
  const [description, setDescription] = useState(album.description)
  const [published, setPublished] = useState(album.published)
  const [access, setAccess] = useState<AlbumAccess>(album.access)
  const [password, setPassword] = useState('')
  const [photoIds, setPhotoIds] = useState<string[]>([...album.photoIds])
  const [coverId, setCoverId] = useState(album.coverId)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmRegen, setConfirmRegen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)

  const isDirty = useMemo(() => {
    if (title.trim() !== album.title) return true
    if (slug.trim() !== album.slug) return true
    if (description.trim() !== album.description) return true
    if (published !== album.published) return true
    if (access !== album.access) return true
    if (password.length > 0) return true
    if (coverId !== album.coverId) return true
    if (photoIds.join('|') !== album.photoIds.join('|')) return true
    return false
  }, [access, album, coverId, description, password, photoIds, published, slug, title])

  const activeCandidates = useMemo(() => {
    const inAlbum = new Set(photoIds)
    const q = pickerQuery.trim().toLowerCase()
    return photos
      .filter((p) => !p.archived && !inAlbum.has(p.id))
      .filter((p) => {
        if (!q) return true
        return `${p.caption} ${p.alt} ${p.filename || ''} ${p.location || ''} ${p.tags.join(' ')}`
          .toLowerCase()
          .includes(q)
      })
      .sort((a, b) => (Date.parse(b.uploadedAt) || 0) - (Date.parse(a.uploadedAt) || 0))
  }, [photoIds, photos, pickerQuery])

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const shareUrl =
    album.access === 'link' && album.linkToken
      ? `${origin}/photos/private/${album.id}#key=${album.linkToken}`
      : album.access === 'password'
        ? `${origin}/photos/private/${album.id}`
        : `${origin}/photos/${album.slug}`

  const copyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      onNotify('Copied album URL to clipboard.', 'success')
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      onNotify('Could not copy to clipboard.', 'error')
    }
  }

  const movePhoto = (idx: number, delta: number) => {
    setPhotoIds((prev) => {
      const next = idx + delta
      if (next < 0 || next >= prev.length) return prev
      const copy = [...prev]
      const [item] = copy.splice(idx, 1)
      copy.splice(next, 0, item)
      return copy
    })
  }

  const removePhoto = (pid: string) => {
    setPhotoIds((prev) => prev.filter((id) => id !== pid))
    if (coverId === pid) setCoverId('')
  }

  const sortByDate = (dir: 'asc' | 'desc') => {
    const sign = dir === 'desc' ? -1 : 1
    setPhotoIds((prev) => {
      const indexed = prev.map((pid, idx) => ({
        pid,
        idx,
        date: photosById.get(pid)?.capturedDate || '',
      }))
      indexed.sort((a, b) => {
        if (!a.date && !b.date) return a.idx - b.idx
        if (!a.date) return 1
        if (!b.date) return -1
        const cmp = a.date.localeCompare(b.date)
        return cmp !== 0 ? cmp * sign : a.idx - b.idx
      })
      return indexed.map((x) => x.pid)
    })
  }

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!isDirty || saving) return
    if (access === 'password' && !album.passwordSet && password.length === 0) {
      onNotify('Enter a password for a password-protected album.', 'error')
      return
    }
    setSaving(true)
    try {
      await onSave({
        title: title.trim(),
        slug: slug.trim(),
        description: description.trim(),
        published,
        access,
        ...(password.length > 0 ? { password } : {}),
        photoIds,
        coverId,
      })
      setPassword('')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="pm-toolbar">
        <div className="pm-row">
          <strong style={{ fontSize: 14 }}>{album.title}</strong>
          <span className="pm-pill" data-tone={album.published ? 'success' : 'warn'}>
            {album.published ? 'Published' : 'Draft'}
          </span>
          <span className="pm-pill" data-tone="muted">
            <AccessIcon access={album.access} /> {accessLabel(album.access)}
          </span>
        </div>
        <div className="pm-row">
          {confirmDelete ? (
            <>
              <button
                type="button"
                className="pm-btn"
                data-size="sm"
                data-tone="danger"
                disabled={busy || saving}
                onClick={onDelete}
              >
                Delete album (keeps photos)
              </button>
              <button
                type="button"
                className="pm-btn"
                data-size="sm"
                onClick={() => setConfirmDelete(false)}
              >
                Cancel
              </button>
            </>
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
            <Save size={13} /> {saving ? 'Saving…' : 'Save album'}
          </button>
        </div>
      </div>

      <form
        className="pm-scroll"
        onSubmit={handleSave}
        style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 920 }}
      >
        <div className="pm-grid-2">
          <label className="pm-field">
            <span className="pm-label">Title</span>
            <input
              type="text"
              className="pm-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>
          <label className="pm-field">
            <span className="pm-label">Slug</span>
            <input
              type="text"
              className="pm-input pm-mono"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              required
            />
          </label>
        </div>

        <label className="pm-field">
          <span className="pm-label">Description</span>
          <textarea
            className="pm-textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description shown above the album"
          />
        </label>

        <div className="pm-grid-2">
          <label className="pm-field">
            <span className="pm-label">Access</span>
            <select
              className="pm-select"
              value={access}
              onChange={(e) => setAccess(e.target.value as AlbumAccess)}
            >
              <option value="public">Public (visible when published)</option>
              <option value="link">Private share link (#key=)</option>
              <option value="password">Password-protected</option>
            </select>
          </label>
          <div className="pm-field">
            <span className="pm-label">Visibility</span>
            <label
              className="pm-check-item"
              data-checked={published}
              data-tone="success"
              data-disabled={busy || saving || undefined}
              style={{ minHeight: 34, justifyContent: 'flex-start' }}
            >
              <span className="pm-checkbox">
                <input
                  type="checkbox"
                  checked={published}
                  disabled={busy || saving}
                  onChange={(e) => setPublished(e.target.checked)}
                />
                <span className="pm-checkbox-box" aria-hidden="true">
                  <Check size={12} strokeWidth={3} />
                </span>
              </span>
              <span>Published (included on next Publish)</span>
            </label>
          </div>
        </div>

        {access !== 'public' && !albumSessionConfigured && (
          <div className="pm-banner" data-tone="warn" style={{ borderRadius: 6, border: '1px solid var(--pm-border)' }}>
            <span>
              <code>ALBUM_SESSION_SECRET</code> (32+ bytes) is not set on this server, so
              visitors cannot unlock private albums here yet.
            </span>
          </div>
        )}

        {access === 'password' && (
          <div className="pm-share-box">
            <div className="pm-row-between">
              <strong style={{ fontSize: 12.5 }}>Password protection</strong>
              <span className="pm-pill" data-tone={album.passwordSet ? 'success' : 'warn'}>
                {album.passwordSet ? 'Password set' : 'Password required'}
              </span>
            </div>
            <label className="pm-field">
              <span className="pm-label">
                {album.passwordSet ? 'Replace password (revokes active sessions on publish)' : 'Set password'}
              </span>
              <input
                type="password"
                className="pm-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={album.passwordSet ? 'Leave blank to keep current password' : 'Enter password'}
              />
            </label>
          </div>
        )}

        {album.access === access && (
          <div className="pm-share-box">
            <div className="pm-row-between">
              <strong style={{ fontSize: 12.5 }}>
                {album.access === 'link'
                  ? 'Private share link'
                  : album.access === 'password'
                    ? 'Private album URL'
                    : 'Public album URL'}
              </strong>
              <div className="pm-row">
                <button type="button" className="pm-btn" data-size="sm" onClick={copyShareUrl}>
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="pm-btn"
                  data-size="sm"
                >
                  <ExternalLink size={12} /> Open
                </a>
                {album.access === 'link' &&
                  (confirmRegen ? (
                    <>
                      <button
                        type="button"
                        className="pm-btn"
                        data-size="sm"
                        data-tone="danger"
                        disabled={busy || saving}
                        onClick={async () => {
                          setConfirmRegen(false)
                          await onSave({ regenerateLink: true })
                        }}
                      >
                        Confirm rotate
                      </button>
                      <button
                        type="button"
                        className="pm-btn"
                        data-size="sm"
                        onClick={() => setConfirmRegen(false)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="pm-btn"
                      data-size="sm"
                      disabled={busy || saving}
                      onClick={() => setConfirmRegen(true)}
                    >
                      <RefreshCw size={12} /> Regenerate link
                    </button>
                  ))}
              </div>
            </div>
            <div className="pm-mono pm-muted">{shareUrl}</div>
            {album.access === 'link' && (
              <div className="pm-muted" style={{ fontSize: 11.5 }}>
                The <code>#key=</code> fragment stays in the browser. Regenerating revokes the
                prior link and all active sessions on the next Publish.
              </div>
            )}
          </div>
        )}

        <div className="pm-section">
          <div className="pm-row-between" style={{ flexWrap: 'wrap' }}>
            <span className="pm-label">Photos in album ({photoIds.length})</span>
            <div className="pm-row">
              <button
                type="button"
                className="pm-btn"
                data-size="sm"
                disabled={photoIds.length < 2}
                onClick={() => sortByDate('asc')}
              >
                <ArrowUpDown size={12} /> Oldest first
              </button>
              <button
                type="button"
                className="pm-btn"
                data-size="sm"
                disabled={photoIds.length < 2}
                onClick={() => sortByDate('desc')}
              >
                <ArrowUpDown size={12} /> Newest first
              </button>
              <button
                type="button"
                className="pm-btn"
                data-size="sm"
                data-active={pickerOpen}
                onClick={() => setPickerOpen((v) => !v)}
              >
                <Plus size={12} /> {pickerOpen ? 'Done adding' : 'Add photos'}
              </button>
            </div>
          </div>

          {pickerOpen && (
            <div className="pm-share-box">
              <div className="pm-row-between">
                <span className="pm-muted">
                  Click any photo below to add it ({activeCandidates.length} available)
                </span>
                <input
                  type="search"
                  className="pm-input"
                  style={{ maxWidth: 220, fontSize: 12 }}
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Filter available photos…"
                />
              </div>
              {activeCandidates.length === 0 ? (
                <div className="pm-muted">No other active photos to add.</div>
              ) : (
                <div
                  className="pm-album-photos-grid"
                  style={{ maxHeight: 240, overflowY: 'auto', padding: 2 }}
                >
                  {activeCandidates.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="pm-card"
                      onClick={() => setPhotoIds((prev) => [...prev, p.id])}
                    >
                      <div className="pm-card-thumb">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={adminMediaUrl(p.id, '640.jpg')}
                          alt={p.alt || p.caption || ''}
                          loading="lazy"
                        />
                      </div>
                      <div className="pm-card-meta">
                        <div className="pm-card-title">
                          {p.caption || p.filename || p.id.slice(0, 8)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {photoIds.length === 0 ? (
            <div className="pm-empty" style={{ padding: 28 }}>
              No photos in this album yet.
            </div>
          ) : (
            <div className="pm-album-photos-grid">
              {photoIds.map((pid, idx) => {
                const photo = photosById.get(pid)
                const isCover = coverId === pid
                return (
                  <div key={pid} className="pm-album-photo-card" data-cover={isCover}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={adminMediaUrl(pid, '640.jpg')}
                      alt={photo?.alt || photo?.caption || ''}
                      loading="lazy"
                    />
                    <div className="pm-album-photo-actions">
                      <div className="pm-row" style={{ gap: 1 }}>
                        <button
                          type="button"
                          className="pm-btn"
                          data-size="icon"
                          style={{ width: 24, height: 24, border: 'none' }}
                          disabled={idx === 0}
                          onClick={() => movePhoto(idx, -1)}
                          aria-label="Move left"
                        >
                          <ArrowLeft size={12} />
                        </button>
                        <button
                          type="button"
                          className="pm-btn"
                          data-size="icon"
                          style={{ width: 24, height: 24, border: 'none' }}
                          disabled={idx === photoIds.length - 1}
                          onClick={() => movePhoto(idx, 1)}
                          aria-label="Move right"
                        >
                          <ArrowRight size={12} />
                        </button>
                      </div>
                      <div className="pm-row" style={{ gap: 1 }}>
                        <button
                          type="button"
                          className="pm-btn"
                          data-size="icon"
                          data-active={isCover}
                          style={{ width: 24, height: 24, border: 'none' }}
                          onClick={() => setCoverId(isCover ? '' : pid)}
                          title={isCover ? 'Album cover (click to clear)' : 'Set as album cover'}
                          aria-label={isCover ? 'Clear album cover' : 'Set as album cover'}
                        >
                          <Star size={12} fill={isCover ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          type="button"
                          className="pm-btn"
                          data-size="icon"
                          data-tone="ghost-danger"
                          style={{ width: 24, height: 24, border: 'none' }}
                          onClick={() => removePhoto(pid)}
                          title="Remove from album"
                          aria-label="Remove from album"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </form>
    </>
  )
}
