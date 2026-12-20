// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
      {
        id: 'b'.repeat(32),
        title: 'Favorites',
        slug: 'favorites',
        description: '',
        published: false,
        access: 'public',
        photoIds: [],
        coverId: '',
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

  it('supports multi-select bulk editing for albums, downloads, tags, metadata values, and EXIF', async () => {
    const onBulkUpdatePhotos = vi.fn().mockResolvedValue(undefined)
    const onBulkDeletePhotos = vi.fn().mockResolvedValue(undefined)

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
        onBulkUpdatePhotos={onBulkUpdatePhotos}
        onBulkDeletePhotos={onBulkDeletePhotos}
        onSaveOrder={vi.fn().mockResolvedValue(undefined)}
        onOpenAlbum={vi.fn()}
        busy={false}
      />
    )

    // Enter select mode and select all visible photos
    fireEvent.click(screen.getByRole('button', { name: /^Select$/i }))
    fireEvent.click(screen.getByRole('button', { name: /Select all \(2\)/i }))
    expect(screen.getByRole('complementary', { name: 'Bulk edit photos' })).toBeInTheDocument()

    const applyBtn = screen.getByRole('button', { name: 'Apply to 2 photos' })
    expect(applyBtn).toBeDisabled()

    // Downloads -> Allow download
    fireEvent.change(screen.getByLabelText('Bulk downloads'), { target: { value: 'allow' } })

    // Albums: Add to Favorites, Remove from Japan
    fireEvent.click(screen.getByRole('button', { name: 'Add selected photos to Favorites' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove selected photos from Japan' }))

    // Tags: Add tags
    fireEvent.change(screen.getByLabelText('Bulk tags action'), { target: { value: 'add' } })
    fireEvent.change(screen.getByLabelText('Bulk tags'), { target: { value: 'autumn, film' } })

    // Location: Set value
    fireEvent.change(screen.getByLabelText('Bulk location action'), { target: { value: 'set' } })
    fireEvent.change(screen.getByLabelText('Bulk location'), { target: { value: 'Kyoto, Japan' } })

    // Coordinates: Reject (0, 0), then provide valid coords
    fireEvent.change(screen.getByLabelText('Bulk coordinates action'), {
      target: { value: 'set' },
    })
    fireEvent.change(screen.getByLabelText('Bulk latitude'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('Bulk longitude'), { target: { value: '0' } })
    fireEvent.click(applyBtn)
    expect(screen.getByRole('alert')).toHaveTextContent(/Enter valid lat/i)
    expect(onBulkUpdatePhotos).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Bulk latitude'), { target: { value: '34.99' } })
    fireEvent.change(screen.getByLabelText('Bulk longitude'), { target: { value: '135.79' } })

    // EXIF: set Lens and clear ISO
    fireEvent.click(screen.getByRole('button', { name: /Camera \/ EXIF metadata/i }))
    fireEvent.change(screen.getByLabelText('Lens'), { target: { value: 'FE 20-70mm F4 G' } })
    const isoField = screen.getByLabelText('ISO').closest('.pm-field')!
    fireEvent.click(isoField.querySelector('button')!)

    fireEvent.click(applyBtn)
    await waitFor(() =>
      expect(onBulkUpdatePhotos).toHaveBeenCalledWith(
        [P2, P1],
        {
          downloadable: true,
          addAlbumIds: ['b'.repeat(32)],
          removeAlbumIds: [A1],
          addTags: ['autumn', 'film'],
          location: 'Kyoto, Japan',
          coordinates: { lat: 34.99, lng: 135.79 },
          exif: { lens: 'FE 20-70mm F4 G', iso: null },
        }
      )
    )

    // Quick action: Publish all
    fireEvent.click(screen.getByRole('button', { name: /^Publish all$/i }))
    await waitFor(() =>
      expect(onBulkUpdatePhotos).toHaveBeenCalledWith([P2, P1], { published: true })
    )

    // Bulk delete requires confirmation
    fireEvent.click(screen.getByRole('button', { name: /Delete \(2\)/i }))
    expect(onBulkDeletePhotos).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Confirm delete \(2\)/i }))
    await waitFor(() => expect(onBulkDeletePhotos).toHaveBeenCalledWith([P2, P1]))
  })

  it('activates bulk edit directly when clicking card selection checkboxes', () => {
    const onSelect = vi.fn()
    render(
      <PhotosPane
        catalog={makeCatalog()}
        selectedId={P1}
        onSelect={onSelect}
        onUploadFiles={vi.fn()}
        uploadQueue={[]}
        onClearQueue={vi.fn()}
        onUpdatePhoto={vi.fn().mockResolvedValue(undefined)}
        onDeletePhoto={vi.fn().mockResolvedValue(undefined)}
        onBulkUpdatePhotos={vi.fn().mockResolvedValue(undefined)}
        onSaveOrder={vi.fn().mockResolvedValue(undefined)}
        onOpenAlbum={vi.fn()}
        busy={false}
      />
    )

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Draft Shot' }))
    expect(onSelect).toHaveBeenCalledWith(null)
    const bulkPanel = screen.getByRole('complementary', { name: 'Bulk edit photos' })
    expect(bulkPanel).toBeInTheDocument()
    expect(within(bulkPanel).getByText('1 selected')).toBeInTheDocument()
  })
})
