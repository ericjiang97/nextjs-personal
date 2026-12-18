'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { LockClosedIcon } from '@heroicons/react/24/outline'
import MainLayout from '../../containers/MainLayout'
import type { PublicCatalog } from '../../lib/photos/types'
import PhotoGallery from './PhotoGallery'

interface PrivateAlbumViewProps {
  albumId: string
  access: 'link' | 'password'
  initialCatalog?: PublicCatalog | null
}

type ViewState =
  | { kind: 'checking' }
  | { kind: 'locked'; error?: string }
  | { kind: 'unlocked'; catalog: PublicCatalog }
  | { kind: 'error'; message: string }

function extractAndStripFragmentKey(): string | null {
  if (typeof window === 'undefined') return null
  const hash = window.location.hash
  if (!hash || hash.length < 2) return null
  const params = new URLSearchParams(hash.slice(1))
  const key = params.get('key')
  if (key !== null) {
    // Strip the bearer fragment before exchanging it so it does not linger in history.
    window.history.replaceState(
      null,
      '',
      window.location.pathname + window.location.search
    )
  }
  return key
}

const inFlightLinkLogins = new Map<string, Promise<number>>()

function startOrJoinFragmentLogin(
  albumId: string,
  basePath: string
): Promise<number> | null {
  const existing = inFlightLinkLogins.get(albumId)
  if (existing) return existing

  const fragmentKey = extractAndStripFragmentKey()
  if (!fragmentKey || !/^[0-9a-f]{64}$/.test(fragmentKey)) return null

  const promise = fetch(`${basePath}/login`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: fragmentKey }),
  })
    .then((res) => res.status)
    .finally(() => {
      // Clear once settled so subsequent visits with a new link can authenticate.
      if (inFlightLinkLogins.get(albumId) === promise) {
        inFlightLinkLogins.delete(albumId)
      }
    })

  inFlightLinkLogins.set(albumId, promise)
  return promise
}

