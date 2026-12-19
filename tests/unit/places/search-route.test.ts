import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'
import { GET } from '../../../app/api/places/search/route'

describe('GET /api/places/search', () => {
  it('returns empty results without calling upstream when q is blank', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const res = await GET(new NextRequest('http://localhost:3000/api/places/search?q=%20%20'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ results: [] })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('passes osm_tag filters, classifies features, deduplicates, and formats candidates', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            properties: {
              osm_type: 'N',
              osm_id: 101,
              osm_key: 'amenity',
              osm_value: 'cafe',
              name: 'Koffee Mameya',
              housenumber: '4-15-3',
              street: 'Jingumae',
              city: 'Tokyo',
              country: 'Japan',
            },
            geometry: { coordinates: [139.71071234, 35.66731234] },
          },
          // Duplicate name + rounded coordinates should be skipped
          {
            properties: {
              osm_type: 'W',
              osm_id: 102,
              osm_key: 'amenity',
              osm_value: 'cafe',
              name: 'koffee mameya',
              city: 'Tokyo',
              country: 'Japan',
            },
            geometry: { coordinates: [139.711, 35.668] },
          },
          // Missing name should be skipped
          {
            properties: { osm_value: 'restaurant' },
            geometry: { coordinates: [139.7, 35.6] },
          },
        ],
      }),
    } as Response)

    const res = await GET(
      new NextRequest('http://localhost:3000/api/places/search?q=koffee&category=restaurant')
    )
    expect(res.status).toBe(200)
    const calledUrl = new URL(String(fetchSpy.mock.calls[0][0]))
    expect(calledUrl.origin + calledUrl.pathname).toBe('https://photon.komoot.io/api/')
    expect(calledUrl.searchParams.get('q')).toBe('koffee')
    expect(calledUrl.searchParams.getAll('osm_tag')).toContain('amenity:restaurant')
    expect(calledUrl.searchParams.getAll('osm_tag')).toContain('amenity:cafe')

    const body = (await res.json()) as {
      results: Array<{
        externalId: string
        name: string
        primaryTag: string
        lat: number
        lng: number
        address: string
        tags: string[]
      }>
    }
    expect(body.results).toHaveLength(1)
    expect(body.results[0]).toMatchObject({
      externalId: 'osm-N-101',
      name: 'Koffee Mameya',
      primaryTag: 'cafe',
      lat: 35.667312,
      lng: 139.710712,
      address: '4-15-3 Jingumae, Tokyo, Japan',
      tags: ['cafe', 'japan'],
    })
  })

  it('classifies city and generic place features accurately', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            properties: {
              osm_key: 'place',
              osm_value: 'city',
              name: 'Kyoto',
              state: 'Kyoto Prefecture',
              country: 'Japan',
            },
            geometry: { coordinates: [135.7681, 35.0116] },
          },
          {
            properties: {
              osm_key: 'tourism',
              osm_value: 'museum',
              name: 'NGV',
              city: 'Melbourne',
              country: 'Australia',
            },
            geometry: { coordinates: [144.9689, -37.8226] },
          },
        ],
      }),
    } as Response)

    const res = await GET(new NextRequest('http://localhost:3000/api/places/search?q=kyoto'))
    const body = (await res.json()) as { results: Array<{ primaryTag: string; tags: string[] }> }
    expect(body.results[0].primaryTag).toBe('city')
    expect(body.results[1].primaryTag).toBe('place')
    expect(body.results[1].tags).toContain('museum')
  })

  it('returns empty results when upstream fails or throws', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({ ok: false, status: 502 } as Response)
    const r1 = await GET(new NextRequest('http://localhost:3000/api/places/search?q=tokyo'))
    expect(r1.status).toBe(200)
    expect(await r1.json()).toEqual({ results: [] })

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('network down'))
    const r2 = await GET(new NextRequest('http://localhost:3000/api/places/search?q=tokyo'))
    expect(r2.status).toBe(200)
    expect(await r2.json()).toEqual({ results: [] })
  })
})
