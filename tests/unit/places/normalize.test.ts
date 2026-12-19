import { describe, expect, it } from 'vitest'
import { normalizePlaceList } from '../../../components/places/normalize'
import type { SanityPlaceList } from '../../../sanity/lib/queries'

function makeList(overrides: Partial<SanityPlaceList> = {}): SanityPlaceList {
  return {
    _id: 'list-1',
    _updatedAt: '2026-01-10T00:00:00.000Z',
    slug: 'tokyo-ramen',
    title: 'Tokyo Ramen',
    description: 'Best bowls',
    emoji: '🍜',
    coverTheme: 'cyan',
    sortBy: 'rating',
    cardStyle: 'compact',
    ratingScale: 5,
    places: [],
    ...overrides,
  }
}

describe('normalizePlaceList', () => {
  it('normalizes valid places and drops entries with invalid coordinates', () => {
    const result = normalizePlaceList(
      makeList({
        customTags: ['late-night', ''],
        places: [
          {
            _key: 'p1',
            name: 'Afuri',
            address: 'Harajuku',
            country: 'Japan',
            lat: 35.6702,
            lng: 139.7027,
            primaryTag: 'restaurant',
            tags: ['ramen', ''],
            notes: 'Yuzu shio',
            rating: 4.5,
            priceRange: '$$',
            wouldGoAgain: 'yes',
            operatingStatus: 'open',
            recommendedDishes: ['Yuzu Shio Ramen', ''],
            images: [{ url: 'https://cdn.example/a.jpg', alt: 'Bowl' }, { url: '' }],
          },
          {
            _key: 'bad-nan',
            name: 'Broken',
            lat: Number.NaN,
            lng: 139.7,
          },
          {
            _key: 'bad-missing',
            name: 'Missing Lng',
            lat: 35.6,
            lng: undefined as unknown as number,
          },
        ],
      })
    )

    expect(result.placeCount).toBe(1)
    expect(result.customTags).toEqual(['late-night'])
    expect(result.coverTheme).toBe('cyan')
    expect(result.sortBy).toBe('rating')
    expect(result.cardStyle).toBe('compact')
    expect(result.ratingScale).toBe(5)

    const place = result.places[0]
    expect(place.id).toBe('p1')
    expect(place.primaryTag).toBe('restaurant')
    expect(place.tags).toEqual(['ramen'])
    expect(place.notes).toBe('Yuzu shio')
    expect(place.priceRange).toBe('$$')
    expect(place.wouldGoAgain).toBe('yes')
    expect(place.operatingStatus).toBe('open')
    expect(place.recommendedDishes).toEqual(['Yuzu Shio Ramen'])
    expect(place.images).toEqual([{ url: 'https://cdn.example/a.jpg', alt: 'Bowl' }])
    expect(place.externalUrl).toBe(
      'https://www.google.com/maps/search/?api=1&query=Afuri%2C%20Harajuku'
    )
  })

  it('hides notes when hideNotesOnShare is true and upgrades ratingScale to 10 when any rating > 5', () => {
    const result = normalizePlaceList(
      makeList({
        hideNotesOnShare: true,
        ratingScale: 5,
        places: [
          {
            name: 'Secret Spot',
            lat: 25.033,
            lng: 121.5654,
            notes: 'Private note',
            rating: 8.5,
            externalUrl: 'https://example.test/spot',
          },
        ],
      })
    )

    expect(result.hideNotesOnShare).toBe(true)
    expect(result.ratingScale).toBe(10)
    expect(result.places[0].notes).toBeUndefined()
    expect(result.places[0].id).toBe('place-0-Secret Spot')
    expect(result.places[0].externalUrl).toBe('https://example.test/spot')
  })

  it('falls back to safe defaults for unknown enums and missing titles', () => {
    const result = normalizePlaceList(
      makeList({
        title: '',
        ownerName: '',
        emoji: '',
        coverTheme: 'neon' as SanityPlaceList['coverTheme'],
        sortBy: 'random' as SanityPlaceList['sortBy'],
        cardStyle: 'huge' as SanityPlaceList['cardStyle'],
        places: [
          {
            name: '',
            lat: 0,
            lng: 0,
            primaryTag: 'unknown',
            priceRange: '$$$$$',
            wouldGoAgain: 'always',
            operatingStatus: 'unknown',
          },
        ],
      })
    )

    expect(result.title).toBe('Favourite Places')
    expect(result.ownerName).toBe('Eric Jiang')
    expect(result.emoji).toBe('🍜')
    expect(result.coverTheme).toBe('amber')
    expect(result.sortBy).toBe('manual')
    expect(result.cardStyle).toBe('detailed')
    expect(result.places[0].name).toBe('Untitled Place')
    expect(result.places[0].primaryTag).toBe('place')
    expect(result.places[0].priceRange).toBeUndefined()
    expect(result.places[0].wouldGoAgain).toBeUndefined()
    expect(result.places[0].operatingStatus).toBeUndefined()
  })
})
