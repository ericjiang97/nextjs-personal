# Photowall (`/photos`)

Replaces `/albums` (which now permanently redirects to `/photos`) with a gallery and private-album access gateway inspired by [`hugomd/blog`](https://github.com/hugomd/blog/tree/develop/photo-access).

## Storage choice: why Vercel Blob (not Sanity)

Standard Sanity dataset assets served from `cdn.sanity.io` remain publicly readable by URL even when the dataset itself is marked private; true private asset visibility and signed URLs in Sanity require the Enterprise Media Library add-on. Because this photowall includes private share-link and password-protected albums, it uses **Vercel Blob** with separate public and private stores (plus a local filesystem adapter for development).

- **Public store (`access: 'public'`)**: serves `index.json` and public derivatives (`photos/<id>/{640,1280,2560}.jpg`, `video.mp4`) directly from the Vercel Blob CDN.
- **Private store (`access: 'private'`)**: stores immutable protected release manifests (`releases/<releaseId>.json`) and protected album derivatives (`photos/<id>/...`), never directly accessible without server-side session verification.
- **Local dev fallback**: outside production, when no Vercel Blob env vars are configured, everything lives under `.photos-data/` (gitignored) and public media is served via `/photos/media/<id>/<file>`.

> **Note:** The web Studio UI is intentionally skipped in this phase. All catalog, draft/publish, ordering, album, and privacy workflows are managed via the `npm run photos` CLI (`scripts/photo-manager.mjs`), backed by the same manifest contract (`lib/photos/`).

## Production setup (Vercel)

1. Create two Vercel Blob stores:
   ```bash
   vercel blob create-store photos-public --access public
   vercel blob create-store photos-private --access private
   ```
2. Set environment variables (see [`.env.example`](../.env.example)):
   - `PHOTOS_PUBLIC_BLOB_TOKEN` — read/write token for `photos-public`
   - `PHOTOS_PRIVATE_BLOB_TOKEN` — read/write token for `photos-private`
   - `ALBUM_SESSION_SECRET` — at least 32 random bytes (`openssl rand -hex 32`)
   - *(Optional)* `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_*`) for anonymous public photo likes and distributed per-IP/global password login rate limiting. Without Redis, likes are automatically hidden in production and password rate limiting falls back to an in-memory per-instance window.

## Managing photos with the CLI

### Quick local demo

Generate sample images, albums (public, `#key=` share link, and password-protected), and publish them into `.photos-data/`:

```bash
npm run photos -- seed-demo
```

To also test private albums locally, add `ALBUM_SESSION_SECRET` to `.env.local`:

```bash
echo "ALBUM_SESSION_SECRET=$(openssl rand -hex 32)" >> .env.local
```

### Ingesting photos & videos

Images (JPEG/PNG, up to 30 MiB / 40 MP / 16,000 px) are auto-oriented, PNG alpha is flattened onto white, **GPS, serial numbers, MakerNote, owner/copyright, XMP, and IPTC are stripped**, while safe camera EXIF fields (make, model, lens, ISO, shutter, aperture, focal length, `DateTimeOriginal`, `OffsetTimeOriginal`) are extracted into the catalog and preserved in the generated `640.jpg` / `1280.jpg` / `2560.jpg` EXIF IFD (without upscaling), alongside a 4×3 blurhash.

Videos (MP4/MOV, up to 512 MiB / 10 min) require `ffmpeg` and `ffprobe` on `PATH` and are transcoded to metadata-stripped H.264/AAC faststart MP4 (max 1080p @ 30 fps) plus three JPEG poster frames.

```bash
# Ingest as drafts
npm run photos -- ingest ./exports/*.jpg --location "Kyoto, Japan" --tags "japan,travel"

# Ingest and mark ready to publish in the photostream
npm run photos -- ingest ./exports/shot.jpg --publish --caption "Dusk at Fushimi Inari" --alt "Orange torii gates at dusk"
```

### Listing, editing, archiving & ordering

```bash
npm run photos -- list
npm run photos -- list --drafts
npm run photos -- list --archived
npm run photos -- list --albums

npm run photos -- photo <id> --caption "Updated caption" --camera "Fujifilm X100VI" --publish
npm run photos -- photo <id> --archive
npm run photos -- photo <id> --restore

# Pin manual photostream order (unlisted public photos stay first, newest upload first)
npm run photos -- order <id1>,<id2>,<id3>
npm run photos -- order --clear
```

### Albums & private access

Albums support three access modes: `public`, `link` (256-bit random `#key=` fragment), and `password` (`scrypt$16384$8$5$...`).

```bash
# Public album
npm run photos -- album create "Tokyo 2026" --description "Late autumn streets" --publish
npm run photos -- album update tokyo-2026 --add <id1>,<id2> --cover <id1> --sort-date asc

# Private share-link album (prints `/photos/private/<id>#key=<token>` on publish)
npm run photos -- album create "Family Dinner" --access link --publish
npm run photos -- album update family-dinner --regenerate-link   # revokes prior link & sessions on publish

# Password-protected album
ALBUM_PW="correct-horse-battery-staple" npm run photos -- album create "Client Proofs" --access password --password-env ALBUM_PW --publish
```

### Publishing

Draft edits only change `.photos-data/working/catalog.json`. Run `publish` to push derivatives, write the immutable `releases/<releaseId>.json` to the private store, and finally update the public `index.json` pointer:

```bash
npm run photos -- publish
# Force publishing to local `.photos-data/` even when Vercel Blob env vars are present:
npm run photos -- publish --local
```

## Security notes (`photo-access`)

- `index.json` is the sole publication pointer (`protectedRelease`). Never sent to the browser client prop.
- Share links use `#key=<64-hex>` so the secret never reaches query strings, server logs, or `Referrer` headers; the browser strips the fragment with `history.replaceState` before posting it over same-origin JSON to `/photos/private/<id>/login`.
- Sessions are scoped `HttpOnly; Secure; SameSite=Strict` HMAC-SHA256 cookies (`__Secure-photo_album_<id>`, 12 h TTL) bound to `album.accessVersion`. Regenerating a link, changing a password, switching access modes, or unpublishing immediately invalidates old sessions on the next publish.
- A photo that is published independently or belongs to any published **public** album remains public even if it is also placed in a private album. Private-only photos never appear in `index.json` or accept likes.
