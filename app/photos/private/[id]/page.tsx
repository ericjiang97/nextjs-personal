import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import PrivateAlbumView from '../../../../components/photos/PrivateAlbumView'
import MainLayout from '../../../../containers/MainLayout'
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
      <MainLayout
        pageTitle="Private album"
        pageMeta={{ description: 'Protected photo album.' }}
      >
        <section className="flex min-h-[60vh] items-center justify-center">
          <div className="max-w-sm rounded-3xl border border-neutral-200/70 bg-white/70 p-8 text-center backdrop-blur-xl dark:border-white/[0.08] dark:bg-neutral-900/60">
            <h1 className="text-2xl font-extrabold tracking-tight text-neutral-950 dark:text-white">
              Private album
            </h1>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
              This album is temporarily unavailable.
            </p>
          </div>
        </section>
      </MainLayout>
    )
  }

  if (!isSessionSecretConfigured()) {
    return (
      <MainLayout
        pageTitle="Private album"
        pageMeta={{ description: 'Protected photo album.' }}
      >
        <section className="flex min-h-[60vh] items-center justify-center">
          <div className="max-w-sm rounded-3xl border border-neutral-200/70 bg-white/70 p-8 text-center backdrop-blur-xl dark:border-white/[0.08] dark:bg-neutral-900/60">
            <h1 className="text-2xl font-extrabold tracking-tight text-neutral-950 dark:text-white">
              Private album
            </h1>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
              Private album access is not configured yet.
            </p>
          </div>
        </section>
      </MainLayout>
    )
  }

  return <PrivateAlbumView albumId={id} access={access} />
}
