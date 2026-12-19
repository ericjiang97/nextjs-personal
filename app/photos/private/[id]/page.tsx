import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import PrivateAlbumView from '../../../../components/photos/PrivateAlbumView'
import {
  AccessError,
  getCurrentProtectedAlbum,
  isSessionSecretConfigured,
} from '../../../../lib/photos/private-access'
import { isHexId } from '../../../../lib/photos/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Never leak the private album title, description, or images in metadata or SSR HTML.
export const metadata: Metadata = {
  title: 'Private album - Eric Jiang',
  description: 'Protected photo album.',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nocache: true,
  },
  referrer: 'no-referrer',
}

export default async function PrivateAlbumPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  if (!isHexId(id)) notFound()

  let access: 'link' | 'password'
  try {
    const resolved = await getCurrentProtectedAlbum(id)
    access = resolved.album.access
  } catch (err) {
    if (err instanceof AccessError && err.status === 404) {
      notFound()
    }
    return (
      <main className="flex min-h-[calc(100vh-12rem)] flex-1 items-center justify-center bg-[#fafafa] px-4 py-12 dark:bg-[#09090b]">
        <div className="max-w-sm rounded-2xl border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-950">
          <h1 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
            Private album
          </h1>
          <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
            This album is temporarily unavailable.
          </p>
        </div>
      </main>
    )
  }

  if (!isSessionSecretConfigured()) {
    return (
      <main className="flex min-h-[calc(100vh-12rem)] flex-1 items-center justify-center bg-[#fafafa] px-4 py-12 dark:bg-[#09090b]">
        <div className="max-w-sm rounded-2xl border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-950">
          <h1 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
            Private album
          </h1>
          <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
            Private album access is not configured yet.
          </p>
        </div>
      </main>
    )
  }

  return <PrivateAlbumView albumId={id} access={access} />
}
