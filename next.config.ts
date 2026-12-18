import path from 'node:path'
import type { NextConfig } from 'next'
import './scripts/node27-http-headers-compat.cjs'

const compatPath = path.resolve(
  process.cwd(),
  'scripts/node27-http-headers-compat.cjs'
)
if (
  !compatPath.includes(' ') &&
  !process.env.NODE_OPTIONS?.includes('node27-http-headers-compat.cjs')
) {
  const flag = `--require=${compatPath}`
  process.env.NODE_OPTIONS = process.env.NODE_OPTIONS
    ? `${process.env.NODE_OPTIONS} ${flag}`
    : flag
}

const PRIVATE_ALBUM_HEADERS = [
  { key: 'Cache-Control', value: 'private, no-store, max-age=0' },
  { key: 'CDN-Cache-Control', value: 'no-store' },
  { key: 'Vercel-CDN-Cache-Control', value: 'no-store' },
  { key: 'Pragma', value: 'no-cache' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Vary', value: 'Cookie, Origin' },
]

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    agentUpgrade: 'security',
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'cdn.sanity.io',
      },
      {
        protocol: 'https',
        hostname: '*.public.blob.vercel-storage.com',
      },
    ],
  },
  async redirects() {
    return [
      {
        source: '/albums',
        destination: '/photos',
        permanent: true,
      },
      {
        source: '/albums/:path*',
        destination: '/photos',
        permanent: true,
      },
    ]
  },
  async headers() {
    return [
      {
        source: '/photos/private/:path*',
        headers: PRIVATE_ALBUM_HEADERS,
      },
      {
        source: '/api/photos/admin/:path*',
        headers: PRIVATE_ALBUM_HEADERS,
      },
    ]
  },
}

export default nextConfig
