# Photowall (`/photos`)

Replaces `/albums` (which now permanently redirects to `/photos`) with a gallery and private-album access gateway inspired by [`hugomd/blog`](https://github.com/hugomd/blog/tree/develop/photo-access).

## Storage choice: why Vercel Blob (not Sanity)

Standard Sanity dataset assets served from `cdn.sanity.io` remain publicly readable by URL even when the dataset itself is marked private; true private asset visibility and signed URLs in Sanity require the Enterprise Media Library add-on. Because this photowall includes private share-link and password-protected albums, it uses **Vercel Blob** with separate public and private stores (plus a local filesystem adapter for development).

- **Public store (`access: 'public'`)**: serves `index.json` and public derivatives (`photos/<id>/{640,1280,2560}.jpg`, `video.mp4`) directly from the Vercel Blob CDN.
- **Private store (`access: 'private'`)**: stores immutable protected release manifests (`releases/<releaseId>.json`), protected album derivatives (`photos/<id>/...`), and (when using the Studio Photo Manager on Vercel) the working catalog (`working/catalog.json`) and staged derivatives (`working/media/<id>/...`).
- **Local dev fallback**: outside production, when no Vercel Blob env vars are configured, everything lives under `.photos-data/` (gitignored) and public media is served via `/photos/media/<id>/<file>`.

> **Note:** You can manage photos and albums either in Sanity Studio at **`/studio/photos`** (top-level **Photos** tool) or via the `npm run photos` CLI (`scripts/photo-manager.mjs`). Both share the same `WorkingCatalog` contract (`lib/photos/`). Video transcoding (`ffmpeg`/`ffprobe`) remains CLI-only because Vercel serverless functions do not ship `ffmpeg`.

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
   - `PHOTOS_ADMIN_PASSWORD_HASH` — required in production to unlock the `/studio/photos` manager (or `PHOTOS_ADMIN_PASSWORD` for plaintext; optional `PHOTOS_ADMIN_SESSION_SECRET` for a dedicated cookie signing key). Generate a hash with:
     ```bash
     ADMIN_PW="your-strong-passphrase" npm run photos -- hash-password --password-env ADMIN_PW
     ```
   - *(Optional)* `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_*`) for anonymous public photo likes and distributed per-IP/global password login rate limiting. Without Redis, likes are automatically hidden in production and password rate limiting falls back to an in-memory per-instance window.

## Studio Photo Manager (`/studio/photos`)

Open `/studio` and choose **Photos** in the top navigation bar:

- **Photos**: filter (`All`, `Public`, `Drafts`, `Archived`), search, drag-and-drop upload JPEG/PNG/WebP images (up to 30 MiB), edit caption/alt/location/date/tags/EXIF and album membership, **bulk-select** photos (via the **Select** button, card checkboxes, or `Shift`/`Cmd`+click) to add/remove albums, toggle downloads, publish/unpublish/archive/delete, or set/clear metadata and EXIF values across many photos at once, toggle **Allow download** per photo (off by default — right-click is blocked and the download button is hidden unless enabled, which unlocks the download button and a custom right-click context menu; UI-level deterrence only, not DRM), publish/unpublish/archive/delete, and reorder the public photostream.
- **Albums**: create/edit/delete albums, switch between `Public`, `Share link` (`#key=`), and `Password`, copy/open URLs, regenerate share links or rotate passwords, reorder or sort photos by date, pick a cover photo, and toggle published state.
- **Publish**: syncs missing derivatives to the public/private stores, writes `releases/<releaseId>.json` before updating `index.json`, and clears the **Unpublished changes** indicator.
- **Large uploads on Vercel**: in `vercel-blob` mode, uploads request a short-lived, pathname-pinned client token for `tmp/uploads/` in the private store (bypassing Vercel's 4.5 MB request body limit), then process with `sharp`/`exifr` and delete the temporary raw file immediately.
- **Authentication**: because Sanity Studio's login cookie lives on `*.api.sanity.io`, `/api/photos/admin/*` verifies `PHOTOS_ADMIN_PASSWORD_HASH` (or `PHOTOS_ADMIN_PASSWORD`) and issues an `HttpOnly; Secure; SameSite=Strict` HMAC-SHA256 cookie (`__Secure-photo_admin`, 12 h TTL) bound to the credential hash so rotating the password revokes existing sessions. In local dev over direct loopback HTTP (`localhost` / `127.0.0.1`), the password gate is skipped while unset (same-origin `Origin` checks still apply).
- **Syncing with the CLI**: locally, `/studio/photos` and `npm run photos` share `.photos-data/working/` directly. On Vercel Blob, use `npm run photos -- push-working` / `pull-working` to sync local `.photos-data/working/` with `private/working/` (useful if you ingest videos via the CLI or migrate an existing CLI catalog).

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

Images (JPEG/PNG/WebP in Studio, JPEG/PNG in CLI, up to 30 MiB / 40 MP / 16,000 px) are auto-oriented, PNG alpha is flattened onto white, and **GPS, serial numbers, MakerNote, owner/copyright, XMP, and IPTC are stripped from the output JPEGs**. Safe camera EXIF fields (make, model, lens, ISO, shutter, aperture, focal length, `DateTimeOriginal`, `OffsetTimeOriginal`) are extracted into the catalog and preserved in the generated `640.jpg` / `1280.jpg` / `2560.jpg` EXIF IFD (without upscaling), alongside a 4×3 blurhash. If GPS coordinates are present in EXIF/XMP, they are **rounded to 2 decimal places (~1 km)** and stored only in the catalog JSON (never embedded in downloaded JPEGs), and can be edited or cleared anytime in `/studio/photos` or via `--coords lat,lng` / `--clear-coords`.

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
npm run photos -- photo <id> --downloadable
npm run photos -- photo <id> --no-download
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
