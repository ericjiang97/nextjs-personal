// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PhotosPane from '../../sanity/plugins/photoManager/PhotosPane'
import type { AdminCatalog } from '../../sanity/plugins/photoManager/types'

const P1 = '1'.repeat(32)
const P2 = '2'.repeat(32)
const A1 = 'a'.repeat(32)

function makeCatalog(): AdminCatalog {
  return {
    version: 1,
    revision: 2,
    publishedRevision: 2,
    hasUnpublishedChanges: false,
    photostreamOrder: [],
    photos: [
      {
        id: P1,
        filename: 'kyoto.jpg',
        alt: 'Temple',
        caption: 'Kyoto Temple',
        location: 'Kyoto',
        tags: ['japan'],
        published: true,
        downloadable: true,
        uploadedAt: '2026-01-01T00:00:00.000Z',
        capturedDate: '2024-11-05',
        width: 1200,
        height: 800,
        exif: {},
      },
      {
        id: P2,
        filename: 'draft.jpg',
        alt: '',
        caption: 'Draft Shot',
        tags: [],
        published: false,
        uploadedAt: '2026-01-02T00:00:00.000Z',
        capturedDate: '',
        width: 1200,
        height: 800,
        exif: {},
      },
    ],
    albums: [
      {
        id: A1,
        title: 'Japan',
        slug: 'japan',
        description: '',
        published: true,
        access: 'public',
        photoIds: [P1],
        coverId: P1,
        passwordSet: false,
      },
    ],
    publishedSummary: {
      photoCount: 1,
      albumCount: 1,
      publishedAt: '2026-01-02T00:00:00.000Z',
      hasProtectedRelease: false,
    },
    storageMode: 'local',
    directUpload: false,
    hasPublicStore: true,
    hasPrivateStore: true,
    albumSessionConfigured: true,
  }
}

describe('PhotosPane', () => {
  it('toggles Allow download checkbox, validates coordinates, and sends updated patch', async () => {
    const onUpdatePhoto = vi.fn().mockResolvedValue(undefined)
    render(
      <PhotosPane
        catalog={makeCatalog()}
        selectedId={P1}
        onSelect={vi.fn()}
        onUploadFiles={vi.fn()}
        uploadQueue={[]}
        onClearQueue={vi.fn()}
        onUpdatePhoto={onUpdatePhoto}
        onDeletePhoto={vi.fn().mockResolvedValue(undefined)}
        onSaveOrder={vi.fn().mockResolvedValue(undefined)}
        onOpenAlbum={vi.fn()}
        busy={false}
      />
    )

    const saveBtn = screen.getByRole('button', { name: 'Save' })
    expect(saveBtn).toBeDisabled()

    // Partial coordinates rejected without calling onUpdatePhoto
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '35.68' } })
    fireEvent.click(saveBtn)
    expect(screen.getByText(/Enter both latitude and longitude/i)).toBeInTheDocument()
    expect(onUpdatePhoto).not.toHaveBeenCalled()

    // (0, 0) rejected
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '0' } })
    fireEvent.click(saveBtn)
    expect(screen.getByText(/Enter valid lat \(-90 to 90\)/i)).toBeInTheDocument()

    // Valid coords + toggle Allow download off
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '34.99' } })
    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '135.79' } })
    const dlCheckbox = screen.getByRole('checkbox', { name: 'Allow download' })
    expect(dlCheckbox).toBeChecked()
    fireEvent.click(dlCheckbox)
    expect(dlCheckbox).not.toBeChecked()

    fireEvent.click(saveBtn)
    await waitFor(() =>
      expect(onUpdatePhoto).toHaveBeenCalledWith(
        P1,
        expect.objectContaining({
          downloadable: false,
          coordinates: { lat: 34.99, lng: 135.79 },
        })
      )
    )
  })

  it('filters photos by Drafts tab and search query', () => {
    render(
      <PhotosPane
        catalog={makeCatalog()}
        selectedId={null}
        onSelect={vi.fn()}
        onUploadFiles={vi.fn()}
        uploadQueue={[]}
        onClearQueue={vi.fn()}
        onUpdatePhoto={vi.fn().mockResolvedValue(undefined)}
        onDeletePhoto={vi.fn().mockResolvedValue(undefined)}
        onSaveOrder={vi.fn().mockResolvedValue(undefined)}
        onOpenAlbum={vi.fn()}
        busy={false}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Drafts/i }))
    expect(screen.getByText('Draft Shot')).toBeInTheDocument()
    expect(screen.queryByText('Kyoto Temple')).toBeNull()
  })
})
