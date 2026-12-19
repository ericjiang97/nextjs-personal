// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import AlbumsPane from '../../sanity/plugins/photoManager/AlbumsPane'
import type { AdminCatalog } from '../../sanity/plugins/photoManager/types'

const ALBUM_ID = 'a'.repeat(32)
const LINK_ALBUM_ID = 'b'.repeat(32)

function makeCatalog(): AdminCatalog {
  return {
    version: 1,
    revision: 5,
    publishedRevision: 4,
    hasUnpublishedChanges: true,
    photostreamOrder: [],
    photos: [],
    albums: [
      {
        id: ALBUM_ID,
        title: 'Europe 2025',
        slug: 'europe-2025',
        description: 'Trip',
        published: false,
        access: 'public',
        photoIds: [],
        coverId: '',
        passwordSet: false,
      },
      {
        id: LINK_ALBUM_ID,
        title: 'Family',
        slug: 'family',
        description: '',
        published: true,
        access: 'link',
        photoIds: [],
        coverId: '',
        passwordSet: false,
        linkToken: 'c'.repeat(64),
      },
    ],
    publishedSummary: {
      photoCount: 0,
      albumCount: 0,
      publishedAt: null,
      hasProtectedRelease: false,
    },
    storageMode: 'local',
    directUpload: false,
    hasPublicStore: true,
    hasPrivateStore: true,
    albumSessionConfigured: true,
  }
}

describe('AlbumsPane', () => {
  it('enables Save album when Published checkbox is toggled and sends published: true', async () => {
    const onUpdateAlbum = vi.fn().mockResolvedValue(undefined)
    render(
      <AlbumsPane
        catalog={makeCatalog()}
        selectedId={ALBUM_ID}
        onSelect={vi.fn()}
        onCreateAlbum={vi.fn().mockResolvedValue(null)}
        onUpdateAlbum={onUpdateAlbum}
        onDeleteAlbum={vi.fn().mockResolvedValue(undefined)}
        onNotify={vi.fn()}
        busy={false}
      />
    )

    expect(screen.getByRole('option', { name: 'Public (visible when published)' })).toBeInTheDocument()
    const saveBtn = screen.getByRole('button', { name: 'Save album' })
    expect(saveBtn).toBeDisabled()

    const checkbox = screen.getByRole('checkbox', { name: /Published \(included on next Publish\)/i })
    expect(checkbox).not.toBeChecked()
    fireEvent.click(checkbox)
    expect(checkbox).toBeChecked()
    expect(saveBtn).toBeEnabled()

    fireEvent.click(saveBtn)
    await waitFor(() =>
      expect(onUpdateAlbum).toHaveBeenCalledWith(
        ALBUM_ID,
        expect.objectContaining({ published: true, access: 'public' })
      )
    )
  })

  it('blocks saving a password-protected album without a password and notifies user', () => {
    const onUpdateAlbum = vi.fn()
    const onNotify = vi.fn()
    render(
      <AlbumsPane
        catalog={makeCatalog()}
        selectedId={ALBUM_ID}
        onSelect={vi.fn()}
        onCreateAlbum={vi.fn().mockResolvedValue(null)}
        onUpdateAlbum={onUpdateAlbum}
        onDeleteAlbum={vi.fn().mockResolvedValue(undefined)}
        onNotify={onNotify}
        busy={false}
      />
    )

    fireEvent.change(screen.getByLabelText('Access'), { target: { value: 'password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save album' }))
    expect(onUpdateAlbum).not.toHaveBeenCalled()
    expect(onNotify).toHaveBeenCalledWith(
      'Enter a password for a password-protected album.',
      'error'
    )
  })

  it('creates an album and confirms link regeneration', async () => {
    const onCreateAlbum = vi.fn().mockResolvedValue({
      id: 'd'.repeat(32),
      title: 'Kyoto',
      slug: 'kyoto',
    })
    const onUpdateAlbum = vi.fn().mockResolvedValue(undefined)
    render(
      <AlbumsPane
        catalog={makeCatalog()}
        selectedId={LINK_ALBUM_ID}
        onSelect={vi.fn()}
        onCreateAlbum={onCreateAlbum}
        onUpdateAlbum={onUpdateAlbum}
        onDeleteAlbum={vi.fn().mockResolvedValue(undefined)}
        onNotify={vi.fn()}
        busy={false}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Regenerate link' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm rotate' }))
    await waitFor(() =>
      expect(onUpdateAlbum).toHaveBeenCalledWith(LINK_ALBUM_ID, { regenerateLink: true })
    )

    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    fireEvent.change(screen.getByPlaceholderText('Tokyo 2026'), { target: { value: 'Kyoto' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() =>
      expect(onCreateAlbum).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Kyoto', slug: 'kyoto', access: 'public' })
      )
    )
  })
})
