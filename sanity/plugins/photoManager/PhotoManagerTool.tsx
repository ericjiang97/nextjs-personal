'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  Images,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Rocket,
  Upload,
} from 'lucide-react'
import AlbumsPane from './AlbumsPane'
import PhotosPane from './PhotosPane'
import {
  ApiError,
  bulkDeletePhotos,
  bulkUpdatePhotos,
  createAlbum,
  deleteAlbum,
  deletePhoto,
  fetchCatalog,
  fetchSession,
  login,
  logout,
  publishCatalog,
  savePhotostreamOrder,
  updateAlbum,
  updatePhoto,
  uploadPhotoFile,
} from './api'
import './photo-manager.css'
import type { AdminCatalog, AdminSession, UploadQueueItem } from './types'

type ActiveTab = 'photos' | 'albums'

interface ToastState {
  message: string
  tone: 'info' | 'success' | 'error'
}

export default function PhotoManagerTool() {
  const [session, setSession] = useState<AdminSession | null>(null)
  const [catalog, setCatalog] = useState<AdminCatalog | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState<ActiveTab>('photos')
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null)
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [confirmEmptyPublish, setConfirmEmptyPublish] = useState(false)
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([])
  const [toast, setToast] = useState<ToastState | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const uploadCounterRef = useRef(0)

  const notify = useCallback(
    (message: string, tone: ToastState['tone'] = 'info') => {
      setToast({ message, tone })
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = window.setTimeout(() => setToast(null), 4000)
    },
    []
  )

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  const loadAll = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const nextSession = await fetchSession()
      setSession(nextSession)
      if (nextSession.authenticated) {
        const nextCatalog = await fetchCatalog()
        setCatalog(nextCatalog)
      } else {
        setCatalog(null)
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
        setCatalog(null)
      } else {
        setLoadError(err instanceof Error ? err.message : 'Failed to load Photo Manager.')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const nextSession = await fetchSession()
        if (cancelled) return
        setSession(nextSession)
        if (nextSession.authenticated) {
          const nextCatalog = await fetchCatalog()
          if (cancelled) return
          setCatalog(nextCatalog)
        } else {
          setCatalog(null)
        }
      } catch (err) {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
          setCatalog(null)
        } else {
          setLoadError(err instanceof Error ? err.message : 'Failed to load Photo Manager.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [])

  const handleApiError = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
          setCatalog(null)
          notify('Session expired. Please sign in again.', 'error')
          return
        }
        if (err.status === 409) {
          notify(err.message, 'error')
          void loadAll()
          return
        }
        notify(err.message, 'error')
        return
      }
      notify(err instanceof Error ? err.message : fallback, 'error')
    },
    [loadAll, notify]
  )

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!password || authBusy) return
    setAuthBusy(true)
    setAuthError(null)
    try {
      const nextSession = await login(password)
      setSession(nextSession)
      setPassword('')
      const nextCatalog = await fetchCatalog()
      setCatalog(nextCatalog)
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleLogout = async () => {
    try {
      await logout()
    } finally {
      setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
      setCatalog(null)
    }
  }

  const handleUploadFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList)
      if (files.length === 0 || !catalog) return

      const directUpload = catalog.directUpload
      const entries: UploadQueueItem[] = files.map((f) => ({
        key: `up-${++uploadCounterRef.current}`,
        filename: f.name,
        status: 'queued',
      }))
      setUploadQueue((prev) => [...entries, ...prev])

      let addedCount = 0
      let lastAddedId: string | null = null

      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const entry = entries[i]
        try {
          const result = await uploadPhotoFile(file, {
            directUpload,
            publish: false,
            onStage: (stage, progress) => {
              setUploadQueue((prev) =>
                prev.map((item) =>
                  item.key === entry.key ? { ...item, status: stage, progress } : item
                )
              )
            },
          })
          setCatalog(result.catalog)
          addedCount += 1
          lastAddedId = result.photo.id
          setUploadQueue((prev) =>
            prev.map((item) =>
              item.key === entry.key ? { ...item, status: 'done', progress: 100 } : item
            )
          )
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Upload failed.'
          setUploadQueue((prev) =>
            prev.map((item) =>
              item.key === entry.key ? { ...item, status: 'error', error: msg } : item
            )
          )
          if (err instanceof ApiError && err.status === 401) {
            handleApiError(err, msg)
            break
          }
        }
      }

      if (addedCount > 0) {
        if (lastAddedId) {
          setSelectedPhotoId(lastAddedId)
          setTab('photos')
        }
        notify(
          `Uploaded ${addedCount} photo${addedCount === 1 ? '' : 's'} as draft.`,
          'success'
        )
      }
    },
    [catalog, handleApiError, notify]
  )

  const runPublish = async () => {
    if (!catalog || publishing) return
    setConfirmEmptyPublish(false)
    setPublishing(true)
    try {
      const res = await publishCatalog(catalog.revision)
      setCatalog(res.catalog)
      const { publicPhotos, publicAlbums, protectedAlbums, uploadedFiles } = res.summary
      const extra = uploadedFiles > 0 ? `, synced ${uploadedFiles} file(s)` : ''
      notify(
        `Published ${publicPhotos} photo(s), ${publicAlbums} public & ${protectedAlbums} private album(s)${extra}.`,
        'success'
      )
    } catch (err) {
      handleApiError(err, 'Publish failed.')
    } finally {
      setPublishing(false)
    }
  }

  const handlePublishClick = () => {
    if (!catalog || publishing) return
    if (catalog.photos.length === 0 && catalog.publishedSummary.photoCount > 0) {
      setConfirmEmptyPublish(true)
      return
    }
    void runPublish()
  }

  if (loading && !session) {
    return (
      <div className="pm-root">
        <div className="pm-center">
          <div className="pm-row pm-muted">
            <Loader2 size={16} className="pm-spin" /> Loading Photo Manager…
          </div>
        </div>
      </div>
    )
  }

  if (session && session.authMode === 'unconfigured') {
    return (
      <div className="pm-root">
        <div className="pm-center">
          <div className="pm-gate-card">
            <h2 className="pm-gate-title">
              <Lock size={18} /> Photo Manager not configured
            </h2>
            <p className="pm-muted" style={{ margin: 0 }}>
              {session.configIssue ||
                'Set PHOTOS_ADMIN_PASSWORD_HASH (or PHOTOS_ADMIN_PASSWORD) and a 32+ byte ALBUM_SESSION_SECRET.'}
            </p>
            <div className="pm-share-box pm-mono">
              npm run photos -- hash-password
            </div>
            <p className="pm-muted" style={{ margin: 0 }}>
              See <code>docs/photos.md</code> for setup details.
            </p>
            <button type="button" className="pm-btn" onClick={() => void loadAll()}>
              <RefreshCw size={13} /> Retry
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (session && !session.authenticated) {
    return (
      <div className="pm-root">
        <div className="pm-center">
          <form className="pm-gate-card" onSubmit={handleLogin}>
            <h2 className="pm-gate-title">
              <Lock size={18} /> Photo Manager
            </h2>
            <p className="pm-muted" style={{ margin: 0 }}>
              Enter your Photo Manager admin password to upload, edit, and publish photos.
            </p>
            <label className="pm-field">
              <span className="pm-label">Admin password</span>
              <input
                type="password"
                className="pm-input"
                autoComplete="current-password"
                autoFocus
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
              />
            </label>
            {authError && (
              <div className="pm-pill" data-tone="danger" style={{ alignSelf: 'flex-start' }}>
                {authError}
              </div>
            )}
            <button
              type="submit"
              className="pm-btn"
              data-tone="primary"
              disabled={authBusy || !password}
            >
              {authBusy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        </div>
      </div>
    )
  }

  if (loadError || !catalog) {
    return (
      <div className="pm-root">
        <div className="pm-center">
          <div className="pm-gate-card">
            <h2 className="pm-gate-title">
              <AlertTriangle size={18} /> Unable to load catalog
            </h2>
            <p className="pm-muted" style={{ margin: 0 }}>
              {loadError || 'Photo storage is unavailable.'}
            </p>
            <button type="button" className="pm-btn" onClick={() => void loadAll()}>
              <RefreshCw size={13} /> Retry
            </button>
          </div>
        </div>
      </div>
    )
  }

  const activePhotoCount = catalog.photos.filter((p) => !p.archived).length

  return (
    <div className="pm-root">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files) void handleUploadFiles(e.target.files)
          e.target.value = ''
        }}
      />

      <header className="pm-header">
        <div className="pm-header-left">
          <div className="pm-tabs" role="tablist" aria-label="Photo Manager views">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'photos'}
              className="pm-tab"
              data-active={tab === 'photos'}
              onClick={() => setTab('photos')}
            >
              <Images size={14} /> Photos
              <span className="pm-tab-count">{activePhotoCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'albums'}
              className="pm-tab"
              data-active={tab === 'albums'}
              onClick={() => setTab('albums')}
            >
              <FolderOpen size={14} /> Albums
              <span className="pm-tab-count">{catalog.albums.length}</span>
            </button>
          </div>

          <button
            type="button"
            className="pm-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={13} /> Upload photos
          </button>

          <button
            type="button"
            className="pm-btn"
            data-size="icon"
            onClick={() => void loadAll()}
            disabled={loading}
            title="Refresh catalog"
            aria-label="Refresh catalog"
          >
            <RefreshCw size={13} className={loading ? 'pm-spin' : undefined} />
          </button>
        </div>

        <div className="pm-header-right">
          {catalog.hasUnpublishedChanges ? (
            <span className="pm-pill" data-tone="warn">
              Unpublished changes
            </span>
          ) : (
            <span className="pm-pill" data-tone="success">
              <CheckCircle2 size={12} /> Up to date
            </span>
          )}

          <a href="/photos" target="_blank" rel="noreferrer" className="pm-btn">
            <ExternalLink size={13} /> View /photos
          </a>

          <button
            type="button"
            className="pm-btn"
            data-tone={catalog.hasUnpublishedChanges ? 'primary' : undefined}
            disabled={publishing || busy}
            onClick={handlePublishClick}
          >
            {publishing ? (
              <Loader2 size={13} className="pm-spin" />
            ) : (
              <Rocket size={13} />
            )}
            {publishing ? 'Publishing…' : 'Publish'}
          </button>

          {session?.authMode === 'password' && (
            <button
              type="button"
              className="pm-btn"
              data-size="icon"
              onClick={() => void handleLogout()}
              title="Sign out of Photo Manager"
              aria-label="Sign out of Photo Manager"
            >
              <LogOut size={13} />
            </button>
          )}
        </div>
      </header>

      {session?.authMode === 'local-dev' && (
        <div className="pm-banner" data-tone="info">
          <span>
            Local dev mode (<code>{catalog.storageMode}</code>) — password check is skipped on
            localhost while <code>PHOTOS_ADMIN_PASSWORD_HASH</code> is unset.
          </span>
        </div>
      )}

      {catalog.photos.length === 0 && catalog.publishedSummary.photoCount > 0 && (
        <div className="pm-banner" data-tone="warn">
          <span>
            Working catalog is empty, but the live site currently has{' '}
            <strong>{catalog.publishedSummary.photoCount}</strong> published photo(s). Run{' '}
            <code>npm run photos -- push-working</code> to import your CLI working catalog
            before publishing.
          </span>
        </div>
      )}

      {tab === 'photos' ? (
        <PhotosPane
          catalog={catalog}
          selectedId={selectedPhotoId}
          onSelect={setSelectedPhotoId}
          onUploadFiles={(files) => void handleUploadFiles(files)}
          uploadQueue={uploadQueue}
          onClearQueue={() => setUploadQueue([])}
          busy={busy || publishing}
          onOpenAlbum={(albumId) => {
            setSelectedAlbumId(albumId)
            setTab('albums')
          }}
          onUpdatePhoto={async (id, patch) => {
            setBusy(true)
            try {
              const res = await updatePhoto(id, {
                ...patch,
                expectedRevision: catalog.revision,
              })
              setCatalog(res.catalog)
              notify('Photo updated.', 'success')
            } catch (err) {
              handleApiError(err, 'Failed to update photo.')
            } finally {
              setBusy(false)
            }
          }}
          onDeletePhoto={async (id) => {
            setBusy(true)
            try {
              const res = await deletePhoto(id)
              setCatalog(res.catalog)
              setSelectedPhotoId(null)
              notify('Photo deleted. Publish to update the live gallery.', 'success')
            } catch (err) {
              handleApiError(err, 'Failed to delete photo.')
            } finally {
              setBusy(false)
            }
          }}
          onBulkUpdatePhotos={async (ids, patch) => {
            setBusy(true)
            try {
              const res = await bulkUpdatePhotos(ids, {
                ...patch,
                expectedRevision: catalog.revision,
              })
              setCatalog(res.catalog)
              notify(
                `Updated ${res.updatedCount} photo${res.updatedCount === 1 ? '' : 's'}.`,
                'success'
              )
            } catch (err) {
              handleApiError(err, 'Failed to update selected photos.')
            } finally {
              setBusy(false)
            }
          }}
          onBulkDeletePhotos={async (ids) => {
            setBusy(true)
            try {
              const res = await bulkDeletePhotos(ids, catalog.revision)
              setCatalog(res.catalog)
              if (selectedPhotoId && res.deletedIds.includes(selectedPhotoId)) {
                setSelectedPhotoId(null)
              }
              notify(
                `Deleted ${res.deletedCount} photo${res.deletedCount === 1 ? '' : 's'}. Publish to update the live gallery.`,
                'success'
              )
            } catch (err) {
              handleApiError(err, 'Failed to delete selected photos.')
            } finally {
              setBusy(false)
            }
          }}
          onSaveOrder={async (photoIds) => {
            setBusy(true)
            try {
              const res = await savePhotostreamOrder(photoIds, catalog.revision)
              setCatalog(res.catalog)
              notify(
                photoIds.length === 0
                  ? 'Reset photostream to upload date order.'
                  : 'Saved photostream order.',
                'success'
              )
            } catch (err) {
              handleApiError(err, 'Failed to save order.')
            } finally {
              setBusy(false)
            }
          }}
        />
      ) : (
        <AlbumsPane
          catalog={catalog}
          selectedId={selectedAlbumId}
          onSelect={setSelectedAlbumId}
          busy={busy || publishing}
          onNotify={notify}
          onCreateAlbum={async (input) => {
            setBusy(true)
            try {
              const res = await createAlbum({
                ...input,
                expectedRevision: catalog.revision,
              })
              setCatalog(res.catalog)
              notify(`Created album "${res.album.title}".`, 'success')
              return res.album
            } catch (err) {
              handleApiError(err, 'Failed to create album.')
              return null
            } finally {
              setBusy(false)
            }
          }}
          onUpdateAlbum={async (id, patch) => {
            setBusy(true)
            try {
              const res = await updateAlbum(id, {
                ...patch,
                expectedRevision: catalog.revision,
              })
              setCatalog(res.catalog)
              notify(
                patch.regenerateLink
                  ? 'Regenerated share link. Publish to revoke the old one.'
                  : 'Album saved.',
                'success'
              )
            } catch (err) {
              handleApiError(err, 'Failed to update album.')
            } finally {
              setBusy(false)
            }
          }}
          onDeleteAlbum={async (id) => {
            setBusy(true)
            try {
              const res = await deleteAlbum(id)
              setCatalog(res.catalog)
              notify('Album deleted (photos were kept).', 'success')
            } catch (err) {
              handleApiError(err, 'Failed to delete album.')
            } finally {
              setBusy(false)
            }
          }}
        />
      )}

      {confirmEmptyPublish && (
        <div
          className="pm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pm-empty-publish-title"
        >
          <div className="pm-modal">
            <h3 id="pm-empty-publish-title" className="pm-gate-title">
              <AlertTriangle size={18} /> Publish an empty catalog?
            </h3>
            <p className="pm-muted" style={{ margin: 0 }}>
              The live photowall currently has{' '}
              <strong>{catalog.publishedSummary.photoCount}</strong> published photo(s), while
              this working catalog is empty. Publishing now will clear the live gallery until
              you upload photos or run <code>npm run photos -- push-working</code>.
            </p>
            <div className="pm-row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="pm-btn"
                onClick={() => setConfirmEmptyPublish(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="pm-btn"
                data-tone="danger"
                onClick={() => void runPublish()}
              >
                Publish empty catalog
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="pm-toast" data-tone={toast.tone} role="status">
          {toast.message}
        </div>
      )}
    </div>
  )
}
