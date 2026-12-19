// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PrivateAlbumView from '../../components/photos/PrivateAlbumView'

const ALBUM_ID = 'a'.repeat(32)
const LINK_KEY = 'f'.repeat(64)

beforeEach(() => {
  window.history.replaceState(null, '', `/photos/private/${ALBUM_ID}`)
})

describe('PrivateAlbumView', () => {
  it('shows password form when locked, handles 401/429, and unlocks on 200', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 401 })) // initial catalog check
      .mockResolvedValueOnce(new Response(null, { status: 401 })) // wrong password
      .mockResolvedValueOnce(new Response(null, { status: 429 })) // rate limit
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 })) // login
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            version: 1,
            photos: [],
            albums: [
              {
                id: ALBUM_ID,
                title: 'Client Proofs',
                slug: 'client-proofs',
                description: '',
                published: true,
                access: 'password',
                photoIds: [],
                coverId: '',
              },
            ],
          }),
          { status: 200 }
        )
      )

    render(<PrivateAlbumView albumId={ALBUM_ID} access="password" />)
    const input = await screen.findByLabelText('Password')
    const submit = screen.getByRole('button', { name: 'Unlock album' })

    fireEvent.change(input, { target: { value: 'wrong' } })
    fireEvent.click(submit)
    expect(await screen.findByText('Incorrect password.')).toBeInTheDocument()

    fireEvent.click(submit)
    expect(await screen.findByText(/Too many attempts/i)).toBeInTheDocument()

    fireEvent.change(input, { target: { value: 'right' } })
    fireEvent.click(submit)
    expect(await screen.findByRole('heading', { name: 'Client Proofs' })).toBeInTheDocument()
  })

  it('strips #key= fragment from URL before exchanging it for a session', async () => {
    window.history.replaceState(null, '', `/photos/private/${ALBUM_ID}#key=${LINK_KEY}`)
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            version: 1,
            photos: [],
            albums: [
              {
                id: ALBUM_ID,
                title: 'Family',
                slug: 'family',
                description: '',
                published: true,
                access: 'link',
                photoIds: [],
                coverId: '',
              },
            ],
          }),
          { status: 200 }
        )
      )

    render(<PrivateAlbumView albumId={ALBUM_ID} access="link" />)
    await waitFor(() => expect(window.location.hash).toBe(''))
    expect(await screen.findByRole('heading', { name: 'Family' })).toBeInTheDocument()
  })
})
