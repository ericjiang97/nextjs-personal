// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BlogPosts } from '../../app/blog/posts'
import type { SanityBlogPost } from '../../sanity/lib/queries'

vi.mock('../../components/cards/BlogCard', () => ({
  default: ({ post, featured }: { post: SanityBlogPost; featured?: boolean }) => (
    <article data-testid="blog-card" data-featured={featured ? 'true' : 'false'}>
      {post.title}
    </article>
  ),
}))

const posts: SanityBlogPost[] = [
  {
    _id: '1',
    _createdAt: '2024-01-01T00:00:00.000Z',
    publishedAt: '2024-01-01T00:00:00.000Z',
    title: 'Old Short Post',
    slug: 'old-short',
    summary: 'Rust tips',
    body: [{ _type: 'block', children: [{ text: 'short' }] }],
  },
  {
    _id: '2',
    _createdAt: '2025-05-01T00:00:00.000Z',
    publishedAt: '2025-05-01T00:00:00.000Z',
    title: 'New Long Post',
    slug: 'new-long',
    summary: 'Next.js guide',
    body: [{ _type: 'block', children: [{ text: 'word '.repeat(600) }] }],
  },
]

describe('BlogPosts', () => {
  it('sorts newest by default with featured first post, then oldest and quick read', () => {
    render(<BlogPosts posts={posts} />)
    const titles = () => screen.getAllByTestId('blog-card').map((el) => el.textContent)
    expect(titles()).toEqual(['New Long Post', 'Old Short Post'])
    expect(screen.getAllByTestId('blog-card')[0]).toHaveAttribute('data-featured', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Oldest' }))
    expect(titles()).toEqual(['Old Short Post', 'New Long Post'])
    expect(screen.getAllByTestId('blog-card')[0]).toHaveAttribute('data-featured', 'false')

    fireEvent.click(screen.getByRole('button', { name: 'Quick Read' }))
    expect(titles()).toEqual(['Old Short Post', 'New Long Post'])
  })

  it('filters by search query across title and summary and clears search', () => {
    render(<BlogPosts posts={posts} />)
    const input = screen.getByPlaceholderText(/Search 2 articles/i)
    fireEvent.change(input, { target: { value: 'rust' } })
    expect(screen.getAllByTestId('blog-card').map((el) => el.textContent)).toEqual([
      'Old Short Post',
    ])

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getAllByTestId('blog-card')).toHaveLength(2)
  })
})