export default function PrivateAlbumView({
  albumId,
  access,
  initialCatalog = null,
}: PrivateAlbumViewProps) {
  const [state, setState] = useState<ViewState>(
    initialCatalog
      ? { kind: 'unlocked', catalog: initialCatalog }
      : { kind: 'checking' }
  )
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const basePath = `/photos/private/${albumId}`

  const fetchCatalog = useCallback(async (): Promise<
    { ok: true; catalog: PublicCatalog } | { ok: false; status: number }
  > => {
    const res = await fetch(`${basePath}/catalog`, {
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (!res.ok) return { ok: false, status: res.status }
    const catalog = (await res.json()) as PublicCatalog
    return { ok: true, catalog }
  }, [basePath])

  useEffect(() => {
    if (initialCatalog) return
    let cancelled = false

    const init = async () => {
      try {
        if (access === 'link') {
          const loginPromise = startOrJoinFragmentLogin(albumId, basePath)
          if (loginPromise) {
            const status = await loginPromise
            if (cancelled) return
            if (status < 200 || status >= 300) {
              setState({
                kind: 'locked',
                error:
                  status === 401
                    ? 'This share link is invalid or has been revoked.'
                    : 'This album is temporarily unavailable.',
              })
              return
            }
          }
        }

        const result = await fetchCatalog()
        if (cancelled) return
        if (result.ok) {
          setState({ kind: 'unlocked', catalog: result.catalog })
        } else if (result.status === 401) {
          setState({
            kind: 'locked',
            error:
              access === 'link'
                ? 'A complete private share link is required to view this album.'
                : undefined,
          })
        } else if (result.status === 404) {
          setState({ kind: 'error', message: 'This album is not available.' })
        } else {
          setState({
            kind: 'error',
            message: 'This album could not be loaded right now.',
          })
        }
      } catch {
        if (!cancelled) {
          setState({
            kind: 'error',
            message: 'This album could not be loaded right now.',
          })
        }
      }
    }

    init()
    return () => {
      cancelled = true
    }
  }, [access, albumId, basePath, fetchCatalog, initialCatalog])

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting || !password) return
    setSubmitting(true)
    setFormError(null)
    try {
      const loginRes = await fetch(`${basePath}/login`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      if (loginRes.status === 401) {
        setFormError('Incorrect password.')
        return
      }
      if (loginRes.status === 429) {
        setFormError('Too many attempts. Please wait a minute and try again.')
        return
      }
      if (!loginRes.ok) {
        setFormError('Unable to unlock this album right now.')
        return
      }
      setPassword('')
      const result = await fetchCatalog()
      if (result.ok) {
        setState({ kind: 'unlocked', catalog: result.catalog })
      } else {
        setFormError('Unlocked, but the album could not be loaded. Try again.')
      }
    } catch {
      setFormError('Network error. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleLock = useCallback(async () => {
    try {
      await fetch(`${basePath}/logout`, {
        method: 'POST',
        credentials: 'same-origin',
      })
    } finally {
      setPassword('')
      setFormError(null)
      setState({
        kind: 'locked',
        error:
          access === 'link'
            ? 'Session ended. Open the complete share link again to view this album.'
            : undefined,
      })
    }
  }, [access, basePath])

  if (state.kind === 'unlocked') {
    return (
      <PhotoGallery
        catalog={state.catalog}
        privateMode
        onLockAlbum={handleLock}
      />
    )
  }

  return (
    <MainLayout
      pageTitle="Private album"
      pageMeta={{ description: 'Protected photo album.' }}
    >
      <section className="flex min-h-[60vh] w-full items-center justify-center py-12">
        <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-neutral-200/70 bg-white/70 p-7 shadow-lg shadow-black/[0.04] backdrop-blur-xl dark:border-white/[0.08] dark:bg-neutral-900/60">
          <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-sky-500/45 to-transparent" />

          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-sky-500/20 bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <LockClosedIcon className="h-5 w-5" aria-hidden="true" />
          </div>

          <h1 className="mt-4 text-2xl leading-tight font-extrabold tracking-tight text-neutral-950 dark:text-white">
            Private album
          </h1>

          {state.kind === 'checking' && (
            <p
              role="status"
              className="mt-2.5 text-sm text-neutral-600 dark:text-neutral-400"
            >
              Verifying access…
            </p>
          )}

          {state.kind === 'error' && (
            <p
              role="alert"
              className="mt-2.5 text-sm text-neutral-600 dark:text-neutral-400"
            >
              {state.message}
            </p>
          )}

          {state.kind === 'locked' && access === 'link' && (
            <p
              role="alert"
              className="mt-2.5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400"
            >
              {state.error ||
                'A complete private share link is required to view this album.'}
            </p>
          )}

          {state.kind === 'locked' && access === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-3.5">
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Enter the album password to view its photographs.
              </p>
              <div>
                <label
                  htmlFor="private-album-password"
                  className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300"
                >
                  Password
                </label>
                <input
                  id="private-album-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby={formError ? 'private-album-error' : undefined}
                  className="mt-1.5 block h-11 w-full rounded-xl border border-neutral-300/80 bg-white/80 px-3 text-sm text-neutral-950 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 focus:outline-none dark:border-white/10 dark:bg-neutral-950/70 dark:text-white"
                />
              </div>
              <button
                type="submit"
                disabled={submitting || !password}
                className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-sky-500 px-4 text-sm font-semibold text-white shadow-md shadow-sky-500/20 transition-colors hover:bg-sky-600 disabled:opacity-50"
              >
                {submitting ? 'Unlocking…' : 'Unlock album'}
              </button>
              <p
                id="private-album-error"
                role="alert"
                className="min-h-5 text-xs text-rose-600 dark:text-rose-400"
              >
                {formError || ''}
              </p>
            </form>
          )}
        </div>
      </section>
    </MainLayout>
  )
}
