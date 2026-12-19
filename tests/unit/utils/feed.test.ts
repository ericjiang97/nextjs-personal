import { describe, expect, it } from 'vitest'
import type { SanityBlogPost } from '../../../sanity/lib/queries'
import { generateFeed } from '../../../utils/feed'

function makePost(overrides: Partial<SanityBlogPost> = {}): SanityBlogPost {
  return {
    _id: 'post-1',
    _createdAt: '2025-01-01T00:00:00.000Z',
    title: 'Hello World',
    slug: 'hello-world',
    summary: 'A short summary',
    publishedAt: '2025-06-15T10:30:00.000Z',
    ...overrides,
  }
}

describe('generateFeed', () => {
  it('generates RSS 2.0, Atom, and JSON feeds for posts', () => {
    const feed = generateFeed([
      makePost(),
      makePost({
        _id: 'post-2',
        title: 'Older Post',
        slug: 'older-post',
        summary: undefined,
        publishedAt: undefined,
        _createdAt: '2024-03-10T00:00:00.000Z',
      }),
    ])

    const rss = feed.rss2()
    expect(rss).toContain('<title>Eric Jiang</title>')
    expect(rss).toContain('https://ericjiang.dev/blog/hello-world')
    expect(rss).toContain('https://ericjiang.dev/blog/older-post')

    const atom = feed.atom1()
    expect(atom).toContain('Hello World')
    expect(atom).toContain('A short summary')

    const json = JSON.parse(feed.json1()) as {
      title: string
      items: Array<{ title: string; url: string; summary?: string; date_modified: string }>
    }
    expect(json.title).toBe('Eric Jiang')
    expect(json.items).toHaveLength(2)
    expect(json.items[0].url).toBe('https://ericjiang.dev/blog/hello-world')
    expect(json.items[1].url).toBe('https://ericjiang.dev/blog/older-post')
    expect(json.items[1].date_modified).toBe('2024-03-10T00:00:00.000Z')
  })

  it('handles an empty post list', () => {
    const feed = generateFeed([])
    const json = JSON.parse(feed.json1()) as { items: unknown[] }
    expect(json.items).toEqual([])
  })
})
