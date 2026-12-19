// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import YoutubeEmbed from '../../components/SanityPortableText/YouTubeEmbed'

describe('YoutubeEmbed', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ'],
    ['https://youtu.be/abc123XYZ', 'https://www.youtube.com/embed/abc123XYZ'],
    ['https://www.youtube.com/embed/embedded99', 'https://www.youtube.com/embed/embedded99'],
    ['plain-id', 'https://www.youtube.com/embed/plain-id'],
  ])('renders embed iframe for %s', (input, expectedSrc) => {
    render(<YoutubeEmbed youtubeUrl={input} />)
    const iframe = screen.getByTitle('YouTube video player')
    expect(iframe).toHaveAttribute('src', expectedSrc)
  })
})
